/** GST liability from tax invoices and credit notes, checked against the ledger (E22.4, ADR-217). "Prepared, not filed". */
import type { TrialRow } from "../finance/journal";
import { GST_ACCOUNTS } from "../finance/gst-accounts";
import { fromMinor, toMinor } from "../finance/money";
import type { CreditNote, TaxInvoice } from "./invoice";

const CCY = "INR";
const AMOUNTS = ["taxable", "cgst", "sgst", "igst", "total"] as const;

export type GstSums = { qty: number } & Record<(typeof AMOUNTS)[number], number>;
export type GstRow = { gstin: string; rate: number; hsn: string } & GstSums;

const zero = (): GstSums => ({ qty: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0, total: 0 });
const add = (into: GstSums, line: GstSums, sign: 1 | -1) => {
  into.qty += sign * line.qty;
  for (const k of AMOUNTS) into[k] += sign * toMinor(line[k], CCY);
};
const rupees = <T extends GstSums>(sums: T): T => ({ ...sums, ...Object.fromEntries(AMOUNTS.map((k) => [k, fromMinor(sums[k], CCY)])) });
const text = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Lines of documents dated from..to (inclusive) by supplier GSTIN x rate x HSN; credit notes count negative.
 * Summed in paise, returned in rupees.
 */
export function gstByRateHsn(
  invoices: readonly TaxInvoice[],
  notes: readonly CreditNote[],
  { from, to, gstin }: { from: string; to: string; gstin?: string },
): { rows: GstRow[]; totals: GstSums } {
  const groups = new Map<string, GstRow>();
  const totals = zero();
  const take = (docs: readonly TaxInvoice[], sign: 1 | -1) => {
    for (const d of docs) {
      if (d.date < from || d.date > to || (gstin && d.supplierGstin !== gstin)) continue;
      for (const l of d.lines) {
        const key = `${d.supplierGstin}|${l.rate}|${l.hsn}`;
        const row = groups.get(key) ?? { gstin: d.supplierGstin, rate: l.rate, hsn: l.hsn, ...zero() };
        add(row, l, sign);
        add(totals, l, sign);
        groups.set(key, row);
      }
    }
  };
  take(invoices, 1);
  take(notes, -1);
  const rows = [...groups.values()].sort((a, b) => text(a.gstin, b.gstin) || a.rate - b.rate || text(a.hsn, b.hsn));
  return { rows: rows.map(rupees), totals: rupees(totals) };
}

/**
 * Output tax of the documents against the ledger, in paise. `rows` and `tbRows` must cover the same range and the whole company
 * (the ledger has no GSTIN).
 */
export function gstCheck(rows: readonly GstRow[], tbRows: readonly TrialRow[]) {
  const movement = (keys: readonly string[]) => {
    const codes: string[] = GST_ACCOUNTS.filter((a) => keys.includes(a.key)).map((a) => a.code);
    return tbRows.reduce((sum, r) => (codes.includes(r.code) ? sum + r.closing - r.opening : sum), 0);
  };
  const documents = rows.reduce((sum, r) => sum + toMinor(r.cgst, CCY) + toMinor(r.sgst, CCY) + toMinor(r.igst, CCY), 0);
  const ledger = movement(["outputCgst", "outputSgst", "outputIgst"]);
  const input = movement(["input", "importIgst"]);
  return { documents, ledger, difference: documents - ledger, input, netPayable: ledger - input };
}
