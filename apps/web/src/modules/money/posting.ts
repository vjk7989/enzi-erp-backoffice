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
import { sourceKey, validateJournal, type Journal, type NewJournal } from "@enzi/domain/finance/journal";
import type { LandedCost } from "@enzi/domain/finance/landed-cost";
import { convertUnits, allocateUnits, rateOn, toMinor, type RateRow } from "@enzi/domain/finance/money";
import { postingRefusal } from "@enzi/domain/finance/periods";
import { lockRefusal, type ModuleLock } from "@enzi/domain/finance/locks";
import { postDebitNote, postJobberBill, postLandedCost, postReceipt, postSupplierInvoice, type JournalDraft } from "@enzi/domain/finance/post-buying";
import {
  postCreditIssueWithoutNote,
  postCreditNote,
  postPoints,
  postPosInvoice,
  postTillClose,
  postWebInvoice,
  postWebPayment,
  type Posting,
} from "@enzi/domain/finance/post-selling";
import { postCustomsTransfer } from "@enzi/domain/finance/intercompany";
import { postWipClearance, postWipWriteOff, wipClearanceDate } from "@enzi/domain/finance/post-wip";
import { conversionCostEvents, postConversion } from "@enzi/domain/finance/post-conversion";
import type { Conversion } from "@enzi/domain/stock/conversion";
import type { ProductionOrder } from "@enzi/domain/production/order";
import { postCapitalisation, postCogs, postShrinkage, dayOf, type StockPosting } from "@enzi/domain/finance/post-stock";
import type { CostEvent } from "@enzi/domain/finance/valuation";
import type { Style } from "@enzi/domain/product/style";
import { netRate, round2, type PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import type { Receipt } from "@enzi/domain/procurement/receipt";
import type { Ctx } from "@enzi/domain/procurement/requisition";
import type { ReturnNote } from "@enzi/domain/procurement/return-note";
import type { JobberBill } from "@enzi/domain/procurement/jobber-bill";
import { postAdvance, type Advance } from "@enzi/domain/finance/supplier-advance";
import { postCreditSettlement, postRefund, type CreditEvent } from "@enzi/domain/finance/vendor-credit";
import { matchInvoice, type SupplierInvoice } from "@enzi/domain/procurement/supplier-invoice";
import type { Order } from "@enzi/domain/sales/order";
import type { PointEntry } from "@enzi/domain/sales/loyalty";
import type { CreditEntry } from "@enzi/domain/sales/store-credit";
import type { Movement } from "@enzi/domain/stock/ledger";
import { lineSkuIds } from "@enzi/domain/stock/receipt-stock";

import { invoiceRepo } from "../buying/invoices/data";
import { jobberBillRepo } from "../buying/jobber-bills/data";
import { advanceRepo } from "./advances/data";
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
  /** There is no landed-cost store before S6.18. */
  landedCosts?: readonly LandedCost[];
  taxInvoices: readonly StoredInvoice[];
  sales: readonly SaleRow[];
  orders: readonly Order[];
  creditNotes: readonly StoredCreditNote[];
  creditEntries: readonly CreditEntry[];
  pointEntries: readonly PointEntry[];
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
  "credit-note": "credit-notes",
  "till-close": "till-sessions",
  "landed-cost": "landed-costs",
  "stock-adjustment": "adjustments",
  "stock-count": "counts",
};
export const sourceHref = (type: string, id: string): string | undefined =>
  type === "stock-conversion" ? conversionHref(id) : HREF_KIND[type] ? recordHref(HREF_KIND[type]!, id) : type === "jobber-bill" ? "/buying/jobber-bills" : type === "wip-clearance" || type === "wip-write-off" ? "/making/wip" : type === "supplier-advance" ? "/buying/purchase-orders" : type === "credit-settlement" || type === "vendor-refund" ? "/money/payables" : undefined;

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

/** Cost events from posted receipts (qty and book value per SKU, at the receipt-date rate) and customs transfers into co-in. */
function costEventsOf(data: PostingData): CostEvent[] {
  const out: CostEvent[] = [];
  let seq = 0;
  for (const rc of [...data.receipts].filter((r) => r.status === "posted").sort((a, b) => a.receivedOn.localeCompare(b.receivedOn))) {
    const po = data.pos.find((p) => p.id === rc.poId);
    const book = po && data.books.find((b) => b.companyId === po.companyId);
    const r = po && book ? rateOn(data.rates, po.currency, book.currency, rc.receivedOn) : undefined;
    if (!po || !book || r === undefined) continue;
    for (const l of rc.lines) {
      const pl = po.lines.find((x) => x.id === l.poLineId);
      if (!pl || l.qty <= 0) continue;
      const booked = convertUnits(toMinor(round2(l.qty * netRate(pl)), po.currency), r);
      const material = data.materials.find((m) => m.id === l.materialId);
      const base = { companyId: po.companyId, date: rc.receivedOn, kind: "receipt" as const };
      if (material?.kind === "garment") {
        const skus = lineSkuIds(l, material);
        const qtys = (l.sizes ?? []).map((s) => s.qty);
        if (skus.length === 0 || qtys.length === 0) continue;
        const parts = booked > 0 ? allocateUnits(qtys, booked) : qtys.map(() => 0);
        skus.forEach((skuId, i) => out.push({ ...base, skuId, seq: seq++, qty: qtys[i]!, valueMinor: parts[i]! }));
      } else if (material) {
        out.push({ ...base, skuId: material.id, seq: seq++, qty: l.qty, valueMinor: booked });
      }
    }
  }
  return out;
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
  const events = costEventsOf(data);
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
  for (const note of data.notes.filter((n) => (n.type !== "credit-note-request" || n.supplierCredit) && (n.status === "acknowledged" || n.status === "settled"))) {
    add("debit-note", note.id, `Debit note ${note.number}`, note.supplierCredit?.date ?? acknowledgedOn(note), poOf(note.poId)?.companyId ?? IN, () => {
      const po = poOf(note.poId);
      return po ? postDebitNote({ ...env, note, po, date: note.supplierCredit?.date ?? acknowledgedOn(note), garmentIds }) : noPo(note.poId);
    });
  }
  for (const lc of (data.landedCosts ?? []).filter((l) => l.status === "posted")) {
    const last = lc.history[lc.history.length - 1];
    const lcDate = last ? sameDay(last.at) : lc.createdAt.slice(0, 10);
    add("landed-cost", lc.id, `Landed cost ${lc.number}`, lcDate, lc.charges[0]?.payerCompanyId ?? IN, () => postLandedCost({ ...env, lc, date: lcDate }));
  }
  for (const invoice of data.taxInvoices) {
    if (invoice.refType === "pos-sale") {
      add("pos-invoice", invoice.id, `POS invoice ${invoice.number}`, invoice.date, IN, () => {
        const sale = data.sales.find((s) => s.number === invoice.refId);
        return sale ? tagged(data, fromPosting(postPosInvoice(invoice, sale)), sale.storeId) : { refusal: `POS invoice ${invoice.number}: sale ${invoice.refId} is not in the data.` };
      });
    } else {
      add("web-invoice", invoice.id, `Web invoice ${invoice.number}`, invoice.date, IN, () => fromPosting(postWebInvoice(invoice)));
    }
  }
  for (const order of data.orders) {
    const p = order.payment;
    if (p.amount + p.storeCredit + p.points <= 0) continue;
    add("web-payment", order.id, `Web payment ${order.number}`, dayOf(p.paidAt), IN, () => fromPosting(postWebPayment(order)));
  }
  const returnOfNote = (noteId: string) => data.returns.find((r) => r.creditNoteId === noteId);
  for (const note of data.creditNotes) {
    add("credit-note", note.id, `Credit note ${note.number}`, note.date, IN, () => {
      const ret = returnOfNote(note.id);
      const issued = ret ? data.creditEntries.filter((e) => e.kind === "issue" && e.ref === ret.id).reduce((s, e) => s + e.amount, 0) : 0;
      const restored = ret
        ? data.pointEntries.filter((e) => e.kind === "restore" && e.ref === ret.orderNumber && e.customerId === ret.customerId && e.at === note.date).reduce((s, e) => s + e.points, 0)
        : 0;
      return tagged(data, fromPosting(postCreditNote(note, issued, restored)), ret?.locationId);
    });
  }
  const noted = new Set(data.returns.filter((r) => r.creditNoteId).map((r) => r.id));
  for (const entry of data.creditEntries.filter((e) => e.kind === "issue" && !noted.has(e.ref))) {
    add("credit-issue", entry.ref, `Store credit issued ${entry.ref}`, dayOf(entry.at), IN, () => fromPosting(postCreditIssueWithoutNote(entry)));
  }
  for (const entry of data.pointEntries.filter((e) => e.kind === "earn" || e.kind === "reverse")) {
    add("points", `${entry.ref}:${entry.kind}`, `Points ${entry.kind} ${entry.ref}`, dayOf(entry.at), IN, () => fromPosting(postPoints(entry)));
  }
  for (const session of data.sessions.filter((s) => s.status !== "open")) {
    add("till-close", session.id, `Till close ${session.id}`, session.closedAt ? dayOf(session.closedAt) : dayOf(session.openedAt), IN, () => tagged(data, fromPosting(postTillClose(session)), session.storeId));
  }

  // Customs transfers first: what lands in co-in is a cost event for its later sales.
  const outs = data.movements.filter((m) => m.kind === "owner-change" && m.ownerId === "co-sg" && m.qty < 0 && m.refId);
  const ins = data.movements.filter((m) => m.kind === "owner-change" && m.ownerId === "co-in" && m.qty > 0 && m.refId);
  const used = new Set<string>();
  for (const out of outs) {
    const into = ins.find((i) => !used.has(i.id) && i.refId === out.refId && i.skuId === out.skuId && i.at === out.at && i.qty === -out.qty);
    if (!into) continue;
    used.add(into.id);
    const res = postCustomsTransfer([out, into], events, data.books, data.rates);
    const tid = `${out.refId}:${out.skuId}`;
    if (!posted("customs-transfer", tid)) sources.push({ type: "customs-transfer", id: tid, label: `Customs transfer ${out.refId} ${out.skuId}`, date: dayOf(out.at), companyId: "co-sg", out: res });
    const inDraft = "drafts" in res ? res.drafts.find((d) => d.companyId === "co-in") : undefined;
    const value = inDraft?.lines.reduce((n, l) => n + l.debit, 0);
    if (value !== undefined) events.push({ companyId: "co-in", kind: "transferIn", skuId: into.skuId, date: dayOf(into.at), seq: events.length, qty: into.qty, valueMinor: value });
  }

  // After the transfers, so an input that came through customs has its cost; the posting ignores its own and later outputs.
  events.push(...conversionCostEvents(data.conversions ?? [], events, data.styles));
  for (const c of data.conversions ?? []) {
    add("stock-conversion", c.id, `Conversion ${c.number}`, dayOf(c.at), IN, () => {
      const out = postConversion(c, events, data.styles);
      return typeof out === "string" ? { refusal: out } : { drafts: [out] };
    });
  }

  // Stock: one call per reference and owner, so one missing cost does not hide the others.
  const groups = new Map<string, Movement[]>();
  for (const m of data.movements) {
    if (m.refId === undefined || m.refType === undefined) continue;
    if (m.kind !== "sale" && m.kind !== "sale-return" && m.kind !== "consumption" && !(m.kind === "adjustment" && m.refType === "adjustment") && !(m.kind === "count-correction" && m.refType === "count")) continue;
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
    const type = kind === "sale" ? "cogs" : kind === "sale-return" ? "cogs-return" : kind === "adjustment" ? "stock-adjustment" : kind === "count-correction" ? "stock-count" : "capitalisation";
    if (keys.includes(sourceKey(type, refId, owner))) continue;
    const label = kind === "consumption" ? `Capitalisation ${refId}` : kind === "sale" ? `COGS ${refId}` : kind === "adjustment" ? `Stock adjustment ${refId}` : kind === "count-correction" ? `Stock count ${refId}` : `COGS return ${refId}`;
    const out = kind === "consumption" ? postCapitalisation(rows, events) : shrink ? postShrinkage(rows, events, data.styles, type as "stock-adjustment" | "stock-count") : postCogs(rows, events, data.styles);
    const at = new Set(rows.map((m) => m.locationId));
    const refType = kind === "sale" ? "pos-sale" : "customer-return";
    const place = kind !== "consumption" && at.size === 1 && (shrink || rows.every((m) => m.refType === refType)) ? rows[0]!.locationId : undefined;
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
          if (d) exceptions.push({ sourceType: d.source.type, sourceId: d.source.id, label: d.memo, reason: x.error, href: sourceHref(d.source.type, d.source.id) });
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
  const [books, rates, periods, journals, materials, styles, pos, receipts, invoices, notes, taxInvoices, sales, orders, creditNotes, creditEntries, pointEntries, returns, sessions, movements, locations, accounts, jobberBills, productionOrders, advances, creditEvents, conversions, locks] =
    await Promise.all([
      bookRepo.list(ALL), fxRepo.list(ALL), periodRepo.list(ALL), journalRepo.list(ALL), materialRepo.list(ALL), styleRepo.list(ALL),
      poRepo.list(ALL), receiptRepo.list(ALL), invoiceRepo.list(ALL), returnRepo.list(ALL), taxInvoiceRepo.list(ALL), saleRepo.list(ALL),
      orderRepo.list(ALL), creditNoteRepo.list(ALL), creditRepo.list(ALL), pointsRepo.list(ALL), customerReturnRepo.list(ALL), sessionRepo.list(ALL),
      ledgerRepo.list({ pageSize: Number.MAX_SAFE_INTEGER }), locationRepo.list(ALL), accountRepo.list(ALL), jobberBillRepo.list(ALL), productionOrderRepo.list(ALL), advanceRepo.list(ALL), creditEventRepo.list(ALL), conversionRepo.list(ALL), lockRepo.list(ALL),
    ]);
  return {
    books: books.items, rates: rates.items, periods: periods.items, journals: journals.items, materials: materials.items, styles: styles.items,
    pos: pos.items, receipts: receipts.items, invoices: invoices.items, jobberBills: jobberBills.items, productionOrders: productionOrders.items, advances: advances.items, creditEvents: creditEvents.items, notes: notes.items, taxInvoices: taxInvoices.items, sales: sales.items,
    orders: orders.items, creditNotes: creditNotes.items, creditEntries: creditEntries.items, pointEntries: pointEntries.items,
    returns: returns.items, sessions: sessions.items, movements: movements.items,
    locations: locations.items, chart: chartFrom(accounts.items), conversions: conversions.items, locks: locks.items,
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
