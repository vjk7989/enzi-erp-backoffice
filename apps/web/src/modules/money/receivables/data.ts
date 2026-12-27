import { useMemo } from "react";

import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";

import { nextNumber } from "@enzi/domain";
import { can } from "@enzi/domain/access";
import { localToday } from "@enzi/domain/dates";
import { fromMinor } from "@enzi/domain/finance/money";
import { BAD_DEBTS, CustomerReceiptSchema, freeForCredit, openInvoices, receiptProblem, unusedMinor, type Allocation, type CustomerReceipt, type ReceiptDraft } from "@enzi/domain/finance/receivables";
import { advanceMoney } from "@enzi/domain/finance/supplier-advance";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { businessHooks } from "../../selling/business-customers/data";
import { creditNoteRepo, taxInvoiceRepo, useCreditNotes, useTaxInvoices } from "../../selling/tax-invoices/data";
import { bankRepo } from "../bank/data";

/** Receipts and write-offs. Their journals are posted by the runner (Money › Overview → Post new events). */
export const receiptRepo = createLocalRepository<CustomerReceipt>({ name: "money-customer-receipts", schema: CustomerReceiptSchema, seed: [], version: 1 });
export const receiptHooks = createEntityHooks("money-customer-receipts", receiptRepo);

export type ReceiptInput = Omit<ReceiptDraft, "kind">;
export type ReceiptResult = { ok: true; receipt: CustomerReceipt } | { ok: false; error: string };

const ALL = { pageSize: Number.MAX_SAFE_INTEGER };

/** Paise as the screens show money. */
export const rupees = (minor: number) => advanceMoney(fromMinor(minor, "INR"), "INR");

/** What the receivables screens read: the stored papers and every business invoice with what is open on it. */
export function useReceivables() {
  const invoices = useTaxInvoices();
  const notes = useCreditNotes();
  const receipts = receiptHooks.useList(ALL);
  const customers = businessHooks.useList(ALL);
  const today = localToday();
  const queries = [invoices, notes, receipts, customers];
  const open = useMemo(() => openInvoices(invoices.data ?? [], notes.data ?? [], receipts.data?.items ?? [], today), [invoices.data, notes.data, receipts.data, today]);
  const list = customers.data?.items ?? [];
  return {
    today,
    open,
    invoices: invoices.data ?? [],
    notes: notes.data ?? [],
    receipts: receipts.data?.items ?? [],
    customers: list,
    nameOf: (id: string) => list.find((c) => c.id === id)?.name ?? id,
    loading: queries.some((q) => q.isPending),
    failed: queries.some((q) => q.isError),
    refetch: () => queries.forEach((q) => void q.refetch()),
  };
}
const NOT_FOUND = "We can't find that receipt.";

// One at a time with fresh reads, so two saves cannot overfill an invoice; a double click joins the first request.
let queue: Promise<unknown> = Promise.resolve();
const inFlight = new Map<string, Promise<ReceiptResult>>();
function queued(key: unknown[], work: () => Promise<ReceiptResult>): Promise<ReceiptResult> {
  const id = JSON.stringify(key);
  const running = inFlight.get(id);
  if (running) return running;
  const result = queue.then(work);
  queue = result.catch(() => undefined);
  const guarded = result.finally(() => inFlight.delete(id));
  inFlight.set(id, guarded);
  return guarded;
}

/** Everything the check reads. `except` leaves out the receipt being changed, so its own money does not count against it. */
async function load(ctx: Ctx, except?: string) {
  const [invoices, notes, receipts, banks] = await Promise.all([taxInvoiceRepo.list(ALL), creditNoteRepo.list(ALL), receiptRepo.list(ALL), bankRepo.list(ALL)]);
  const today = localToday();
  const open = openInvoices(invoices.items, notes.items, receipts.items.filter((r) => r.id !== except), today);
  return { receipts: receipts.items, check: { user: ctx.user, today, open, bankAccounts: banks.items } };
}

async function create(draft: ReceiptDraft, receipts: readonly CustomerReceipt[]): Promise<ReceiptResult> {
  const number = nextNumber("RCT", receipts.map((r) => r.number));
  return { ok: true, receipt: await receiptRepo.createWithId(number.toLowerCase(), { ...draft, number }) };
}

/** Money received from a customer, split over invoices; what is left over stays as an advance. A refusal saves nothing. */
export function saveReceipt(input: ReceiptInput, ctx: Ctx): Promise<ReceiptResult> {
  return queued(["save", input], async () => {
    const d = await load(ctx);
    const draft: ReceiptDraft = { ...input, kind: "receipt" };
    const problem = receiptProblem(draft, d.check);
    return problem ? { ok: false, error: problem } : create(draft, d.receipts);
  });
}

/** Splits unused money of a saved receipt over more invoices; `more` is added to what it already covers. */
export function splitReceipt(id: string, more: Allocation[], ctx: Ctx): Promise<ReceiptResult> {
  return queued(["use", id, more], async () => {
    const d = await load(ctx, id);
    const receipt = d.receipts.find((r) => r.id === id);
    if (!receipt) return { ok: false, error: NOT_FOUND };
    if (receipt.cancelled) return { ok: false, error: `${receipt.number} is cancelled.` };
    if (receipt.kind === "write-off") return { ok: false, error: `${receipt.number} is a write-off; it has no money to use.` };
    if (more.some((a) => !(a.amountMinor > 0))) return { ok: false, error: "Enter an amount above zero for each invoice." };
    const total = new Map(receipt.allocations.map((a) => [a.invoiceId, a.amountMinor]));
    for (const a of more) total.set(a.invoiceId, (total.get(a.invoiceId) ?? 0) + a.amountMinor);
    const allocations = [...total].map(([invoiceId, amountMinor]) => ({ invoiceId, amountMinor }));
    const problem = receiptProblem({ ...receipt, allocations }, d.check);
    return problem ? { ok: false, error: problem } : { ok: true, receipt: await receiptRepo.update(id, { allocations }) };
  });
}

/** A mistake or a bounced cheque: kept with its links, but it counts nowhere from today (R13). */
export function cancelReceipt(id: string, reason: string, ctx: Ctx): Promise<ReceiptResult> {
  return queued(["cancel", id], async () => {
    const receipt = await receiptRepo.get(id);
    if (!receipt) return { ok: false, error: NOT_FOUND };
    const writeOff = receipt.kind === "write-off";
    if (!can(ctx.user, writeOff ? "journal.control" : "money.post")) return { ok: false, error: writeOff ? "Only the founder can cancel a write-off." : "Only finance or the founder can cancel a receipt." };
    if (receipt.cancelled) return { ok: false, error: `${receipt.number} is already cancelled.` };
    if (!reason.trim()) return { ok: false, error: "Say why it is cancelled." };
    const cancelled = { on: localToday(), reason: reason.trim(), by: ctx.user.name };
    return { ok: true, receipt: await receiptRepo.update(id, { cancelled }) };
  });
}

/** Closes what is open on one invoice, dated today (R14). Money the customer has not used yet goes on the invoice first. */
export function writeOff(invoiceId: string, reason: string, ctx: Ctx): Promise<ReceiptResult> {
  return queued(["write-off", invoiceId], async () => {
    const d = await load(ctx);
    const invoice = d.check.open.find((i) => i.id === invoiceId);
    if (!invoice) return { ok: false, error: "That invoice was not found." };
    const amountMinor = invoice.openMinor;
    const draft: ReceiptDraft = { customerId: invoice.customerId, kind: "write-off", on: d.check.today, amountMinor, ledgerCode: BAD_DEBTS, note: reason.trim(), allocations: [{ invoiceId, amountMinor }] };
    const problem = receiptProblem(draft, d.check);
    if (problem) return { ok: false, error: problem };
    const advance = d.receipts.filter((r) => r.customerId === invoice.customerId).reduce((s, r) => s + unusedMinor(r), 0);
    if (advance > 0) return { ok: false, error: `Use this customer's advance of ${rupees(advance)} on an invoice first, then write off what is left.` };
    return create(draft, d.receipts);
  });
}

/** A credit note on a business invoice, in this module's queue: refused on a written-off invoice (R15a), then what the receipts now
 *  put on the invoice beyond what is open becomes unused again (R12). `made` is the note of a save that stopped half way. */
export function creditAndFree<T>(invoiceId: string, made: T | undefined, issue: () => Promise<T>): Promise<{ ok: true; note: T } | { ok: false; error: string }> {
  const result = queue.then(async () => {
    const writtenOff = (await receiptRepo.list(ALL)).items.some((r) => r.kind === "write-off" && !r.cancelled && r.allocations.some((a) => a.invoiceId === invoiceId));
    if (!made && writtenOff) return { ok: false as const, error: "This invoice has a write-off; the founder has to cancel the write-off before goods can come back." };
    const note = made ?? (await issue());
    const [invoices, notes, receipts] = await Promise.all([taxInvoiceRepo.list(ALL), creditNoteRepo.list(ALL), receiptRepo.list(ALL)]);
    const invoice = openInvoices(invoices.items, notes.items, receipts.items, localToday()).find((i) => i.id === invoiceId);
    // The note is already counted in what is open, so nothing more is taken off for it.
    for (const f of invoice ? freeForCredit(invoice, 0, receipts.items) : []) await receiptRepo.update(f.receiptId, { allocations: f.allocations });
    return { ok: true as const, note };
  });
  queue = result.catch(() => undefined);
  return result;
}
