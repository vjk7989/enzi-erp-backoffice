import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import { useMemo } from "react";
import seed from "@/src/data/seed/money/payment-runs.json";

import type { Journal } from "@enzi/domain/finance/journal";
import { fromMinor, toMinor, type RateRow } from "@enzi/domain/finance/money";
import { openCredits, type PayableInvoice, type PayableNote, type RunRef } from "@enzi/domain/finance/payables";
import { approveRun, cancelRun, generateBankList, makeRun, markPaid, PAYING_COMPANY, RUN_STATUSES, type RunInput } from "@enzi/domain/finance/payment-run";
import { postPayment } from "@enzi/domain/finance/post-buying";
import { advanceMoney, type Advance } from "@enzi/domain/finance/supplier-advance";
import { billTotals, payJobberBill, type JobberBill } from "@enzi/domain/procurement/jobber-bill";
import { round2, type PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import type { Ctx } from "@enzi/domain/procurement/requisition";
import { returnTotals, settleReturn, type ReturnNote } from "@enzi/domain/procurement/return-note";
import { transitionInvoice, type SupplierInvoice } from "@enzi/domain/procurement/supplier-invoice";
import { msmePayBy, termDays } from "@enzi/domain/procurement/supplier-kyc";
import { addDays } from "@enzi/domain/sales/case";
import type { Supplier } from "@enzi/domain";
import { z } from "zod";

import { invoiceHooks, invoiceRepo } from "../../buying/invoices/data";
import { jobberBillHooks, jobberBillRepo } from "../../buying/jobber-bills/data";
import { poHooks, poRepo } from "../../buying/purchase-orders/data";
import { returnHooks, returnRepo } from "../../buying/returns/data";
import { supplierHooks, supplierRepo } from "../../buying/suppliers/data";
import { bookRepo, journalRepo, postJournals } from "../data";
import { advanceHooks, advanceRepo } from "../advances/data";

const Who = z.object({ id: z.string().min(1), name: z.string().min(1) });
const PaymentRunSchema = z.object({
  id: z.string().min(1),
  createdAt: z.string(),
  updatedAt: z.string(),
  number: z.string().regex(/^PMT-SG-\d+$/),
  companyId: z.string().min(1),
  currency: z.string().regex(/^[A-Z]{3}$/),
  payDate: z.string(),
  status: z.enum(RUN_STATUSES),
  items: z.array(
    z.object({
      supplierId: z.string().min(1),
      invoiceIds: z.array(z.string()),
      creditNoteIds: z.array(z.string()),
      amountMinor: z.number().int(),
      reference: z.string().min(1),
    }),
  ),
  madeBy: Who,
  approvedBy: Who.optional(),
  approvedAt: z.string().optional(),
  generatedAt: z.string().optional(),
  generatedBy: z.string().optional(),
  paidAt: z.string().optional(),
  paidOn: z.string().optional(),
  cancelledAt: z.string().optional(),
  history: z.array(z.object({ at: z.string(), by: z.string(), text: z.string() })),
});
type RunRecord = z.infer<typeof PaymentRunSchema>;

export const runRepo = createLocalRepository<RunRecord>({
  name: "money-payment-runs",
  schema: PaymentRunSchema,
  seed: seed as never,
  version: 1,
});
export const runHooks = createEntityHooks("money-payment-runs", runRepo);

/** What the supplier billed: lines at the billed rate, plus each line's tax at the order line's tax %, in minor units of the order's currency; TDS frozen at approval comes off what we owe. */
export function toPayableInvoice(inv: SupplierInvoice, po: Pick<PurchaseOrder, "currency" | "lines">): PayableInvoice {
  let net = 0;
  let tax = 0;
  for (const l of inv.lines) {
    const amount = l.qty * l.rate;
    net += amount;
    tax += (amount * (po.lines.find((p) => p.id === l.poLineId)?.taxPct ?? 0)) / 100;
  }
  return {
    id: inv.id,
    number: inv.number,
    supplierId: inv.supplierId,
    poId: inv.poId,
    dueDate: inv.dueDate,
    status: inv.status,
    currency: po.currency,
    ...owed(round2(net) + round2(tax), inv.tds?.amount, po.currency),
  };
}

/** What we owe on a billed total: less the TDS, with both figures kept for display when there is any. */
function owed(total: number, tdsAmount: number | undefined, currency: string) {
  const gross = toMinor(total, currency);
  const tds = toMinor(tdsAmount ?? 0, currency);
  return { totalMinor: gross - tds, ...(tds > 0 && { grossMinor: gross, tdsMinor: tds }) };
}

/** A jobber bill as payables see it: no order behind it; due by the supplier's terms, within the MSME limit. */
export function toPayableJobberBill(bill: JobberBill, supplier: Supplier): PayableInvoice {
  const terms = addDays(bill.billDate, termDays(supplier.paymentTerms) ?? 30);
  const msme = msmePayBy(supplier, supplier.paymentTerms, bill.billDate);
  return {
    id: bill.id,
    number: bill.number,
    supplierId: bill.supplierId,
    poId: "",
    dueDate: msme && msme.payBy < terms ? msme.payBy : terms,
    status: bill.paidIn ? "paid" : bill.status === "approved" ? "approved" : "draft",
    currency: "INR",
    ...owed(billTotals(bill).total, bill.tds?.amount, "INR"),
  };
}

/** Every supplier invoice and jobber bill as payables see them. */
export function payablesOf(invoices: readonly SupplierInvoice[], pos: readonly PurchaseOrder[], bills: readonly JobberBill[], suppliers: readonly Supplier[]): PayableInvoice[] {
  return [
    ...invoices.flatMap((i) => {
      const po = pos.find((p) => p.id === i.poId);
      return po ? [toPayableInvoice(i, po)] : [];
    }),
    ...bills.flatMap((b) => {
      const supplier = suppliers.find((s) => s.id === b.supplierId);
      return supplier ? [toPayableJobberBill(b, supplier)] : [];
    }),
  ];
}

/** `data` is the invoices and the approved, unpaid jobber bills; `all` also has the other bills, to name a run's documents. */
export function usePayableInvoices() {
  const invoices = invoiceHooks.useList(ALL);
  const pos = poHooks.useList(ALL);
  const bills = jobberBillHooks.useList(ALL);
  const suppliers = supplierHooks.useList(ALL);
  const all = useMemo(
    () => payablesOf(invoices.data?.items ?? [], pos.data?.items ?? [], bills.data?.items ?? [], suppliers.data?.items ?? []),
    [invoices.data, pos.data, bills.data, suppliers.data],
  );
  const data = useMemo(() => all.filter((p) => p.poId !== "" || p.status === "approved"), [all]);
  const queries = [invoices, pos, bills, suppliers];
  return { data, all, isPending: queries.some((q) => q.isPending), isError: queries.some((q) => q.isError), refetch: () => queries.forEach((q) => void q.refetch()) };
}

/** "₹2,64,600.00 less TDS ₹5,040.00 = ₹2,59,560.00" for an invoice with TDS. */
export function lessTds(i: PayableInvoice): string {
  const money = (minor: number) => advanceMoney(fromMinor(minor, i.currency), i.currency);
  return `${money(i.grossMinor ?? i.totalMinor)} less TDS ${money(i.tdsMinor ?? 0)} = ${money(i.totalMinor)}`;
}

/** A return note as a credit: its total with tax, in the note's own currency. */
export function toPayableNote(n: ReturnNote): PayableNote {
  return {
    id: n.id,
    number: n.number,
    supplierId: n.supplierId,
    type: n.type,
    status: n.status,
    raisedOn: n.raisedOn,
    currency: n.currency,
    totalMinor: toMinor(returnTotals(n).total, n.currency),
    poId: n.poId,
    credited: n.supplierCredit !== undefined,
    appliedTo: n.appliedTo,
  };
}

/** An advance as a credit: open counts as acknowledged, used or refunded as settled. */
export function toPayableAdvance(a: Advance): PayableNote {
  return {
    id: a.id,
    number: a.number,
    supplierId: a.supplierId,
    type: "advance",
    status: a.status === "open" ? "acknowledged" : "settled",
    raisedOn: a.paidOn,
    currency: a.currency,
    totalMinor: toMinor(a.amount, a.currency),
    poId: a.poId,
    appliedTo: a.appliedTo,
  };
}

/** Open credits for a run: debit notes, credited credit note requests and open advances, less those applied or held by a run. */
export function useOpenCredits(runs: readonly RunRef[]) {
  const returns = returnHooks.useList(ALL);
  const advances = advanceHooks.useList(ALL);
  const all = useMemo(() => [...(returns.data?.items ?? []).map(toPayableNote), ...(advances.data?.items ?? []).map(toPayableAdvance)], [returns.data, advances.data]);
  const credits = useMemo(() => openCredits(all, runs), [all, runs]);
  return { credits, all, isPending: returns.isPending || advances.isPending, isError: returns.isError || advances.isError };
}

const ALL = { pageSize: 10_000 } as const;
type Done<T = object> = ({ ok: true } & T) | { ok: false; error: string };

/** One run action at a time, so a double click or two people at once cannot act on a stale run. Separate from the journal queue, which `postJournals` uses inside. */
let tail: Promise<unknown> = Promise.resolve();
function queued<T>(work: () => Promise<T>): Promise<T> {
  const run = tail.then(work);
  tail = run.catch(() => undefined);
  return run;
}

const missing = (id: string): { ok: false; error: string } => ({ ok: false, error: `Payment run ${id} was not found.` });

/** Makes a draft run from the chosen invoices and credits; a refused rule comes back as a sentence and nothing is saved. */
export function createRun(input: RunInput, ctx: Ctx): Promise<Done<{ id: string }>> {
  return queued(async () => {
    const [invoices, pos, bills, notes, advances, suppliers, runs] = await Promise.all([invoiceRepo.list(ALL), poRepo.list(ALL), jobberBillRepo.list(ALL), returnRepo.list(ALL), advanceRepo.list(ALL), supplierRepo.list(ALL), runRepo.list(ALL)]);
    const payInvoices = payablesOf(invoices.items, pos.items, bills.items, suppliers.items);
    const made = makeRun(input, { invoices: payInvoices, notes: [...notes.items.map(toPayableNote), ...advances.items.map(toPayableAdvance)], suppliers: suppliers.items, runs: runs.items }, ctx);
    if (!made.ok) return made;
    const { id, createdAt, ...rest } = made.patch;
    void createdAt;
    await runRepo.createWithId(id, rest as never);
    return { ok: true, id };
  });
}

export function approveRunNow(id: string, ctx: Ctx): Promise<Done> {
  return queued(async () => {
    const run = await runRepo.get(id);
    if (!run) return missing(id);
    const r = approveRun(run, ctx);
    if (!r.ok) return r;
    await runRepo.update(id, r.patch);
    return { ok: true };
  });
}

/** Makes the bank list once and saves that it was made; the CSV text is returned for the download and kept nowhere. */
export function bankListNow(id: string, ctx: Ctx): Promise<Done<{ csv: string }>> {
  return queued(async () => {
    const run = await runRepo.get(id);
    if (!run) return missing(id);
    const r = generateBankList(run, (await supplierRepo.list(ALL)).items, ctx);
    if (!r.ok) return r;
    const { csv, ...patch } = r.patch;
    await runRepo.update(id, patch);
    return { ok: true, csv };
  });
}

export function cancelRunNow(id: string, ctx: Ctx): Promise<Done> {
  return queued(async () => {
    const run = await runRepo.get(id);
    if (!run) return missing(id);
    const r = cancelRun(run, ctx);
    if (!r.ok) return r;
    await runRepo.update(id, r.patch);
    return { ok: true };
  });
}

/** What the Singapore book holds on the payables account (2000) for one source: credits less debits, or undefined when nothing was posted yet. */
export function apBooked(journals: readonly Journal[], type: string, id: string): number | undefined {
  const own = journals.filter((j) => j.companyId === PAYING_COMPANY && j.source !== "manual" && j.source.type === type && j.source.id === id);
  if (own.length === 0) return undefined;
  return own.flatMap((j) => j.lines).filter((l) => l.account === "2000").reduce((sum, l) => sum + l.credit - l.debit, 0);
}

/**
 * Marks a run paid: posts one payment journal per supplier (all or nothing), then sets the run paid, its invoices paid, its jobber bills paid in the run and
 * its applied debit notes settled. Everything is checked before anything is written, so a refusal writes nothing.
 */
export function markPaidNow(id: string, payDate: string, rates: readonly RateRow[], ctx: Ctx): Promise<Done> {
  return queued(async () => {
    const run = await runRepo.get(id);
    if (!run) return missing(id);
    const paid = markPaid(run, payDate, ctx);
    if (!paid.ok) return paid;
    const [books, journals, invoices, bills, notes, advances] = await Promise.all([bookRepo.list(ALL), journalRepo.list(ALL), invoiceRepo.list(ALL), jobberBillRepo.list(ALL), returnRepo.list(ALL), advanceRepo.list(ALL)]);
    const drafts: Parameters<typeof postJournals>[0][number][] = [];
    const invoicePatches: { id: string; patch: Parameters<typeof invoiceRepo.update>[1] }[] = [];
    const billPatches: { id: string; patch: Parameters<typeof jobberBillRepo.update>[1] }[] = [];
    const notePatches: { id: string; patch: Parameters<typeof returnRepo.update>[1] }[] = [];
    const advancePatches: { id: string; patch: Parameters<typeof advanceRepo.update>[1] }[] = [];
    for (const it of run.items) {
      let booked = 0;
      for (const invoiceId of it.invoiceIds) {
        const inv = invoices.items.find((i) => i.id === invoiceId);
        const bill = bills.items.find((b) => b.id === invoiceId);
        if (bill) {
          const ap = apBooked(journals.items, "jobber-bill", invoiceId);
          if (ap === undefined) return { ok: false, error: `Post the jobber bill first (Money › Overview → Post new events): ${bill.number} has no payable in the books.` };
          booked += ap;
          const paidBill = payJobberBill(bill, run.number, ctx);
          if (!paidBill.ok) return paidBill;
          billPatches.push({ id: invoiceId, patch: paidBill.patch });
          continue;
        }
        if (!inv) return { ok: false, error: `Invoice ${invoiceId} was not found.` };
        const ap = apBooked(journals.items, "supplier-invoice", invoiceId);
        if (ap === undefined) return { ok: false, error: `Post the invoice first (Money › Overview → Post new events): ${inv.number} has no payable in the books.` };
        booked += ap;
        const t = transitionInvoice(inv, "paid", ctx);
        if (!t.ok) return t;
        invoicePatches.push({ id: invoiceId, patch: t.patch });
      }
      for (const noteId of it.creditNoteIds) {
        const adv = advances.items.find((x) => x.id === noteId);
        if (adv) {
          const ap = apBooked(journals.items, "supplier-advance", noteId);
          if (ap === undefined) return { ok: false, error: `${adv.number} is not in the books yet; post new events first.` };
          booked += ap;
          advancePatches.push({ id: noteId, patch: { status: "used", history: [...adv.history, { at: ctx.at, by: ctx.user.name, text: `Used in ${run.number}.` }] } });
          continue;
        }
        const n = notes.items.find((x) => x.id === noteId);
        if (!n) return { ok: false, error: `Credit ${noteId} was not found.` };
        const ap = apBooked(journals.items, "debit-note", noteId);
        if (ap === undefined) return { ok: false, error: `Post the debit note first (Money › Overview → Post new events): ${n.number} has no entry in the books.` };
        booked += ap;
        const s = settleReturn(n, ctx);
        if (!s.ok) return s;
        notePatches.push({ id: noteId, patch: s.patch });
      }
      const posted = postPayment({ runId: run.id, supplierId: it.supplierId, payDate, currency: run.currency, amount: fromMinor(it.amountMinor, run.currency), bookedMinor: booked, rates, books: books.items });
      if ("refusal" in posted) return { ok: false, error: posted.refusal };
      for (const d of posted.drafts) drafts.push({ ...d, by: ctx.user.id, at: ctx.at });
    }
    const result = await postJournals(drafts, ctx);
    if (!result.ok) return { ok: false, error: result.refusals.map((r) => r.error).join(" ") };
    await runRepo.update(id, paid.patch);
    for (const p of invoicePatches) await invoiceRepo.update(p.id, p.patch);
    for (const p of billPatches) await jobberBillRepo.update(p.id, p.patch);
    for (const p of notePatches) await returnRepo.update(p.id, p.patch);
    for (const p of advancePatches) await advanceRepo.update(p.id, p.patch);
    return { ok: true };
  });
}
