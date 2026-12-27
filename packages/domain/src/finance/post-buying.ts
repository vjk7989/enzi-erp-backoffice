/** Posting rules for buying events (ADR-055, ADR-058 add. 1): pure functions that turn a receipt, invoice, debit note, payment or landed cost into balanced journal drafts. */
import { netRate, round2, type PurchaseOrder } from "../procurement/purchase-order";
import { billTotals, type JobberBill } from "../procurement/jobber-bill";
import type { Receipt } from "../procurement/receipt";
import type { ReturnNote } from "../procurement/return-note";
import type { Tds } from "./tds";
import { returnLineSubtotal, returnLineTax } from "../procurement/return-note";
import type { InvoiceMatch, SupplierInvoice } from "../procurement/supplier-invoice";
import type { Book } from "./books";
import { sourceKey, type JournalLine, type NewJournal } from "./journal";
import type { LandedCost } from "./landed-cost";
import { allocateUnits, convertUnits, rateOn, toMinor, type RateRow } from "./money";

const SG = "co-sg";

/** A journal ready to number and post: the runner adds `by` and `at`. */
export type JournalDraft = Omit<NewJournal, "by" | "at" | "source"> & { source: { type: string; id: string; key: string } };
export type PostResult = { drafts: JournalDraft[] } | { refusal: string };

type Env = { rates: readonly RateRow[]; books: readonly Book[] };
type Fail = { refusal: string };
const fail = (refusal: string): Fail => ({ refusal });
const isFail = (x: unknown): x is Fail => typeof x === "object" && x !== null && "refusal" in x;

function bookOf(env: Env, companyId: string): Book | Fail {
  return env.books.find((b) => b.companyId === companyId) ?? fail(`There is no book for ${companyId}.`);
}

/** Rate `from` to `to` on `date`, or the plain sentence that asks for it. */
function rate(env: Env, from: string, to: string, date: string): number | Fail {
  return rateOn(env.rates, from, to, date) ?? fail(`Add the ${from}→${to} rate for ${date}`);
}

const dr = (account: string, debit: number, extra: Partial<JournalLine> = {}): JournalLine => ({ account, debit, credit: 0, ...extra });
const cr = (account: string, credit: number, extra: Partial<JournalLine> = {}): JournalLine => ({ account, debit: 0, credit, ...extra });
/** A signed difference as a debit to `lossAccount` when positive, else a credit to `gainAccount`. */
const signed = (n: number, lossAccount: string, gainAccount: string): JournalLine[] =>
  n > 0 ? [dr(lossAccount, n)] : n < 0 ? [cr(gainAccount, -n)] : [];

function draft(companyId: string, date: string, type: string, id: string, step: string | undefined, memo: string, lines: JournalLine[], placeholder?: boolean): JournalDraft {
  return {
    companyId,
    date,
    source: { type, id, key: sourceKey(type, id, step) },
    memo,
    lines,
    ...(placeholder ? { placeholder: true } : {}),
  };
}

const inventoryAccount = (companyId: string, materialId: string | undefined, garmentIds: ReadonlySet<string>): string =>
  materialId !== undefined && garmentIds.has(materialId) ? (companyId === SG ? "1320" : "1300") : "1310";

/** Value of received quantity on a PO line: foreign minor units of the PO currency and book minor units at the receipt-date rate. */
function receivedValue(po: PurchaseOrder, qty: number, poLineId: string): number {
  const l = po.lines.find((x) => x.id === poLineId);
  return l ? toMinor(round2(qty * netRate(l)), po.currency) : 0;
}

/* ---------- receipt ---------- */

export function postReceipt(a: Env & { receipt: Receipt; po: PurchaseOrder; garmentIds: ReadonlySet<string> }): PostResult {
  const { receipt, po } = a;
  if (receipt.status !== "posted") return fail("The receipt is not posted yet.");
  if (receipt.lines.every((l) => l.qty <= 0)) return { drafts: [] }; // all damaged: nothing went into stock, so no rate is needed
  const book = bookOf(a, po.companyId);
  if (isFail(book)) return book;
  const r = rate(a, po.currency, book.currency, receipt.receivedOn);
  if (isFail(r)) return r;
  const lines: JournalLine[] = [];
  for (const l of receipt.lines) {
    const foreign = receivedValue(po, l.qty, l.poLineId);
    const booked = convertUnits(foreign, r);
    if (booked <= 0) continue;
    const fx = { currency: po.currency, amount: foreign };
    lines.push(dr(inventoryAccount(po.companyId, l.materialId, a.garmentIds), booked, { memo: l.poLineId }), cr("2100", booked, { fx, memo: l.poLineId }));
  }
  if (lines.length === 0) return { drafts: [] };
  return { drafts: [draft(po.companyId, receipt.receivedOn, "receipt", receipt.id, undefined, `${receipt.number} received`, lines)] };
}

/** TDS kept back from what the supplier is owed, in the document's currency and at the book rate; zero without TDS. */
function withheld(tds: Tds | undefined, currency: string, r: number): { foreign: number; book: number } {
  const foreign = toMinor(tds?.amount ?? 0, currency);
  return { foreign, book: convertUnits(foreign, r) };
}
const tdsPayable = (book: number): JournalLine[] => (book > 0 ? [cr("2170", book)] : []);

/* ---------- supplier invoice ---------- */

/** What GRNI holds for a PO line: foreign and book value of everything received so far, at each receipt-date rate. */
function grniBooked(a: Env & { po: PurchaseOrder; receipts: readonly Receipt[]; bookCcy: string }, poLineId: string): { qty: number; foreign: number; book: number } | Fail {
  let qty = 0;
  let foreign = 0;
  let book = 0;
  for (const rc of a.receipts) {
    if (rc.status !== "posted" || rc.poId !== a.po.id) continue;
    for (const l of rc.lines.filter((x) => x.poLineId === poLineId && x.qty > 0)) {
      const f = receivedValue(a.po, l.qty, poLineId);
      const r = rate(a, a.po.currency, a.bookCcy, rc.receivedOn);
      if (isFail(r)) return r;
      qty += l.qty;
      foreign += f;
      book += convertUnits(f, r);
    }
  }
  return { qty, foreign, book };
}

/** `part` of `whole` by quantity, rounded half up; the whole when `part` reaches it. */
const share = (value: number, part: number, whole: number): number => (whole <= 0 ? 0 : part >= whole ? value : Math.round((value * part) / whole));

export function postSupplierInvoice(a: Env & { invoice: SupplierInvoice; po: PurchaseOrder; match: InvoiceMatch; receipts: readonly Receipt[] }): PostResult {
  const { invoice, po, match } = a;
  if (invoice.status !== "approved") return fail("The invoice is not approved yet.");
  if (match.lines.length !== invoice.lines.length) return fail("The match does not belong to this invoice.");
  const book = bookOf(a, po.companyId);
  if (isFail(book)) return book;
  const rInv = rate(a, po.currency, book.currency, invoice.invoiceDate);
  if (isFail(rInv)) return rInv;

  if (po.kind === "service") {
    // A service order has no receipt: the billed value goes straight to each line's expense account (no GRNI, no price variance).
    const gross: number[] = [];
    const accounts: { account: string; poLineId: string }[] = [];
    let tax = 0;
    for (const il of invoice.lines) {
      const pl = po.lines.find((x) => x.id === il.poLineId);
      if (!pl?.accountCode) return fail(`${po.number} line ${po.lines.findIndex((x) => x.id === il.poLineId) + 1} has no expense account.`);
      const g = round2(il.qty * il.rate);
      gross.push(toMinor(g, po.currency));
      tax += toMinor(round2((g * pl.taxPct) / 100), po.currency);
      accounts.push({ account: pl.accountCode, poLineId: il.poLineId });
    }
    const apForeign = gross.reduce((x, y) => x + y, 0) + tax;
    if (apForeign <= 0) return { drafts: [] };
    const ap = convertUnits(apForeign, rInv);
    const taxBook = convertUnits(tax, rInv);
    const spend = allocateUnits(gross, ap - taxBook);
    const kept = withheld(invoice.tds, po.currency, rInv);
    const due = ap - kept.book;
    const fx = { currency: po.currency, amount: apForeign - kept.foreign };
    const payable = po.companyId === SG ? "2000" : "2500";
    const lines: JournalLine[] = [
      ...accounts.flatMap((x, i) => (spend[i]! > 0 ? [dr(x.account, spend[i]!, { fx: { currency: po.currency, amount: gross[i]! }, memo: x.poLineId })] : [])),
      ...(taxBook > 0 ? [dr("1400", taxBook)] : []),
      ...(due > 0 ? [cr(payable, due, { fx })] : []),
      ...tdsPayable(kept.book),
    ];
    const memo = `${invoice.number} approved`;
    if (po.companyId === SG) return { drafts: [draft(SG, invoice.invoiceDate, "supplier-invoice", invoice.id, undefined, memo, lines)] };
    if (due === 0) return { drafts: [draft(po.companyId, invoice.invoiceDate, "supplier-invoice", invoice.id, "in", memo, lines)] };
    const sg = bookOf(a, SG);
    if (isFail(sg)) return sg;
    const rIc = rate(a, book.currency, sg.currency, invoice.invoiceDate);
    if (isFail(rIc)) return rIc;
    const owed = convertUnits(due, rIc);
    if (owed === 0) return { drafts: [draft(po.companyId, invoice.invoiceDate, "supplier-invoice", invoice.id, "in", memo, lines)] };
    const icFx = { currency: book.currency, amount: due };
    return {
      drafts: [
        draft(po.companyId, invoice.invoiceDate, "supplier-invoice", invoice.id, "in", memo, lines),
        draft(SG, invoice.invoiceDate, "supplier-invoice", invoice.id, "sg", `${memo} (paid by Singapore for ${po.companyId})`, [dr("1250", owed, { fx: icFx }), cr("2000", owed, { fx: icFx })]),
      ],
    };
  }

  let billed = 0;
  let tax = 0;
  let grniForeign = 0;
  let grniBook = 0;
  const grniLines: { poLineId: string; foreign: number; book: number }[] = [];
  for (const [i, il] of invoice.lines.entries()) {
    const gross = round2(il.qty * il.rate);
    billed += toMinor(gross, po.currency);
    const pl = po.lines.find((x) => x.id === il.poLineId);
    tax += toMinor(round2((gross * (pl?.taxPct ?? 0)) / 100), po.currency);
    const matched = Math.min(il.qty, match.lines[i]!.payableQty);
    if (matched <= 0) continue;
    const held = grniBooked({ ...a, bookCcy: book.currency }, il.poLineId);
    if (isFail(held)) return held;
    const f = share(held.foreign, matched, held.qty);
    const b = share(held.book, matched, held.qty);
    grniForeign += f;
    grniBook += b;
    grniLines.push({ poLineId: il.poLineId, foreign: f, book: b });
  }
  const apForeign = billed + tax;
  if (apForeign <= 0) return { drafts: [] };
  const ap = convertUnits(apForeign, rInv);
  const taxBook = convertUnits(tax, rInv);
  const grniAtInvoice = convertUnits(grniForeign, rInv);
  const drift = grniAtInvoice - grniBook;
  const price = ap - taxBook - grniAtInvoice;

  const kept = withheld(invoice.tds, po.currency, rInv);
  const due = ap - kept.book;
  const fx = { currency: po.currency, amount: apForeign - kept.foreign };
  const payable = po.companyId === SG ? "2000" : "2500";
  const lines: JournalLine[] = [
    ...grniLines.filter((g) => g.book > 0).map((g) => dr("2100", g.book, { fx: { currency: po.currency, amount: g.foreign }, memo: g.poLineId })),
    ...(taxBook > 0 ? [dr("1400", taxBook)] : []),
    ...signed(price, "5100", "5100"),
    ...signed(drift, "6900", "4900"),
    ...(due > 0 ? [cr(payable, due, { fx })] : []),
    ...tdsPayable(kept.book),
  ];
  const memo = `${invoice.number} approved`;
  if (po.companyId === SG) return { drafts: [draft(SG, invoice.invoiceDate, "supplier-invoice", invoice.id, undefined, memo, lines)] };

  // Singapore pays every supplier: IN owes SG, SG owes the supplier. With TDS taking it all, nothing is owed.
  if (due === 0) return { drafts: [draft(po.companyId, invoice.invoiceDate, "supplier-invoice", invoice.id, "in", memo, lines)] };
  const sg = bookOf(a, SG);
  if (isFail(sg)) return sg;
  const rIc = rate(a, book.currency, sg.currency, invoice.invoiceDate);
  if (isFail(rIc)) return rIc;
  const owed = convertUnits(due, rIc);
  if (owed === 0) return { drafts: [draft(po.companyId, invoice.invoiceDate, "supplier-invoice", invoice.id, "in", memo, lines)] };
  const icFx = { currency: book.currency, amount: due };
  return {
    drafts: [
      draft(po.companyId, invoice.invoiceDate, "supplier-invoice", invoice.id, "in", memo, lines),
      draft(SG, invoice.invoiceDate, "supplier-invoice", invoice.id, "sg", `${memo} (paid by Singapore for ${po.companyId})`, [dr("1250", owed, { fx: icFx }), cr("2000", owed, { fx: icFx })]),
    ],
  };
}

/* ---------- jobber bill ---------- */

/** An approved jobber bill: Dr Work in progress and GST input, Cr payable; Singapore pays for India as with a supplier invoice. */
export function postJobberBill(a: Env & { bill: JobberBill }): PostResult {
  const { bill } = a;
  if (bill.status !== "approved") return fail("The bill is not approved yet.");
  const book = bookOf(a, bill.companyId);
  if (isFail(book)) return book;
  const rBill = rate(a, "INR", book.currency, bill.billDate);
  if (isFail(rBill)) return rBill;
  const t = billTotals(bill);
  const gstMinor = toMinor(t.gst, "INR");
  const totalMinor = toMinor(t.net, "INR") + gstMinor;
  if (totalMinor <= 0) return { drafts: [] };
  const net = convertUnits(toMinor(t.net, "INR"), rBill);
  const gst = convertUnits(gstMinor, rBill);
  const total = net + gst;
  const kept = withheld(bill.tds, "INR", rBill);
  const due = total - kept.book;
  const fx = { currency: "INR", amount: totalMinor - kept.foreign };
  const payable = bill.companyId === SG ? "2000" : "2500";
  const lines: JournalLine[] = [dr("1330", net), ...(gst > 0 ? [dr("1400", gst)] : []), ...(due > 0 ? [cr(payable, due, { fx })] : []), ...tdsPayable(kept.book)];
  const memo = `${bill.number} approved`;
  if (bill.companyId === SG) return { drafts: [draft(SG, bill.billDate, "jobber-bill", bill.id, undefined, memo, lines)] };

  if (due === 0) return { drafts: [draft(bill.companyId, bill.billDate, "jobber-bill", bill.id, "in", memo, lines)] };
  const sg = bookOf(a, SG);
  if (isFail(sg)) return sg;
  const rIc = rate(a, book.currency, sg.currency, bill.billDate);
  if (isFail(rIc)) return rIc;
  const owed = convertUnits(due, rIc);
  if (owed === 0) return { drafts: [draft(bill.companyId, bill.billDate, "jobber-bill", bill.id, "in", memo, lines)] };
  const icFx = { currency: book.currency, amount: due };
  return {
    drafts: [
      draft(bill.companyId, bill.billDate, "jobber-bill", bill.id, "in", memo, lines),
      draft(SG, bill.billDate, "jobber-bill", bill.id, "sg", `${memo} (paid by Singapore for ${bill.companyId})`, [dr("1250", owed, { fx: icFx }), cr("2000", owed, { fx: icFx })]),
    ],
  };
}

/* ---------- debit note ---------- */

/**
 * `costMinor` (inventory account to cost, book currency) is given for a goods return that was sent: stock leaves at that cost,
 * not at the note's price, and the difference to the credit before tax goes to 5100.
 */
export function postDebitNote(a: Env & { note: ReturnNote; po: PurchaseOrder; date: string; garmentIds: ReadonlySet<string>; costMinor?: Record<string, number> }): PostResult {
  const { note, po, date } = a;
  if (note.type === "credit-note-request" && !note.supplierCredit) return fail("A credit note request does not post; the supplier's credit note does.");
  if (note.status === "raised") return fail("The note is not acknowledged yet.");
  const book = bookOf(a, po.companyId);
  if (isFail(book)) return book;
  const r = rate(a, note.currency, book.currency, date);
  if (isFail(r)) return r;

  const buckets = new Map<string, number>();
  const add = (account: string, n: number) => n > 0 && buckets.set(account, (buckets.get(account) ?? 0) + n);
  for (const l of note.lines) {
    const credit =
      note.type === "goods-return"
        ? inventoryAccount(po.companyId, l.materialId, a.garmentIds)
        : l.poLineId === undefined && l.description.startsWith("Late delivery penalty")
          ? "4200"
          : "5100";
    add(credit, toMinor(returnLineSubtotal(l), note.currency));
    add("1400", toMinor(returnLineTax(l), note.currency));
  }
  const total = [...buckets.values()].reduce((s, n) => s + n, 0);
  if (total <= 0 && !Object.values(a.costMinor ?? {}).some((n) => n > 0)) return { drafts: [] };
  const totalBook = convertUnits(total, r);
  const accounts = [...buckets.keys()];
  const parts = total > 0 ? allocateUnits([...buckets.values()], totalBook) : [];
  let credits = accounts.map((acc, i) => cr(acc, parts[i]!));
  if (a.costMinor) {
    const tax = credits.find((l) => l.account === "1400");
    const stock = Object.entries(a.costMinor).filter(([, n]) => n > 0);
    const diff = totalBook - (tax?.credit ?? 0) - stock.reduce((s, [, n]) => s + n, 0);
    credits = [...(tax ? [tax] : []), ...stock.map(([acc, n]) => cr(acc, n)), ...signed(-diff, "5100", "5100")];
  }
  const fx = { currency: note.currency, amount: total };
  const memo = `${note.number} ${a.costMinor ? "sent" : "acknowledged"}`;
  const payable = (account: string) => (totalBook > 0 ? [dr(account, totalBook, { fx })] : []);
  if (po.companyId === SG) {
    return { drafts: [draft(SG, date, "debit-note", note.id, undefined, memo, [...payable("2000"), ...credits])] };
  }
  const sg = bookOf(a, SG);
  if (isFail(sg)) return sg;
  const rIc = rate(a, book.currency, sg.currency, date);
  if (isFail(rIc)) return rIc;
  const owed = convertUnits(totalBook, rIc);
  const icFx = { currency: book.currency, amount: totalBook };
  const own = draft(po.companyId, date, "debit-note", note.id, "in", memo, [...payable("2500"), ...credits]);
  // nothing to pay back (a free line): only the stock leaves
  if (owed <= 0) return { drafts: [own] };
  return {
    drafts: [own, draft(SG, date, "debit-note", note.id, "sg", `${memo} (Singapore, for ${po.companyId})`, [dr("2000", owed, { fx: icFx }), cr("1250", owed, { fx: icFx })])],
  };
}

/* ---------- payment ---------- */

/**
 * One supplier's part of a paid run, in the Singapore book. `amount` is what is paid in `currency` (major units, net of
 * applied notes); `bookedMinor` is what those payables stand at in the book (needed when the currency is not the book's).
 */
export function postPayment(a: Env & { runId: string; supplierId: string; payDate: string; currency: string; amount: number; bookedMinor?: number }): PostResult {
  const book = bookOf(a, SG);
  if (isFail(book)) return book;
  const paid = toMinor(a.amount, a.currency);
  if (paid <= 0) return { drafts: [] };
  const memo = `Payment ${a.runId} to ${a.supplierId}`;
  const key = (lines: JournalLine[]) => ({ drafts: [draft(SG, a.payDate, "payment", a.runId, a.supplierId, memo, lines)] });
  if (a.currency === book.currency) return key([dr("2000", paid), cr("1100", paid)]);
  if (a.bookedMinor === undefined) return fail("Give what the payables stood at in the book.");
  const r = rate(a, a.currency, book.currency, a.payDate);
  if (isFail(r)) return r;
  const bank = convertUnits(paid, r);
  const fx = { currency: a.currency, amount: paid };
  return key([dr("2000", a.bookedMinor, { fx }), ...signed(bank - a.bookedMinor, "6900", "4900"), cr("1100", bank, { fx })]);
}

/* ---------- landed cost ---------- */

const isPlaceholder = (book: Book): boolean => book.settings.find((s) => s.key === "importIgstRecoverable")?.status !== "confirmed";

/** Confirmed as not recoverable: import IGST is then part of cost. */
const notRecoverable = (book: Book): boolean => {
  const s = book.settings.find((x) => x.key === "importIgstRecoverable");
  return s?.status === "confirmed" && s.value === false;
};

export type LandedSplit = { inventory: number; customs: number; sold: number };

/** Shares of one SKU's landed cost: what stays in stock and what is already gone. Whole minor units; the three add up to `amount`. */
export function splitLanded(amount: number, q: number, held: number, customsOut: number): LandedSplit {
  // quantities are whole thousandths
  if (q <= 0) return { inventory: amount, customs: 0, sold: 0 };
  const keep = Math.min(Math.max(held, 0), q);
  const gone = q - keep;
  const cust = Math.min(customsOut, gone);
  const [inventory, customs, sold] = allocateUnits([keep, cust, gone - cust], amount);
  return { inventory: inventory!, customs: customs!, sold: sold! };
}

/**
 * One draft per paying book. Charges are minor units of their own currency. `split` says how much of a cost charge (already in the
 * book's currency) stays in inventory, and how much is for pieces gone through customs (5010) or otherwise (5000).
 */
export function postLandedCost(a: Env & { lc: LandedCost; date: string; split?: (payerCompanyId: string, chargeIndex: number, amountInBook: number) => LandedSplit }): PostResult {
  const { lc, date } = a;
  if (lc.status !== "posted") return fail("The landed cost is not posted yet.");
  const payers = [...new Set(lc.charges.map((c) => c.payerCompanyId))];
  const drafts: JournalDraft[] = [];
  for (const payer of payers) {
    const book = bookOf(a, payer);
    if (isFail(book)) return book;
    const lines: JournalLine[] = [];
    let placeholder = false;
    for (const c of lc.charges.filter((x) => x.payerCompanyId === payer)) {
      const r = rate(a, c.currency, book.currency, date);
      if (isFail(r)) return r;
      const amount = convertUnits(c.amount, r);
      if (amount <= 0) continue;
      const igst = c.kind === "import-igst";
      if (igst && isPlaceholder(book)) placeholder = true;
      const recoverable = igst && !notRecoverable(book);
      const parts = (recoverable ? undefined : a.split?.(payer, lc.charges.indexOf(c), amount)) ?? { inventory: amount, customs: 0, sold: 0 };
      const debits = ([[recoverable ? "1410" : payer === SG ? "1320" : "1300", parts.inventory], ["5010", parts.customs], ["5000", parts.sold]] as const).filter(([, n]) => n > 0);
      const credit = igst || c.kind === "duty" ? "2160" : "2150";
      const fx = c.currency === book.currency ? undefined : { currency: c.currency, amount: c.amount };
      lines.push(...debits.map(([account, n]) => dr(account, n, { memo: c.kind })), cr(credit, amount, { memo: c.kind, ...(fx ? { fx } : {}) }));
    }
    if (lines.length > 0) drafts.push(draft(payer, date, "landed-cost", lc.id, payer, `${lc.number} posted`, lines, placeholder));
  }
  return { drafts };
}
