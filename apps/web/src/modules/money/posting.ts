import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { recordHref, type RecordKind } from "@/src/shell/links";

import { can } from "@enzi/domain/access";
import { localToday } from "@enzi/domain/dates";
import type { Location, Material } from "@enzi/domain";
import { bookProblem, type Book } from "@enzi/domain/finance/books";
import type { Period } from "@enzi/domain/finance/calendar";
import type { ChartAccount } from "@enzi/domain/finance/books";
import { chartFrom } from "@enzi/domain/finance/chart";
import { tagStore } from "@enzi/domain/finance/statements";
import { coversOne, forEvent, openEvents, openSales, splitRestores } from "@enzi/domain/finance/posted-events";
import { sourceKey, validateJournal, type Journal, type NewJournal } from "@enzi/domain/finance/journal";
import type { LandedCost } from "@enzi/domain/finance/landed-cost";
import type { RateRow } from "@enzi/domain/finance/money";
import { postingRefusal } from "@enzi/domain/finance/periods";
import { lockRefusal, type ModuleLock } from "@enzi/domain/finance/locks";
import { postDebitNote, postJobberBill, postLandedCost, postReceipt, postSupplierInvoice, type JournalDraft } from "@enzi/domain/finance/post-buying";
import {
  postCancelledPoints,
  postCreditIssueWithoutNote,
  postCreditNote,
  postPoints,
  postPosInvoice,
  postTillClose,
  postWebInvoice,
  postWebPayment,
  type Posting,
} from "@enzi/domain/finance/post-selling";
import { postBusinessCreditNote, postBusinessInvoice, postCustomerReceipt, postReceiptCancel } from "@enzi/domain/finance/post-receivable";
import type { CustomerReceipt } from "@enzi/domain/finance/receivables";
import { postWipClearance, postWipWriteOff, wipClearanceDate } from "@enzi/domain/finance/post-wip";
import { postConversion } from "@enzi/domain/finance/post-conversion";
import type { Conversion } from "@enzi/domain/stock/conversion";
import type { ProductionOrder } from "@enzi/domain/production/order";
import { postCapitalisation, postCogs, postShrinkage, dayOf, type StockPosting } from "@enzi/domain/finance/post-stock";
import { cogs, type CostEvent } from "@enzi/domain/finance/valuation";
import type { Style } from "@enzi/domain/product/style";
import type { PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import type { Receipt } from "@enzi/domain/procurement/receipt";
import type { Ctx } from "@enzi/domain/procurement/requisition";
import type { ReturnNote } from "@enzi/domain/procurement/return-note";
import type { JobberBill } from "@enzi/domain/procurement/jobber-bill";
import { postAdvance, type Advance } from "@enzi/domain/finance/supplier-advance";
import { postCreditSettlement, postRefund, type CreditEvent } from "@enzi/domain/finance/vendor-credit";
import { postClaimRecovery, type Claim } from "@enzi/domain/finance/claim";
import { matchInvoice, type SupplierInvoice } from "@enzi/domain/procurement/supplier-invoice";
import type { Order } from "@enzi/domain/sales/order";
import type { PointEntry } from "@enzi/domain/sales/loyalty";
import type { CreditEntry } from "@enzi/domain/sales/store-credit";
import { isMaterialSku, type Movement } from "@enzi/domain/stock/ledger";

import { invoiceRepo } from "../buying/invoices/data";
import { jobberBillRepo } from "../buying/jobber-bills/data";
import { costEvents, landedCostRepo, landedSplit } from "./landed-costs/data";
import { advanceRepo } from "./advances/data";
import { claimRepo } from "./claims/data";
import { receiptRepo as customerReceiptRepo } from "./receivables/data";
import { creditEventRepo } from "./payables/credits";
import { apBooked, toPayableAdvance, toPayableNote } from "./payment-runs/data";
import { materialRepo } from "../buying/materials/data";
import { fxRepo, locationRepo } from "../buying/masters";
import { poRepo } from "../buying/purchase-orders/data";
import { receiptRepo } from "../buying/receipts/data";
import { returnRepo } from "../buying/returns/data";
import { creditRepo, pointsRepo } from "../selling/customers/data";
import { customerReturnRepo, type ReturnRow } from "../selling/customer-returns/data";
import { orderRepo } from "../selling/orders/data";
import { creditNoteRepo, taxInvoiceRepo, type StoredCreditNote, type StoredInvoice } from "../selling/tax-invoices/data";
import { saleRepo, sessionRepo, type SaleRow, type SessionRow } from "../selling/till/data";
import { productionOrderRepo } from "../making/production-orders/data";
import { ledgerRepo } from "../stock/ledger/data";
import { styleRepo } from "../stock/styles/data";
import { conversionHref, conversionRepo } from "../stock/conversions/data";
import { accountRepo, storeIdsOf } from "./chart/data";
import { bookRepo, journalRepo, lockRepo, periodRepo, postJournals } from "./data";
import { companyCode } from "./data";

export type PostingData = {
  books: readonly (Book & { name?: string })[];
  rates: readonly RateRow[];
  periods: readonly Period[];
  /** Module locks (E24). */
  locks?: readonly ModuleLock[];
  journals: readonly Journal[];
  materials: readonly Pick<Material, "id" | "name" | "kind" | "styleCode" | "colourCode">[];
  styles: readonly Style[];
  pos: readonly PurchaseOrder[];
  receipts: readonly Receipt[];
  invoices: readonly SupplierInvoice[];
  /** There is no jobber-bill store before E18.5. */
  jobberBills?: readonly JobberBill[];
  /** There is no production-order list before E19.2. */
  productionOrders?: readonly ProductionOrder[];
  /** Supplier advances: every one posts in the Singapore book on its paid-on date. */
  advances?: readonly Advance[];
  /** Saved applies and refunds: a settlement posts its FX difference, a refund its bank entry (E13.6). */
  creditEvents?: readonly CreditEvent[];
  notes: readonly ReturnNote[];
  landedCosts?: readonly LandedCost[];
  /** Carrier claims: money received posts on the day it came (E33.7). */
  claims?: readonly Claim[];
  /** Customer receipts and write-offs (E26.6); a cancelled one also posts its reverse. */
  customerReceipts?: readonly CustomerReceipt[];
  taxInvoices: readonly StoredInvoice[];
  sales: readonly SaleRow[];
  orders: readonly Order[];
  creditNotes: readonly StoredCreditNote[];
  creditEntries: readonly (CreditEntry & { id: string; createdAt: string })[];
  pointEntries: readonly (PointEntry & { id: string; createdAt: string })[];
  returns: readonly ReturnRow[];
  sessions: readonly SessionRow[];
  movements: readonly Movement[];
  /** Stock conversions (E7). */
  conversions?: readonly Conversion[];
  /** Without locations nothing is tagged by store and store ids are not checked. */
  locations?: readonly Location[];
  /** The live chart; the starter chart when absent. */
  chart?: readonly ChartAccount[];
};

/** A journal ready to number: `postJournals` needs `by` and `at` added. */
export type PendingDraft = JournalDraft;
export type PostingException = { sourceType: string; sourceId: string; label: string; reason: string; href?: string; /** The source book and its date, so a period can count its exceptions. */ companyId?: string; date?: string; /** Each journal it would post; absent when none could be built. */ legs?: { companyId: string; date: string }[] };
export type Pending = { drafts: PendingDraft[]; exceptions: PostingException[]; /** Events before each book's ledger start, by company: opening history, not posted. */ earlier?: Record<string, number> };

const HREF_KIND: Record<string, RecordKind> = {
  receipt: "receipts",
  "supplier-invoice": "invoices",
  "debit-note": "returns",
  "pos-invoice": "tax-invoices",
  "web-payment": "orders",
  "web-invoice": "tax-invoices",
  "business-invoice": "tax-invoices",
  "credit-note": "credit-notes",
  "till-close": "till-sessions",
  "landed-cost": "landed-costs",
  "stock-adjustment": "adjustments",
  "stock-count": "counts",
};
export const sourceHref = (type: string, id: string): string | undefined =>
  type === "stock-conversion" ? conversionHref(id) : HREF_KIND[type] ? recordHref(HREF_KIND[type]!, id) : type === "jobber-bill" ? "/buying/jobber-bills" : type === "wip-clearance" || type === "wip-write-off" ? "/making/wip" : type === "supplier-advance" ? "/buying/purchase-orders" : type === "credit-settlement" || type === "vendor-refund" ? "/money/payables" : type === "claim-recovery" ? "/money/claims" : type === "customer-receipt" || type === "customer-write-off" || type === "customer-receipt-cancel" ? "/money/receivables" : undefined;

type Outcome = { drafts: readonly (JournalDraft | NewJournal)[] } | { refusal: string } | undefined;
const fromPosting = (p: Posting | undefined): Outcome => (p === undefined ? undefined : "refusal" in p ? p : { drafts: [p.draft] });
const fromStock = (p: StockPosting): Outcome => p;
/** A draft without the poster's `by` and `at`. */
const plain = (d: JournalDraft | NewJournal): PendingDraft => {
  const { by: _by, at: _at, ...rest } = d as JournalDraft & { by?: string; at?: string };
  return rest;
};

/** Tags the income and expense lines with the store; a location that is not a store leaves the drafts as they are. */
const tagged = (data: PostingData, out: Outcome, locationId: string | undefined): Outcome => {
  if (!out || "refusal" in out || locationId === undefined || !data.locations || !storeIdsOf(data.locations).includes(locationId)) return out;
  return { drafts: out.drafts.map((d) => tagStore(d, locationId, data.chart)) };
};

const sameDay = (at: string) => dayOf(at);
const idOf = (x: { id: string }) => x.id;
const acknowledgedOn = (n: ReturnNote): string => {
  const h = [...n.history].reverse().find((e) => /acknowledged/i.test(e.text));
  return h ? dayOf(h.at) : n.raisedOn;
};

/** What the stock sent back on a goods return cost, by inventory account, at the average on the sent date. */
function returnCost(movements: readonly Movement[], events: readonly CostEvent[], note: ReturnNote, companyId: string, date: string): { costMinor: Record<string, number> } | { refusal: string } {
  const rows = movements.filter((m) => m.kind === "supplier-return" && m.refType === "return-note" && m.refId === note.id);
  if (rows.length === 0) return { refusal: `${note.number}: no stock left for this return in the data.` };
  const costMinor: Record<string, number> = {};
  for (const m of rows) {
    const c = cogs(events, m.skuId, -m.qty, companyId, date);
    if (!c.ok) return { refusal: `${note.number}: ${c.error}` };
    const account = isMaterialSku(m.skuId) ? "1310" : companyId === IN ? "1300" : "1320";
    costMinor[account] = (costMinor[account] ?? 0) + c.patch.valueMinor;
  }
  return { costMinor };
}

type Source = { type: string; id: string; label: string; date: string; companyId: string; out: Outcome };
const IN = "co-in";

/** What has no journal yet: drafts ready to post, and the sources that cannot post, each with the reason. */
export function pendingPostings(data: PostingData): Pending {
  const keys = data.journals.flatMap((j) => (j.source === "manual" ? [] : [j.source.key]));
  const posted = (type: string, id: string) => keys.some((k) => k === sourceKey(type, id) || k.startsWith(`${sourceKey(type, id)}:`));
  const env = { rates: data.rates, books: data.books };
  const garmentIds = new Set(data.materials.filter((m) => m.kind === "garment").map(idOf));
  const sources: Source[] = [];
  const add = (type: string, id: string, label: string, date: string, companyId: string, run: () => Outcome) => {
    if (!posted(type, id)) sources.push({ type, id, label, date, companyId, out: run() });
  };
  const inputs = { ...data, landedCosts: data.landedCosts ?? [] };
  const { events, customs } = costEvents(inputs);
  const poOf = (id: string) => data.pos.find((p) => p.id === id);
  const noPo = (id: string): Outcome => ({ refusal: `Purchase order ${id} is not in the data.` });

  for (const receipt of data.receipts.filter((r) => r.status === "posted")) {
    add("receipt", receipt.id, `Receipt ${receipt.number}`, receipt.receivedOn, poOf(receipt.poId)?.companyId ?? IN, () => {
      const po = poOf(receipt.poId);
      return po ? postReceipt({ ...env, receipt, po, garmentIds }) : noPo(receipt.poId);
    });
  }
  for (const invoice of data.invoices.filter((i) => i.status === "approved" || i.status === "paid")) {
    add("supplier-invoice", invoice.id, `Supplier invoice ${invoice.number}`, invoice.invoiceDate, poOf(invoice.poId)?.companyId ?? IN, () => {
      const po = poOf(invoice.poId);
      if (!po) return noPo(invoice.poId);
      const match = matchInvoice(po, invoice, data.invoices.filter((o) => o.poId === invoice.poId && o.id !== invoice.id));
      return postSupplierInvoice({ ...env, invoice: { ...invoice, status: "approved" }, po, match, receipts: data.receipts.filter((r) => r.poId === invoice.poId) });
    });
  }
  for (const advance of data.advances ?? []) {
    add("supplier-advance", advance.id, `Advance ${advance.number}`, advance.paidOn, "co-sg", () => postAdvance({ ...env, advance }));
  }
  const creditSource = (id: string) => (data.advances ?? []).some((a) => a.id === id) ? "supplier-advance" : "debit-note";
  const creditOf = (id: string) => {
    const a = (data.advances ?? []).find((x) => x.id === id);
    const n = data.notes.find((x) => x.id === id);
    return a ? toPayableAdvance(a) : n ? toPayableNote(n) : undefined;
  };
  for (const e of data.creditEvents ?? []) {
    if (e.kind === "settlement") {
      const invoice = data.invoices.find((i) => i.id === e.subjectId);
      add("credit-settlement", e.subjectId, `Settlement of ${invoice?.number ?? e.subjectId}`, e.date, "co-sg", () => {
        const invoiceBooked = apBooked(data.journals, "supplier-invoice", e.subjectId);
        if (!invoice || invoiceBooked === undefined) return { refusal: `Post the invoice first: ${invoice?.number ?? e.subjectId} has no payable in the books.` };
        let credits = 0;
        for (const id of e.creditIds) {
          const booked = apBooked(data.journals, creditSource(id), id);
          if (booked === undefined) return { refusal: `Post ${creditOf(id)?.number ?? id} first: it has no entry in the books.` };
          credits += booked;
        }
        return postCreditSettlement({ ...env, invoice, invoiceBookedMinor: invoiceBooked, creditsBookedMinor: credits, date: e.date });
      });
    } else {
      const credit = creditOf(e.subjectId);
      add("vendor-refund", e.subjectId, `Refund of ${credit?.number ?? e.subjectId}`, e.date, "co-sg", () => {
        const booked = apBooked(data.journals, creditSource(e.subjectId), e.subjectId);
        if (!credit || booked === undefined) return { refusal: `Post ${credit?.number ?? e.subjectId} first: it has no entry in the books.` };
        return postRefund({ ...env, credit, bookedMinor: -booked, date: e.date });
      });
    }
  }
  for (const claim of data.claims ?? []) {
    if (!claim.recovered) continue;
    add("claim-recovery", claim.id, `Recovery on claim ${claim.number}`, claim.recovered.on, claim.companyId, () => postClaimRecovery({ ...env, claim }));
  }
  for (const bill of (data.jobberBills ?? []).filter((b) => b.status === "approved")) {
    add("jobber-bill", bill.id, `Jobber bill ${bill.number}`, bill.billDate, bill.companyId, () => postJobberBill({ ...env, bill }));
  }
  const closedOrders = (data.productionOrders ?? []).filter((o) => o.status === "closed");
  for (const order of closedOrders) {
    for (const bill of (data.jobberBills ?? []).filter((b) => b.status === "approved" && b.lines.some((l) => l.orderId === order.id))) {
      if (!keys.includes(sourceKey("jobber-bill", bill.id, bill.companyId === "co-sg" ? undefined : "in"))) continue;
      add("wip-clearance", `${order.id}:${bill.id}`, `WIP cleared ${order.number} ${bill.number}`, wipClearanceDate(bill, order), bill.companyId, () => postWipClearance({ ...env, bill, order }));
    }
  }
  // A sent goods return posts on the day it left, at cost; every other note when the supplier acknowledged it.
  const sentOn = (n: ReturnNote) => (n.type === "goods-return" ? n.sent?.on : undefined);
  for (const note of data.notes.filter((n) => sentOn(n) !== undefined || ((n.type !== "credit-note-request" || n.supplierCredit) && (n.status === "acknowledged" || n.status === "settled")))) {
    const date = sentOn(note) ?? note.supplierCredit?.date ?? acknowledgedOn(note);
    add("debit-note", note.id, `Debit note ${note.number}`, date, poOf(note.poId)?.companyId ?? IN, () => {
      const po = poOf(note.poId);
      if (!po) return noPo(note.poId);
      if (sentOn(note) === undefined) return postDebitNote({ ...env, note, po, date, garmentIds });
      const cost = returnCost(data.movements, events, note, po.companyId, date);
      return "refusal" in cost ? cost : postDebitNote({ ...env, note, po, date, garmentIds, costMinor: cost.costMinor });
    });
  }
  for (const lc of (data.landedCosts ?? []).filter((l) => l.status === "posted")) {
    const last = lc.history[lc.history.length - 1];
    const lcDate = last ? sameDay(last.at) : lc.createdAt.slice(0, 10);
    add("landed-cost", lc.id, `Landed cost ${lc.number}`, lcDate, lc.charges[0]?.payerCompanyId ?? IN, () => {
      const s = landedSplit(inputs, events, lc, lcDate);
      return "refusal" in s ? s : postLandedCost({ ...env, lc, date: lcDate, split: s.split });
    });
  }
  for (const invoice of data.taxInvoices) {
    if (invoice.refType === "pos-sale") {
      add("pos-invoice", invoice.id, `POS invoice ${invoice.number}`, invoice.date, IN, () => {
        const sale = data.sales.find((s) => s.number === invoice.refId);
        return sale ? tagged(data, fromPosting(postPosInvoice(invoice, sale)), sale.storeId) : { refusal: `POS invoice ${invoice.number}: sale ${invoice.refId} is not in the data.` };
      });
    } else if (invoice.refType === "business-delivery") {
      add("business-invoice", invoice.id, `Business invoice ${invoice.number}`, invoice.date, IN, () => fromPosting(postBusinessInvoice(invoice)));
    } else {
      add("web-invoice", invoice.id, `Web invoice ${invoice.number}`, invoice.date, IN, () => fromPosting(postWebInvoice(invoice)));
    }
  }
  for (const order of data.orders) {
    const p = order.payment;
    if (p.amount + p.storeCredit + p.points <= 0) continue;
    add("web-payment", order.id, `Web payment ${order.number}`, dayOf(p.paidAt), IN, () => fromPosting(postWebPayment(order)));
  }
  // The receipt on its day and, once cancelled, the reverse on the day it was cancelled: each day is judged by itself (R13).
  for (const r of data.customerReceipts ?? []) {
    const [type, name] = r.kind === "write-off" ? ["customer-write-off", "Write-off"] : ["customer-receipt", "Receipt"];
    add(type!, r.id, `${name} ${r.number}`, r.on, IN, () => fromPosting(postCustomerReceipt(r)));
    if (r.cancelled) add("customer-receipt-cancel", r.id, `${name} ${r.number} cancelled`, r.cancelled.on, IN, () => fromPosting(postReceiptCancel(r)));
  }
  const returnOfNote = (noteId: string) => data.returns.find((r) => r.creditNoteId === noteId);
  // Which "restore" entry belongs to which return's credit note, and which were given back by a cancel (E38.16).
  const restores = splitRestores({
    restores: data.pointEntries.filter((e) => e.kind === "restore"),
    credits: data.creditEntries.filter((e) => e.kind === "issue"),
    cancelledOrders: new Set(data.orders.filter((o) => o.lines.some((l) => l.cancelledQty > 0)).map((o) => o.number)),
    returns: data.returns,
    notes: data.creditNotes,
  });
  const paidWithPoints = (number: string) =>
    data.orders.some((o) => o.number === number && o.payment.points > 0) || data.sales.some((s) => s.number === number && s.tenders.some((t) => t.method === "points" && t.amount > 0));
  for (const note of data.creditNotes) {
    add("credit-note", note.id, `Credit note ${note.number}`, note.date, IN, () => {
      if (data.taxInvoices.some((i) => i.number === note.originalInvoiceNumber && i.refType === "business-delivery")) return fromPosting(postBusinessCreditNote(note));
      const ret = returnOfNote(note.id);
      const issued = ret ? data.creditEntries.filter((e) => e.kind === "issue" && e.ref === ret.id).reduce((s, e) => s + e.amount, 0) : 0;
      const restored = ret ? (restores.byReturn.get(ret.id) ?? 0) : 0;
      return tagged(data, fromPosting(postCreditNote(note, issued, restored, ret ? paidWithPoints(ret.orderNumber) : false)), ret?.locationId);
    });
  }
  // Store credit and points can happen several times to one order: one event per entry, under its own key (E38.15).
  const addEntries = <T extends { id: string; at: string; ref: string }>(type: string, entries: readonly T[], groupOf: (e: T) => string, post: (e: T) => Posting | undefined, label: (e: T) => string) => {
    type Event = { id: string; entry: T; out: Posting | undefined; draft: NewJournal | undefined };
    const groups = new Map<string, Event[]>();
    for (const entry of entries) {
      const group = groupOf(entry);
      const events = groups.get(group) ?? [];
      groups.set(group, events);
      const out = post(entry);
      events.push({ id: entry.id, entry, out, draft: out && "draft" in out ? out.draft : undefined });
    }
    for (const [group, events] of groups) {
      const open = openEvents(sourceKey(type, group), events, data.journals, (old, left) =>
        coversOne(old, left.filter((e): e is Event & { draft: NewJournal } => e.draft !== undefined)),
      );
      for (const { id, entry, out, draft } of open) {
        sources.push({ type, id: `${group}:${id}`, label: label(entry), date: dayOf(entry.at), companyId: IN, out: fromPosting(draft ? { draft: forEvent(draft, id) } : out) });
      }
    }
  };
  const noted = new Set(data.returns.filter((r) => r.creditNoteId).map((r) => r.id));
  addEntries("credit-issue", data.creditEntries.filter((e) => e.kind === "issue" && !noted.has(e.ref)), (e) => e.ref, postCreditIssueWithoutNote, (e) => `Store credit issued ${e.ref}`);
  addEntries("points", data.pointEntries.filter((e) => e.kind === "earn" || e.kind === "reverse"), (e) => `${e.ref}:${e.kind}`, postPoints, (e) => `Points ${e.kind} ${e.ref}`);
  // Points a cancel gave back leave customer advances; an entry of a half-saved return waits as an exception.
  const unfinished = new Set(restores.unfinished);
  addEntries(
    "points",
    [...restores.cancels, ...restores.unfinished],
    (e) => `${e.ref}:restore`,
    (e) => (unfinished.has(e) ? { refusal: "The credit note of this return is missing." } : postCancelledPoints(e)),
    (e) => `Points restore ${e.ref}`,
  );
  for (const session of data.sessions.filter((s) => s.status !== "open")) {
    add("till-close", session.id, `Till close ${session.id}`, session.closedAt ? dayOf(session.closedAt) : dayOf(session.openedAt), IN, () => tagged(data, fromPosting(postTillClose(session)), session.storeId));
  }

  for (const t of customs) {
    if (!posted("customs-transfer", t.tid)) sources.push({ type: "customs-transfer", id: t.tid, label: t.label, date: t.date, companyId: "co-sg", out: t.result });
  }
  for (const c of data.conversions ?? []) {
    add("stock-conversion", c.id, `Conversion ${c.number}`, dayOf(c.at), IN, () => {
      const out = postConversion(c, events, data.styles);
      return typeof out === "string" ? { refusal: out } : { drafts: [out] };
    });
  }

  // Cost of sales: one journal per order, owner and shipping action, so a later shipment is not lost (E38.15).
  const actions = new Map<string, Set<string>>();
  for (const m of data.movements) {
    if (m.kind !== "sale" || m.refType !== "sales-order") continue;
    const k = `${m.ownerId}|${m.refId}`;
    actions.set(k, (actions.get(k) ?? new Set()).add(m.at));
  }
  for (const { id: at, refId, ownerId, rows } of openSales(data.movements, data.journals)) {
    const out = postCogs(rows, events, data.styles);
    const places = new Set(rows.map((m) => m.locationId));
    const place = places.size === 1 && rows.every((m) => m.refType === "pos-sale") ? rows[0]!.locationId : undefined;
    const several = (actions.get(`${ownerId}|${refId}`)?.size ?? 0) > 1;
    const label = several ? `COGS ${refId}, ${new Date(at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false })}` : `COGS ${refId}`;
    const stamped: StockPosting = "refusal" in out ? out : { drafts: out.drafts.map((d) => forEvent(d, at)) };
    sources.push({ type: "cogs", id: `${refId}:${at}`, label, date: rows.map((m) => dayOf(m.at)).sort().pop()!, companyId: ownerId, out: tagged(data, fromStock(stamped), place) });
  }

  // Stock: one call per reference and owner, so one missing cost does not hide the others.
  const groups = new Map<string, Movement[]>();
  for (const m of data.movements) {
    if (m.refId === undefined || m.refType === undefined) continue;
    if (m.kind !== "sale-return" && m.kind !== "consumption" && !(m.kind === "adjustment" && m.refType === "adjustment") && !(m.kind === "count-correction" && m.refType === "count")) continue;
    const k = `${m.kind}|${m.ownerId}|${m.refId}`;
    groups.set(k, [...(groups.get(k) ?? []), m]);
  }
  const writtenOff = new Map(closedOrders.filter((o) => o.writeOff).map((o) => [o.id, o]));
  for (const [k, rows] of groups) {
    const [kind, owner, refId] = k.split("|") as [Movement["kind"], string, string];
    const off = kind === "consumption" ? writtenOff.get(refId) : undefined;
    if (off) {
      if (!keys.includes(sourceKey("wip-write-off", refId, owner))) {
        sources.push({ type: "wip-write-off", id: refId, label: `WIP write-off ${off.number}`, date: rows.map((m) => dayOf(m.at)).sort().pop()!, companyId: owner, out: fromStock(postWipWriteOff(rows, events, off)) });
      }
      continue;
    }
    const shrink = kind === "adjustment" || kind === "count-correction";
    const type = kind === "sale-return" ? "cogs-return" : kind === "adjustment" ? "stock-adjustment" : kind === "count-correction" ? "stock-count" : "capitalisation";
    if (keys.includes(sourceKey(type, refId, owner))) continue;
    const label = kind === "consumption" ? `Capitalisation ${refId}` : kind === "adjustment" ? `Stock adjustment ${refId}` : kind === "count-correction" ? `Stock count ${refId}` : `COGS return ${refId}`;
    const out = kind === "consumption" ? postCapitalisation(rows, events) : shrink ? postShrinkage(rows, events, data.styles, type as "stock-adjustment" | "stock-count") : postCogs(rows, events, data.styles);
    const at = new Set(rows.map((m) => m.locationId));
    const place = kind !== "consumption" && at.size === 1 && (shrink || rows.every((m) => m.refType === "customer-return")) ? rows[0]!.locationId : undefined;
    sources.push({ type, id: refId, label, date: rows.map((m) => dayOf(m.at)).sort().pop()!, companyId: owner, out: tagged(data, fromStock(out), place) });
  }

  return finish(data, sources);
}

/** Splits the sources into drafts that pass the book and period checks and exceptions with the reason. */
function finish(data: PostingData, sources: readonly Source[]): Pending & { earlier: Record<string, number> } {
  const earlier: Record<string, number> = {};
  const drafts: PendingDraft[] = [];
  const exceptions: PostingException[] = [];
  const known = new Set(data.journals.flatMap((j) => (j.source === "manual" ? [] : [j.source.key])));
  const storeIds = data.locations ? storeIdsOf(data.locations) : undefined;
  for (const s of sources) {
    const refuse = (reason: string, legs?: PostingException["legs"]) => exceptions.push({ sourceType: s.type, sourceId: s.id, label: s.label, reason, href: sourceHref(s.type, s.id), companyId: s.companyId, date: s.date, legs });
    if (!s.out) continue;
    const goLive = goLiveOf(data.periods, s.companyId, data.journals);
    if (goLive !== undefined && s.date < goLive) {
      earlier[s.companyId] = (earlier[s.companyId] ?? 0) + 1;
      continue;
    }
    if ("refusal" in s.out) {
      refuse(s.out.refusal);
      continue;
    }
    const mine = s.out.drafts.map((d) => plain(d)).filter((d) => !known.has(d.source.key));
    const problem = mine
      .map((d) => {
        const book = data.books.find((b) => b.companyId === d.companyId);
        return !book ? `There is no book for ${d.companyId}.` : (bookProblem(book) ?? validateJournal(d, book, data.chart, storeIds) ?? postingRefusal([...data.periods], d.companyId, d.date) ?? lockRefusal(data.locks ?? [], d, book.name ?? d.companyId));
      })
      .find((p) => p !== undefined);
    if (problem) refuse(problem, mine.map((d) => ({ companyId: d.companyId, date: d.date })));
    else
      for (const d of mine) {
        known.add(d.source.key);
        drafts.push(d);
      }
  }
  return { drafts, exceptions, earlier };
}

/** The ledger starts on the first open period of the book: earlier events are opening history. */
export function goLiveOf(periods: readonly Period[], companyId: string, journals: readonly Journal[] = []): string | undefined {
  const mine = periods.filter((p) => p.companyId === companyId);
  const open = mine.filter((p) => p.status === "open").map((p) => p.start).sort()[0];
  const first = journals.filter((j) => j.companyId === companyId).map((j) => j.date).sort()[0];
  const firstPeriod = first === undefined ? undefined : mine.find((p) => p.start <= first && first <= p.end)?.start;
  return [open, firstPeriod].filter((x): x is string => x !== undefined).sort()[0];
}

export type PostRun = { posted: number; exceptions: PostingException[]; /** Set when nothing was tried, e.g. the user may not post. */ refusal?: string };
const NOT_ALLOWED = "Only finance or the founder can post.";

/** The id an exception shows; for the events that repeat on one order it names the event, as the pending list does (E38.15). */
const exceptionId = ({ source, companyId }: PendingDraft): string => {
  if (source.type === "cogs") return `${source.id}:${source.key.slice(sourceKey("cogs", source.id, companyId).length + 1)}`;
  return source.type === "credit-issue" || source.type === "points" ? source.key.slice(source.type.length + 1) : source.id;
};

/** Posts the pending drafts company by company in date order, one batch each. A refused draft becomes an exception and the rest still post. */
export function postDrafts(pending: Pending, ctx: Ctx): Promise<PostRun> {
  return (async () => {
    if (!can(ctx.user, "money.post")) return { posted: 0, exceptions: [], refusal: NOT_ALLOWED };
    const exceptions = [...pending.exceptions];
    let posted = 0;
    const withBy = (d: PendingDraft) => ({ ...d, by: ctx.user.id, at: ctx.at });
    for (const companyId of [...new Set(pending.drafts.map((d) => d.companyId))].sort()) {
      let batch = pending.drafts.filter((d) => d.companyId === companyId).sort((a, b) => a.date.localeCompare(b.date) || a.source.key.localeCompare(b.source.key));
      for (let round = 0; round < 3 && batch.length > 0; round++) {
        const r = await postJournals(batch.map(withBy), ctx);
        if (r.ok) {
          posted += r.posted.length;
          break;
        }
        const bad = new Set(r.refusals.map((x) => x.index));
        for (const x of r.refusals) {
          const d = batch[x.index];
          if (d) exceptions.push({ sourceType: d.source.type, sourceId: exceptionId(d), label: d.memo, reason: x.error, href: sourceHref(d.source.type, d.source.id) });
        }
        batch = batch.filter((_, i) => !bad.has(i));
      }
    }
    return { posted, exceptions };
  })();
}

const ALL = { pageSize: 10_000 } as const;
export const POSTING_KEY = "money-posting";

export async function loadPostingData(): Promise<PostingData> {
  const [books, rates, periods, journals, materials, styles, pos, receipts, invoices, notes, taxInvoices, sales, orders, creditNotes, creditEntries, pointEntries, returns, sessions, movements, locations, accounts, jobberBills, productionOrders, advances, creditEvents, conversions, locks, landedCosts, claims, customerReceipts] =
    await Promise.all([
      bookRepo.list(ALL), fxRepo.list(ALL), periodRepo.list(ALL), journalRepo.list(ALL), materialRepo.list(ALL), styleRepo.list(ALL),
      poRepo.list(ALL), receiptRepo.list(ALL), invoiceRepo.list(ALL), returnRepo.list(ALL), taxInvoiceRepo.list(ALL), saleRepo.list(ALL),
      orderRepo.list(ALL), creditNoteRepo.list(ALL), creditRepo.list(ALL), pointsRepo.list(ALL), customerReturnRepo.list(ALL), sessionRepo.list(ALL),
      ledgerRepo.list({ pageSize: Number.MAX_SAFE_INTEGER }), locationRepo.list(ALL), accountRepo.list(ALL), jobberBillRepo.list(ALL), productionOrderRepo.list(ALL), advanceRepo.list(ALL), creditEventRepo.list(ALL), conversionRepo.list(ALL), lockRepo.list(ALL), landedCostRepo.list(ALL), claimRepo.list(ALL), customerReceiptRepo.list(ALL),
    ]);
  return {
    books: books.items, rates: rates.items, periods: periods.items, journals: journals.items, materials: materials.items, styles: styles.items,
    pos: pos.items, receipts: receipts.items, invoices: invoices.items, jobberBills: jobberBills.items, productionOrders: productionOrders.items, advances: advances.items, creditEvents: creditEvents.items, notes: notes.items, taxInvoices: taxInvoices.items, sales: sales.items,
    orders: orders.items, creditNotes: creditNotes.items, creditEntries: creditEntries.items, pointEntries: pointEntries.items,
    returns: returns.items, sessions: sessions.items, movements: movements.items,
    locations: locations.items, chart: chartFrom(accounts.items), conversions: conversions.items, locks: locks.items, landedCosts: landedCosts.items, claims: claims.items, customerReceipts: customerReceipts.items,
  };
}

export const usePostingData = () => useQuery({ queryKey: [POSTING_KEY, "data"], queryFn: loadPostingData });

/** "Post new events": reads everything fresh, posts what has no journal, returns the count and what could not post. */
export function postNewEvents(ctx: Ctx): Promise<PostRun> {
  return loadPostingData().then((data) => postDrafts(pendingPostings(data), ctx));
}

export function usePostNewEvents() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (ctx: Ctx) => postNewEvents(ctx), onSuccess: () => qc.invalidateQueries() });
}

export { companyCode, localToday };
