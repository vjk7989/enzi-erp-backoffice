"use client";

import { can } from "@enzi/domain/access";
import { localToday } from "@enzi/domain/dates";
import type { Actor } from "@enzi/domain/procurement/requisition";
import type { Transfer } from "@enzi/domain/stock/transfer";
import { buildTransferDoc, dispatchDocProblem, docGstins, ewbProblem, TransferDocSchema, type TransferDoc } from "@enzi/domain/warehouse/transfer-doc";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import { loadRegistrations, useGstRegistrations } from "@/src/modules/settings/gstins/data";
import { styleRepo } from "@/src/modules/stock/styles/data";
import { loadHsnCodes } from "@/src/modules/stock/tax/data";
import { transferRepo } from "@/src/modules/stock/transfers/data";

/** The tax invoice of a stock transfer between own GSTINs; one per transfer, found by `transferId`. */
export const transferDocRepo = createLocalRepository<TransferDoc>({
  name: "transfer-docs",
  schema: TransferDocSchema as never,
  seed: [] as never,
  version: 1,
  idPrefix: "std",
});
export const transferDocHooks = createEntityHooks("transfer-docs", transferDocRepo);

/** The page of a transfer's tax invoice (the id is the transfer's, not the document's). */
export const transferDocHref = (transferId: string) => `/warehouse/transfer-docs/view?id=${encodeURIComponent(transferId)}`;

/* ---------- making the invoice, the e-way bill, the dispatch check ---------- */

const ALL = { pageSize: 10_000 } as const;

let queue: Promise<unknown> = Promise.resolve(); // every write runs one at a time on fresh reads, so a document is never made twice
const serial = <R>(fn: () => Promise<R>): Promise<R> => {
  const result = queue.then(fn);
  queue = result.catch(() => undefined);
  return result;
};

/** Everything the rules read, loaded fresh. */
export async function loadDocContext() {
  const [transfers, docs, registrations, styles, hsn] = await Promise.all([
    transferRepo.list(ALL),
    transferDocRepo.list(ALL),
    loadRegistrations(),
    styleRepo.list(ALL),
    loadHsnCodes(),
  ]);
  return { transfers: transfers.items, docs: docs.items, registrations, styles: styles.items, hsn };
}
type DocContext = Awaited<ReturnType<typeof loadDocContext>>;

const buildFor = (c: DocContext, transfer: Transfer, madeBy?: string) =>
  buildTransferDoc({ transfer, registrations: c.registrations, styles: c.styles, hsn: c.hsn, today: localToday(), existingNumbers: c.docs.map((d) => d.number), madeBy });

type Made = { ok: true; doc: TransferDoc } | { ok: false; error: string };

/** The tax invoice of a picked transfer; the one already made when there is one (so two calls make one). */
export function makeTransferDoc(transferId: string, user: Actor): Promise<Made> {
  if (!can(user, "transfer.dispatch")) return Promise.resolve({ ok: false, error: "Only the warehouse or the founder can make a tax invoice." });
  return serial(async () => {
    const c = await loadDocContext();
    const existing = c.docs.find((d) => d.transferId === transferId);
    if (existing) return { ok: true, doc: existing };
    const transfer = c.transfers.find((t) => t.id === transferId);
    if (!transfer) return { ok: false, error: "We can't find that transfer." };
    const built = buildFor(c, transfer, user.name);
    if (!built.ok) return built;
    return { ok: true, doc: await transferDocRepo.create(built.doc) };
  });
}

/** Saves the e-way bill fields on a transfer's invoice while the transfer is still picked. Empty fields are allowed. */
export function saveEwb(transferId: string, input: Parameters<typeof ewbProblem>[0], user: Actor): Promise<Made> {
  if (!can(user, "transfer.dispatch")) return Promise.resolve({ ok: false, error: "Only the warehouse or the founder can change the e-way bill." });
  return serial(async () => {
    const c = await loadDocContext();
    const doc = c.docs.find((d) => d.transferId === transferId);
    const transfer = c.transfers.find((t) => t.id === transferId);
    if (!doc || !transfer) return { ok: false, error: "There is no tax invoice for this transfer yet." };
    if (transfer.status !== "picked") return { ok: false, error: "The e-way bill can only change before dispatch." };
    const r = ewbProblem(input);
    if (!r.ok) return r;
    return { ok: true, doc: await transferDocRepo.update(doc.id, { ewb: r.ewb }) };
  });
}

/**
 * Checks the picked transfers among `transferIds` that cross GSTINs against the dispatch rule and writes nothing. The first
 * problem comes back as `{ error }`; otherwise `commit` makes the invoices still missing, one at a time, re-reading each time.
 */
export async function prepareDispatchDocs(transferIds: readonly string[], madeBy?: string): Promise<{ error: string } | { commit: () => Promise<void> }> {
  const c = await loadDocContext();
  const needing: string[] = [];
  for (const id of transferIds) {
    const transfer = c.transfers.find((t) => t.id === id);
    if (!transfer || transfer.status !== "picked") continue;
    const gstins = docGstins(transfer, c.registrations);
    if (!gstins) continue;
    const doc = c.docs.find((d) => d.transferId === id);
    const built = doc ? undefined : buildFor(c, transfer, madeBy);
    if (built && !built.ok) return { error: built.error };
    const problem = dispatchDocProblem(transfer, doc, gstins, built?.ok ? built.doc : undefined);
    if (problem) return { error: problem };
    if (!doc) needing.push(id);
  }
  return {
    commit: () =>
      serial(async () => {
        for (const id of needing) {
          const fresh = await loadDocContext();
          if (fresh.docs.some((d) => d.transferId === id)) continue;
          const transfer = fresh.transfers.find((t) => t.id === id);
          if (!transfer) continue;
          const built = buildFor(fresh, transfer, madeBy);
          if (!built.ok) throw new Error(built.error);
          await transferDocRepo.create(built.doc);
        }
      }),
  };
}

/** True when a transfer between these two sites crosses GSTINs, so it carries a tax invoice. */
export function useTransferDocNeeded(transfer: Pick<Transfer, "fromLocationId" | "toLocationId"> | undefined): boolean {
  const { registrations } = useGstRegistrations();
  return !!transfer && docGstins(transfer, registrations) !== null;
}
