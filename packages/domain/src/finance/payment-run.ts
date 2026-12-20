import { can } from "../access";
import { isRealDate } from "../dates";
import { historyEntry, type Ctx, type Result } from "../procurement/requisition";
import type { Supplier } from "../masters";
import { formatMinor } from "./money";
import { creditsInRuns, invoicesInLiveRuns, isOpenCredit, type PayableInvoice, type PayableNote } from "./payables";

export const RUN_STATUSES = ["draft", "approved", "file-generated", "paid", "cancelled"] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

/** Singapore pays all suppliers (ADR-058 addendum 1). */
export const PAYING_COMPANY = "co-sg";

/** The supplier's bank account as a run reads it (the master adds who changed it). */
export interface PayeeBank {
  accountName: string;
  accountNo: string;
  ifsc?: string;
  swift?: string;
  verifiedBy?: string;
}
export type Payee = Pick<Supplier, "id" | "name" | "status"> & { bank?: PayeeBank };

export interface RunItem {
  supplierId: string;
  invoiceIds: string[];
  creditNoteIds: string[];
  /** Invoices minus credits, minor units of the run's currency. */
  amountMinor: number;
  /** The bank reference, e.g. PMT-SG-0001-1. */
  reference: string;
}

export interface PaymentRun {
  id: string;
  number: string;
  companyId: string;
  currency: string;
  payDate: string;
  status: RunStatus;
  items: RunItem[];
  madeBy: { id: string; name: string };
  createdAt: string;
  approvedBy?: { id: string; name: string };
  approvedAt?: string;
  generatedAt?: string;
  generatedBy?: string;
  paidAt?: string;
  paidOn?: string;
  cancelledAt?: string;
  history: { at: string; by: string; text: string }[];
}
export type RunPatch = Partial<Omit<PaymentRun, "id" | "number" | "items">>;

export interface RunInput {
  companyId: string;
  currency: string;
  payDate: string;
  items: { supplierId: string; invoiceIds: string[]; creditNoteIds: string[] }[];
}
export interface RunData {
  invoices: readonly PayableInvoice[];
  notes: readonly PayableNote[];
  suppliers: readonly Payee[];
  runs: readonly PaymentRun[];
}

/** PMT-SG-0001 style; the next free number. */
export function nextRunNumber(existing: readonly string[]): string {
  let max = 0;
  for (const n of existing) {
    const m = /^PMT-SG-(\d+)$/.exec(n);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `PMT-SG-${String(max + 1).padStart(4, "0")}`;
}

/** The bank reference of an item: the run's number and the item's place (1-based). */
export const itemReference = (runNumber: string, lineNo: number): string => `${runNumber}-${lineNo}`;

/** Why a supplier cannot be paid (no bank account, or one nobody verified), or null when it can. Ported from V1 payeeProblem. */
export function payeeProblem(bank: PayeeBank | undefined): string | null {
  if (!bank || !bank.accountName.trim() || !bank.accountNo.trim() || !(bank.ifsc?.trim() || bank.swift?.trim())) {
    return bank ? "its bank account is incomplete" : "it has no bank account";
  }
  return bank.verifiedBy?.trim() ? null : "its bank account is not verified";
}

const refuse = (error: string): { ok: false; error: string } => ({ ok: false, error });

/** Make a draft run from the invoices and credits chosen per supplier. */
export function makeRun(input: RunInput, data: RunData, ctx: Ctx): Result<PaymentRun> {
  if (!can(ctx.user, "payment.prepare")) return refuse("Only finance or the founder can prepare a payment run.");
  if (input.companyId !== PAYING_COMPANY) return refuse("Singapore pays all suppliers; a run is made for co-sg.");
  if (!isRealDate(input.payDate)) return refuse("Give the payment date as a real date, YYYY-MM-DD.");
  if (input.items.length === 0) return refuse("Add at least one supplier to the run.");
  const takenInvoices = invoicesInLiveRuns(data.runs);
  const usedCredits = creditsInRuns(data.runs);
  const seenInvoices = new Set<string>();
  const seenNotes = new Set<string>();
  const seenSuppliers = new Set<string>();
  const number = nextRunNumber(data.runs.map((r) => r.number));
  const items: RunItem[] = [];
  for (const it of input.items) {
    if (seenSuppliers.has(it.supplierId)) return refuse(`${it.supplierId} is in the run twice; list each supplier once.`);
    seenSuppliers.add(it.supplierId);
    const supplier = data.suppliers.find((s) => s.id === it.supplierId);
    if (!supplier) return refuse(`Supplier ${it.supplierId} does not exist.`);
    if (supplier.status !== "active") return refuse(`${supplier.name} is not active.`);
    const problem = payeeProblem(supplier.bank);
    if (problem) return refuse(`${supplier.name} cannot be paid: ${problem}.`);
    if (it.invoiceIds.length === 0) return refuse(`Choose at least one invoice for ${supplier.name}.`);
    let net = 0;
    for (const id of it.invoiceIds) {
      const inv = data.invoices.find((i) => i.id === id);
      if (!inv || inv.supplierId !== it.supplierId) return refuse(`Invoice ${id} is not an invoice of ${supplier.name}.`);
      if (seenInvoices.has(id)) return refuse(`Invoice ${inv.number} is chosen twice.`);
      seenInvoices.add(id);
      if (inv.status === "on-hold") return refuse(`Invoice ${inv.number} is on hold.`);
      if (inv.status !== "approved") return refuse(`Invoice ${inv.number} is not approved.`);
      if (takenInvoices.has(id)) return refuse(`Invoice ${inv.number} is already in a payment run.`);
      if (inv.currency !== input.currency) return refuse(`Invoice ${inv.number} is in ${inv.currency}, the run in ${input.currency}; nothing is converted.`);
      net += inv.totalMinor;
    }
    for (const id of it.creditNoteIds) {
      const n = data.notes.find((x) => x.id === id);
      if (!n || n.supplierId !== it.supplierId) return refuse(`Credit ${id} is not a note of ${supplier.name}.`);
      if (seenNotes.has(id)) return refuse(`${n.number} is chosen twice.`);
      seenNotes.add(id);
      if (!isOpenCredit(n)) return refuse(`${n.number} is not an acknowledged debit note.`);
      if (n.appliedTo && !it.invoiceIds.includes(n.appliedTo)) {
        return refuse(`${n.number} is applied to ${data.invoices.find((i) => i.id === n.appliedTo)?.number ?? n.appliedTo}; it is paid with that invoice.`);
      }
      if (usedCredits.has(id)) return refuse(`${n.number} is already applied in a payment run.`);
      if (n.currency !== input.currency) return refuse(`${n.number} is in ${n.currency}, the run in ${input.currency}; nothing is converted.`);
      net -= n.totalMinor;
    }
    const creditNoteIds = [...it.creditNoteIds];
    const chosen = it.invoiceIds.map((id) => data.invoices.find((i) => i.id === id)!);
    const free = (n: PayableNote) => n.supplierId === it.supplierId && n.currency === input.currency && isOpenCredit(n) && !usedCredits.has(n.id) && !seenNotes.has(n.id);
    const take = (n: PayableNote) => {
      seenNotes.add(n.id);
      creditNoteIds.push(n.id);
      net -= n.totalMinor;
    };
    // R6 (1): a credit applied to a chosen invoice is paid with it.
    for (const n of data.notes) if (n.appliedTo && it.invoiceIds.includes(n.appliedTo) && free(n)) take(n);
    // R6 (2): an open advance on the order of a chosen invoice, when it is not more than that order's chosen invoices.
    for (const poId of new Set(chosen.map((i) => i.poId))) {
      let room = chosen.filter((i) => i.poId === poId).reduce((sum, i) => sum + i.totalMinor, 0);
      for (const n of data.notes) {
        if (n.type !== "advance" || n.poId !== poId || n.appliedTo || !free(n) || n.totalMinor > room) continue;
        room -= n.totalMinor;
        take(n);
      }
    }
    if (net <= 0) return refuse(`${supplier.name} nets to ${formatMinor(net, input.currency)} ${input.currency}; nothing to pay.`);
    items.push({ supplierId: it.supplierId, invoiceIds: [...it.invoiceIds], creditNoteIds, amountMinor: net, reference: itemReference(number, items.length + 1) });
  }
  return {
    ok: true,
    patch: {
      id: number,
      number,
      companyId: input.companyId,
      currency: input.currency,
      payDate: input.payDate,
      status: "draft",
      items,
      madeBy: { id: ctx.user.id, name: ctx.user.name },
      createdAt: ctx.at,
      history: [historyEntry(ctx, `${ctx.user.name} made ${number}.`)],
    },
  };
}

/** Approve a draft run; the approver is not the maker. */
export function approveRun(run: PaymentRun, ctx: Ctx): Result<RunPatch> {
  if (!can(ctx.user, "payment.approve")) return refuse("Only finance or the founder can approve a payment run.");
  if (run.status !== "draft") return refuse(`${run.number} is ${run.status}; only a draft can be approved.`);
  if (ctx.user.id === run.madeBy.id) return refuse("Someone other than the person who made the run must approve it.");
  return {
    ok: true,
    patch: { status: "approved", approvedBy: { id: ctx.user.id, name: ctx.user.name }, approvedAt: ctx.at, history: [...run.history, historyEntry(ctx, `${ctx.user.name} approved ${run.number}.`)] },
  };
}

const csvCell = (v: string | number): string => {
  // A leading = + - @ would run as a formula in a spreadsheet.
  const s = /^[=+\-@\t\r]/.test(String(v)) && typeof v === "string" ? `'${v}` : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** The bank list of an approved run, once: the CSV and the fields to save. */
export function generateBankList(run: PaymentRun, suppliers: readonly Payee[], ctx: Ctx): Result<RunPatch & { csv: string }> {
  if (!can(ctx.user, "payment.prepare")) return refuse("Only finance or the founder can make the bank list.");
  if (run.status === "file-generated" || run.generatedAt) return refuse(`The bank list for ${run.number} was already made; it is made once.`);
  if (run.status !== "approved") return refuse(`${run.number} is ${run.status}; approve it before making the bank list.`);
  const rows: (string | number)[][] = [["Payee", "Account name", "Account no", "IFSC/SWIFT", "Amount", "Currency", "Reference"]];
  for (const it of run.items) {
    const s = suppliers.find((x) => x.id === it.supplierId);
    const problem = s ? payeeProblem(s.bank) : "it does not exist";
    if (!s || problem) return refuse(`${s?.name ?? it.supplierId} cannot be paid: ${problem}.`);
    rows.push([s.name, s.bank!.accountName, s.bank!.accountNo, s.bank!.ifsc?.trim() || s.bank!.swift!, formatMinor(it.amountMinor, run.currency), run.currency, it.reference]);
  }
  return {
    ok: true,
    patch: {
      csv: rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n",
      status: "file-generated",
      generatedAt: ctx.at,
      generatedBy: ctx.user.name,
      history: [...run.history, historyEntry(ctx, `${ctx.user.name} made the bank list.`)],
    },
  };
}

/** Mark a run paid on `payDate`, once its bank list exists. */
export function markPaid(run: PaymentRun, payDate: string, ctx: Ctx): Result<RunPatch> {
  if (!can(ctx.user, "payment.approve")) return refuse("Only finance or the founder can mark a payment run paid.");
  if (run.status !== "file-generated") return refuse(`${run.number} is ${run.status}; make the bank list before marking it paid.`);
  if (!isRealDate(payDate)) return refuse("Give the payment date as a real date, YYYY-MM-DD.");
  return { ok: true, patch: { status: "paid", paidAt: ctx.at, paidOn: payDate, history: [...run.history, historyEntry(ctx, `${ctx.user.name} marked ${run.number} paid on ${payDate}.`)] } };
}

/** Cancel a run that is still a draft or approved; this frees its invoices and credits. */
export function cancelRun(run: PaymentRun, ctx: Ctx): Result<RunPatch> {
  if (!can(ctx.user, "payment.prepare")) return refuse("Only finance or the founder can cancel a payment run.");
  if (run.status !== "draft" && run.status !== "approved") return refuse(`${run.number} is ${run.status}; only a draft or approved run can be cancelled.`);
  return { ok: true, patch: { status: "cancelled", cancelledAt: ctx.at, history: [...run.history, historyEntry(ctx, `${ctx.user.name} cancelled ${run.number}.`)] } };
}

