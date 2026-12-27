import type { CreditNote, TaxInvoice } from "../sales/invoice";
import { STORE_OWNER_ID } from "../sales/pos-sale";
import { toMinor } from "./money";
import type { Posting } from "./post-selling";
import { buildDraft, type Side } from "./post-stock";

/** The India book: business sales are all from there. */
const BOOK = STORE_OWNER_ID;
const m = (rupees: number): number => toMinor(rupees, "INR");
const gstSides = (t: { cgst: number; sgst: number; igst: number }): Side[] => [
  ["2200", m(t.cgst)],
  ["2210", m(t.sgst)],
  ["2220", m(t.igst)],
];

function post(date: string, type: string, id: string, memo: string, dr: readonly Side[], cr: readonly Side[]): Posting {
  const d = buildDraft(BOOK, date, { type, id }, memo, dr, cr);
  return typeof d === "string" ? { refusal: d } : { draft: d };
}

/** The journals of section 4, amounts in paise, through buildDraft. Each returns a draft or a sentence. */

/** Business tax invoice: the customer owes the total (1200), against sales and GST. */
export function postBusinessInvoice(invoice: TaxInvoice): Posting {
  const t = invoice.totals;
  return post(invoice.date, "business-invoice", invoice.id, `Business invoice ${invoice.number}`, [["1200", m(t.total)]], [["4020", m(t.taxable)], ...gstSides(t)]);
}

/** Credit note on a business invoice: sales returns and GST reversed, the customer owes less. */
export function postBusinessCreditNote(note: CreditNote): Posting {
  const t = note.totals;
  return post(note.date, "credit-note", note.id, `Credit note ${note.number}`, [["4050", m(t.taxable)], ...gstSides(t)], [["1200", m(t.total)]]);
}

type Receipt = { id: string; number: string; kind: "receipt" | "write-off"; on: string; amountMinor: number; ledgerCode: string };

/** A receipt goes into its bank account, a write-off into bad debts; both lower 1200. */
const receiptDebit = (r: Pick<Receipt, "kind" | "ledgerCode">): string => (r.kind === "write-off" ? "6600" : r.ledgerCode);

/** kind receipt: bank against 1200; write-off: 6600 against 1200. */
export function postCustomerReceipt(r: Receipt): Posting {
  const writeOff = r.kind === "write-off";
  const memo = `${writeOff ? "Write-off" : "Receipt"} ${r.number}`;
  return post(r.on, writeOff ? "customer-write-off" : "customer-receipt", r.id, memo, [[receiptDebit(r), r.amountMinor]], [["1200", r.amountMinor]]);
}

/** The opposite sides, dated the day it was cancelled. */
export function postReceiptCancel(r: Receipt & { cancelled?: { on: string } }): Posting {
  const memo = `${r.kind === "write-off" ? "Write-off" : "Receipt"} ${r.number} cancelled`;
  if (!r.cancelled) return { refusal: `${memo}: it is not cancelled.` };
  return post(r.cancelled.on, "customer-receipt-cancel", r.id, memo, [["1200", r.amountMinor]], [[receiptDebit(r), r.amountMinor]]);
}
