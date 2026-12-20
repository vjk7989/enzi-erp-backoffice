import { createLocalRepository } from "@/src/data/local-store";

import { localToday } from "@enzi/domain/dates";
import { CreditEventSchema, applyCreditProblem, refundProblem, settlesInvoice, type CreditEvent } from "@enzi/domain/finance/vendor-credit";
import { fromMinor } from "@enzi/domain/finance/money";
import { advanceMoney } from "@enzi/domain/finance/supplier-advance";
import type { Ctx } from "@enzi/domain/procurement/requisition";
import { settleReturn } from "@enzi/domain/procurement/return-note";
import { transitionInvoice } from "@enzi/domain/procurement/supplier-invoice";

import { invoiceRepo } from "../../buying/invoices/data";
import { poRepo } from "../../buying/purchase-orders/data";
import { returnRepo } from "../../buying/returns/data";
import { supplierRepo } from "../../buying/suppliers/data";
import { advanceRepo } from "../advances/data";
import { journalRepo } from "../data";
import { apBooked, runRepo, toPayableAdvance, toPayableInvoice, toPayableNote } from "../payment-runs/data";

/** What the posting runner reads to post a settlement or a refund: saved here, posted by "Post new events" (ADR-183). */
export const creditEventRepo = createLocalRepository<CreditEvent>({ name: "money-credit-events", schema: CreditEventSchema, seed: [], version: 1 });

const ALL = { pageSize: 10_000 } as const;
type Done = { ok: true } | { ok: false; error: string };

/** One apply or refund at a time, so a double click acts once. */
let tail: Promise<unknown> = Promise.resolve();
function queued<T>(work: () => Promise<T>): Promise<T> {
  const run = tail.then(work);
  tail = run.catch(() => undefined);
  return run;
}

async function load() {
  const [invoices, pos, notes, advances, runs, suppliers, journals] = await Promise.all([
    invoiceRepo.list(ALL), poRepo.list(ALL), returnRepo.list(ALL), advanceRepo.list(ALL), runRepo.list(ALL), supplierRepo.list(ALL), journalRepo.list(ALL),
  ]);
  const credits = [...notes.items.map(toPayableNote), ...advances.items.map(toPayableAdvance)];
  const names = {
    supplier: (id: string) => suppliers.items.find((s) => s.id === id)?.name ?? id,
    po: (id: string) => pos.items.find((p) => p.id === id)?.number ?? id,
    invoice: (id: string) => invoices.items.find((i) => i.id === id)?.number ?? id,
  };
  return { invoices: invoices.items, pos: pos.items, notes: notes.items, advances: advances.items, runs: runs.items, journals: journals.items, credits, names };
}

/** The credit's source in the books: advances post as supplier-advance, notes as debit-note. */
const sourceOf = (type: string) => (type === "advance" ? "supplier-advance" : "debit-note");

/**
 * Links a credit to an approved invoice. When the credits then cover the invoice exactly, the invoice becomes paid and the credits settled
 * or used, and a settlement event is saved for the runner. Everything is checked before anything is written.
 */
export function applyCreditNow(creditId: string, invoiceId: string, ctx: Ctx): Promise<Done> {
  return queued(async () => {
    const d = await load();
    const credit = d.credits.find((c) => c.id === creditId);
    const invoice = d.invoices.find((i) => i.id === invoiceId);
    const po = invoice && d.pos.find((p) => p.id === invoice.poId);
    if (!credit) return { ok: false, error: `Credit ${creditId} was not found.` };
    if (!invoice || !po) return { ok: false, error: `Invoice ${invoiceId} was not found.` };
    const pay = toPayableInvoice(invoice, po);
    const problem = applyCreditProblem(credit, pay, d.credits, d.runs, ctx.user, d.names);
    if (problem) return { ok: false, error: problem };

    const at = { at: ctx.at, by: ctx.user.name };
    const linked = `${ctx.user.name} applied ${credit.number} to ${invoice.number}.`;
    const settles = settlesInvoice(credit, pay, d.credits);
    const all = settles ? [...d.credits.filter((c) => c.appliedTo === invoiceId), credit] : [];
    const writes: (() => Promise<unknown>)[] = [];
    if (settles) {
      if (apBooked(d.journals, "supplier-invoice", invoiceId) === undefined) return { ok: false, error: `Post the invoice first (Money › Overview → Post new events): ${invoice.number} has no payable in the books.` };
      const t = transitionInvoice(invoice, "paid", ctx);
      if (!t.ok) return t;
      writes.push(() => invoiceRepo.update(invoiceId, t.patch));
      for (const c of all) {
        if (apBooked(d.journals, sourceOf(c.type), c.id) === undefined) {
          return { ok: false, error: c.type === "advance" ? `${c.number} is not in the books yet; post new events first.` : `Post the debit note first (Money › Overview → Post new events): ${c.number} has no entry in the books.` };
        }
      }
    }
    for (const c of settles ? all : [credit]) {
      const isNew = c.id === creditId;
      if (c.type === "advance") {
        const a = d.advances.find((x) => x.id === c.id)!;
        writes.push(() => advanceRepo.update(c.id, { ...(isNew ? { appliedTo: invoiceId } : {}), ...(settles ? { status: "used" as const } : {}), history: [...a.history, { ...at, text: isNew ? linked : `Used with ${invoice.number}.` }] }));
      } else {
        const n = d.notes.find((x) => x.id === c.id)!;
        const s = settles ? settleReturn(n, ctx) : undefined;
        if (s && !s.ok) return s;
        writes.push(() => returnRepo.update(c.id, { ...(isNew ? { appliedTo: invoiceId } : {}), ...(s?.ok ? s.patch : { history: [...n.history, { ...at, text: linked }] }) }));
      }
    }
    if (settles) writes.push(() => creditEventRepo.createWithId(`settle-${invoiceId}`, { kind: "settlement", subjectId: invoiceId, date: localToday(), creditIds: all.map((c) => c.id) } as never));
    for (const w of writes) await w();
    return { ok: true };
  });
}

/** Records the supplier's refund of a whole credit. The journal is posted by the runner, so a closed month becomes its exception. */
export function refundNow(creditId: string, date: string, ctx: Ctx): Promise<Done> {
  return queued(async () => {
    const d = await load();
    const credit = d.credits.find((c) => c.id === creditId);
    if (!credit) return { ok: false, error: `Credit ${creditId} was not found.` };
    const posted = apBooked(d.journals, sourceOf(credit.type), creditId) !== undefined;
    const problem = refundProblem(credit, date, d.runs, ctx.user, localToday(), posted, d.names);
    if (problem) return { ok: false, error: problem };
    const text = `${ctx.user.name} recorded the supplier's refund of ${advanceMoney(fromMinor(credit.totalMinor, credit.currency), credit.currency)} on ${date}.`;
    const entry = { at: ctx.at, by: ctx.user.name, text };
    if (credit.type === "advance") {
      const a = d.advances.find((x) => x.id === creditId)!;
      await advanceRepo.update(creditId, { status: "refunded", history: [...a.history, entry] });
    } else {
      const n = d.notes.find((x) => x.id === creditId)!;
      await returnRepo.update(creditId, { status: "settled", history: [...n.history, entry] });
    }
    await creditEventRepo.createWithId(`refund-${creditId}`, { kind: "refund", subjectId: creditId, date, creditIds: [creditId] } as never);
    return { ok: true };
  });
}
