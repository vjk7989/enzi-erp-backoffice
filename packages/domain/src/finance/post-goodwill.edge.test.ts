// E35.3 edges (R11, ADR-255): the goodwill journal and the spec's worked example. Amounts by hand, in paise.
import { expect, it } from "vitest";

import type { TaxInvoice } from "../sales/invoice";
import type { Sale } from "../sales/pos-sale";
import type { CreditEntry } from "../sales/store-credit";
import type { Book } from "./books";
import { validateJournal } from "./journal";
import { postCreditIssueWithoutNote, postPosInvoice, type Posting } from "./post-selling";

const book: Book = { companyId: "co-in", currency: "INR", fiscalStartMonth: 4, status: "active", settings: [] };
const lines = (p: Posting | undefined) => {
  if (!p || !("draft" in p)) throw new Error(`expected a draft, got ${JSON.stringify(p)}`);
  expect(validateJournal(p.draft, book)).toBeUndefined();
  return p.draft.lines.map((l) => [l.account, l.debit, l.credit]);
};
const goodwill: CreditEntry = { at: "2026-12-26", customerId: "c", kind: "issue", amount: 500, ref: "GW-000001", goodwill: { reason: "Late", by: "Asha" } };

it("goodwill 500 is Dr 6010 / Cr 2400 with no GST line, on its day, under its own number; to the paisa", () => {
  const p = postCreditIssueWithoutNote(goodwill);
  expect(lines(p)).toEqual([["6010", 50_000, 0], ["2400", 0, 50_000]]);
  expect(p).toMatchObject({ draft: { companyId: "co-in", date: "2026-12-26", source: { type: "credit-issue", id: "GW-000001", key: "credit-issue:GW-000001" } } });
  expect(lines(postCreditIssueWithoutNote({ ...goodwill, amount: 0.29 }))).toEqual([["6010", 29, 0], ["2400", 0, 29]]);
});

it("the same entry without the goodwill mark still leaves customer advances; a goodwill row that is no issue is refused", () => {
  const { goodwill: _mark, ...ordinary } = goodwill;
  expect(lines(postCreditIssueWithoutNote(ordinary))).toEqual([["2300", 50_000, 0], ["2400", 0, 50_000]]);
  for (const kind of ["spend", "reverse"] as const) expect(postCreditIssueWithoutNote({ ...goodwill, kind })).toEqual({ refusal: "Store credit GW-000001: only an issue is posted here." });
});

it("the shirt for 1,050 with 500 credit and 550 cash carries the full GST of 25 + 25", () => {
  const totals = { taxable: 1000, cgst: 25, sgst: 25, igst: 0, total: 1050 };
  const invoice: TaxInvoice = {
    id: "inv-1", number: "IN/2627/0001", date: "2026-12-28", supplierGstin: "27AAAAA0000A1Z5", supplierAddress: "x", recipient: { name: "A", address: "x" }, placeOfSupply: { name: "Maharashtra", stateCode: "27" },
    lines: [{ description: "Shirt", hsn: "6109", qty: 1, rate: 5, ...totals }], totals,
  };
  const sale: Sale = { id: "s1", number: "S1", storeId: "st", sessionId: "ses", at: "2026-12-28T10:00:00Z", lines: [], tenders: [{ method: "store-credit", amount: 500 }, { method: "cash", amount: 550 }], changeGiven: 0 };
  const byAccount = lines(postPosInvoice(invoice, sale)).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  expect(byAccount).toEqual([["1120", 55_000, 0], ["2200", 0, 2_500], ["2210", 0, 2_500], ["2400", 50_000, 0], ["4000", 0, 100_000]]);
});
