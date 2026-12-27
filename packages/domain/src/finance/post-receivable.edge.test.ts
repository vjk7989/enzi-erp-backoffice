// E25.4 edges (e25-e26-b2b.md, section 4 and R11 to R15a): the worked example through the books, paise, refusals, dates, locks and cost.
import { describe, expect, it } from "vitest";

import type { CreditNote, TaxInvoice } from "../sales/invoice";
import type { Movement } from "../stock/ledger";
import type { Book } from "./books";
import { cashFlow } from "./cash-flow";
import { trialBalance, validateJournal, type Journal, type NewJournal } from "./journal";
import { lockRefusal, MODULE_BY_SOURCE } from "./locks";
import { postBusinessCreditNote, postBusinessInvoice, postCustomerReceipt, postReceiptCancel } from "./post-receivable";
import { postCogs, type StockMovement } from "./post-stock";
import { openSales } from "./posted-events";
import { profitAndLoss } from "./statements";
import type { CostEvent } from "./valuation";

type Totals = TaxInvoice["totals"];
const book: Book = { companyId: "co-in", currency: "INR", fiscalStartMonth: 4, status: "active", settings: [{ key: "transferMarkupPct", value: 10, status: "placeholder" }] };
const doc = (id: string, date: string, totals: Totals) => ({ id, number: `N-${id}`, date, totals }) as unknown as TaxInvoice & CreditNote;
const home = (taxable: number, half: number, total: number): Totals => ({ taxable, cgst: half, sgst: half, igst: 0, total });
type Receipt = Parameters<typeof postReceiptCancel>[0];
const receipt = (over: Partial<Receipt> = {}): Receipt => ({ id: "r1", number: "RCT-000001", kind: "receipt", on: "2026-12-20", amountMinor: 5_000_000, ledgerCode: "1100", ...over });

type Result = ReturnType<typeof postBusinessInvoice>;
const draft = (p: Result): NewJournal => {
  if (!("draft" in p)) throw new Error(p.refusal);
  expect(validateJournal(p.draft, book)).toBeUndefined();
  expect(p.draft.companyId).toBe("co-in");
  return p.draft;
};
const lines = (j: NewJournal) => j.lines.map((l) => [l.account, l.debit, l.credit]);
const key = (j: NewJournal) => (j.source === "manual" ? "manual" : j.source.key);
const stored = (drafts: NewJournal[]) => drafts.map((d, i): Journal => ({ ...d, number: `JE-${i}`, periodId: "p" }));
const rows = (drafts: NewJournal[], from = "2026-12-01", to = "2026-12-31") => trialBalance(stored(drafts), { companyId: "co-in", from, to });
const closing = (drafts: NewJournal[], code: string) => rows(drafts).find((r) => r.code === code)?.closing;

const COSTS: CostEvent[] = [{ companyId: "co-in", skuId: "tee", date: "2026-12-01", seq: 1, kind: "receipt", qty: 1000, valueMinor: 32_000_000 }];
const mv = (over: Partial<StockMovement>): StockMovement => ({ at: "2026-12-19", skuId: "tee", qty: -100, ownerId: "co-in", kind: "sale", refType: "business-delivery", refId: "BO-000001-1", ...over });
const cost = (movements: StockMovement[]) => {
  const p = postCogs(movements, COSTS);
  if (!("drafts" in p)) throw new Error(p.refusal);
  return p.drafts;
};

const invoice = draft(postBusinessInvoice(doc("i1", "2026-12-19", home(80_000, 2_000, 84_000))));
const paid = draft(postCustomerReceipt(receipt()));
const back = draft(postBusinessCreditNote(doc("c1", "2026-12-22", home(8_000, 200, 8_400))));

describe("the worked example in the books (AC 1, AC 3)", () => {
  it("leaves 25,600 open on 1200, and nothing after the write-off, which takes no GST back", () => {
    const open = [invoice, paid, back];
    expect(closing(open, "1200")).toBe(2_560_000);
    const all = [...open, draft(postCustomerReceipt(receipt({ id: "w1", kind: "write-off", amountMinor: 2_560_000 })))];
    expect(closing(all, "1200")).toBe(0);
    // CGST and SGST 2,000 less 200 each, before and after the write-off.
    for (const set of [open, all]) expect([closing(set, "2200"), closing(set, "2210")]).toEqual([180_000, 180_000]);
  });

  it("counts 4020 as revenue less returns, and bad debts as an expense", () => {
    const off = draft(postCustomerReceipt(receipt({ id: "w1", kind: "write-off", amountMinor: 2_560_000 })));
    const goods = cost([mv({}), mv({ at: "2026-12-22", qty: 10, kind: "sale-return", refType: "business-return", refId: "BO-000001-1-R1" })]);
    // 72,000 sold, 90 pieces at 320 = 28,800, so 43,200 margin; less 25,600 = 17,600.
    expect(profitAndLoss(rows([invoice, paid, back, off, ...goods]))).toMatchObject({ revenue: 7_200_000, cogs: 2_880_000, grossMargin: 4_320_000, expenses: 2_560_000, result: 1_760_000 });
  });

  it("cash flow shows 1200 under receivables: money still owed uses cash, a receipt in a later month brings it in", () => {
    expect(cashFlow(rows([invoice, paid]))).toMatchObject({ receivable: -3_400_000, net: 5_000_000, closingCash: 5_000_000, unclassified: 0, difference: 0 });
    const january = draft(postCustomerReceipt(receipt({ on: "2027-01-18" })));
    expect(cashFlow(rows([invoice, january], "2027-01-01", "2027-01-31"))).toMatchObject({ result: 0, receivable: 5_000_000, net: 5_000_000, openingCash: 0, closingCash: 5_000_000, difference: 0 });
  });
});

describe("amounts", () => {
  it("goods back from another state reverse IGST only", () => {
    const note = draft(postBusinessCreditNote(doc("c2", "2026-12-22", { taxable: 8_000, cgst: 0, sgst: 0, igst: 400, total: 8_400 })));
    expect(lines(note)).toEqual([["4050", 800_000, 0], ["2220", 40_000, 0], ["1200", 0, 840_000]]);
  });

  it("an odd paisa of tax and a crore with paise are exact", () => {
    // 10.10 at 5% is 50.5 paise, so 51: 25 and 26.
    expect(lines(draft(postBusinessInvoice(doc("i2", "2026-12-19", { taxable: 10.1, cgst: 0.25, sgst: 0.26, igst: 0, total: 10.61 }))))).toEqual([
      ["1200", 1_061, 0], ["4020", 0, 1_010], ["2200", 0, 25], ["2210", 0, 26],
    ]);
    expect(lines(draft(postBusinessInvoice(doc("i3", "2026-12-19", { taxable: 10_000_000.1, cgst: 0, sgst: 0, igst: 500_000.01, total: 10_500_000.11 }))))).toEqual([
      ["1200", 1_050_000_011, 0], ["4020", 0, 1_000_000_010], ["2220", 0, 50_000_001],
    ]);
  });

  it("an invoice or credit note whose total is one paisa off is refused, not posted", () => {
    expect(postBusinessInvoice(doc("i4", "2026-12-19", home(80_000, 2_000, 84_000.01)))).toEqual({ refusal: "Business invoice N-i4 does not balance: debits 8400001, credits 8400000." });
    expect(postBusinessCreditNote(doc("c4", "2026-12-19", home(8_000, 200, 8_399.99)))).toEqual({ refusal: "Credit note N-c4 does not balance: debits 840000, credits 839999." });
  });

  it("one paisa posts; zero and a negative amount do not", () => {
    expect(lines(draft(postCustomerReceipt(receipt({ amountMinor: 1 }))))).toEqual([["1100", 1, 0], ["1200", 0, 1]]);
    for (const kind of ["receipt", "write-off"] as const)
      for (const amountMinor of [0, -1]) {
        expect(postCustomerReceipt(receipt({ kind, amountMinor })), `${kind} ${amountMinor}`).toHaveProperty("refusal");
        expect(postReceiptCancel(receipt({ kind, amountMinor, cancelled: { on: "2026-12-22" } })), `${kind} ${amountMinor} cancelled`).toHaveProperty("refusal");
      }
  });
});

describe("cancelling (R13, R15a)", () => {
  it("a bounced cheque leaves the bank account it went into, on its own day in the new financial year", () => {
    const r = receipt({ on: "2027-03-31", ledgerCode: "1150", cancelled: { on: "2027-04-01" } });
    const [taken, bounced] = [postCustomerReceipt(r), postReceiptCancel(r)].map((p) => ("draft" in p ? p.draft : undefined));
    expect([taken!.date, lines(taken!)]).toEqual(["2027-03-31", [["1150", 5_000_000, 0], ["1200", 0, 5_000_000]]]);
    expect([bounced!.date, lines(bounced!)]).toEqual(["2027-04-01", [["1200", 5_000_000, 0], ["1150", 0, 5_000_000]]]);
    expect([key(taken!), key(bounced!)]).toEqual(["customer-receipt:r1", "customer-receipt-cancel:r1"]);
  });

  it("a cancelled write-off posts Dr 1200 / Cr 6600 whatever bank account is on it, and the invoice is open again", () => {
    const w = receipt({ id: "w1", kind: "write-off", amountMinor: 2_560_000, cancelled: { on: "2026-12-24" } });
    const off = draft(postCustomerReceipt(w));
    const undone = draft(postReceiptCancel(w));
    expect([key(off), key(undone), undone.date]).toEqual(["customer-write-off:w1", "customer-receipt-cancel:w1", "2026-12-24"]);
    expect(lines(undone)).toEqual([["1200", 2_560_000, 0], ["6600", 0, 2_560_000]]);
    expect([closing([invoice, paid, back, off, undone], "1200"), closing([off, undone], "6600")]).toEqual([2_560_000, 0]);
  });
});

describe("locks and cost", () => {
  it("every journal has a named module; a selling lock stops invoices and notes, a money lock stops receipts, to the day", () => {
    const at = (on: string) => [
      draft(postBusinessInvoice(doc("i1", on, home(80_000, 2_000, 84_000)))),
      draft(postBusinessCreditNote(doc("c1", on, home(8_000, 200, 8_400)))),
      draft(postCustomerReceipt(receipt({ on }))),
      draft(postCustomerReceipt(receipt({ on, kind: "write-off" }))),
      draft(postReceiptCancel(receipt({ cancelled: { on } }))),
    ];
    for (const j of at("2026-11-30")) expect(Object.hasOwn(MODULE_BY_SOURCE, j.source === "manual" ? "" : j.source.type), key(j)).toBe(true);
    const stopped = (module: "selling" | "money", on: string) =>
      at(on).map((j) => lockRefusal([{ companyId: "co-in", module, through: "2026-11-30", history: [] }], j, "ENZI India") !== undefined);
    expect(stopped("selling", "2026-11-30")).toEqual([true, true, false, false, false]);
    expect(stopped("money", "2026-11-30")).toEqual([false, false, true, true, true]);
    for (const module of ["selling", "money"] as const) expect(stopped(module, "2026-12-01")).not.toContain(true);
  });

  it("two deliveries of one order each post their cost; a mixed-up kind and reference posts nothing", () => {
    const two = cost([mv({}), mv({ refId: "BO-000001-2", qty: -50 })]);
    expect(two.map((d) => [key(d), lines(d)])).toEqual([
      ["cogs:BO-000001-1:co-in", [["5000", 3_200_000, 0], ["1300", 0, 3_200_000]]],
      ["cogs:BO-000001-2:co-in", [["5000", 1_600_000, 0], ["1300", 0, 1_600_000]]],
    ]);
    expect(cost([mv({ refType: "business-return" }), mv({ kind: "sale-return", qty: 10 })])).toEqual([]);
  });

  it("a delivery is offered for cost until it is in the books, and the next delivery of the order still is", () => {
    const row = (n: number): Movement => ({ ...mv({ refId: `BO-000001-${n}`, at: `2026-12-19T0${n}:00:00.000Z` }), id: `m${n}`, createdAt: `2026-12-19T0${n}:00:00.000Z` }) as Movement;
    const refs = (js: Journal[]) => openSales([row(1), row(2)], js).map((s) => s.refId);
    expect(refs([])).toEqual(["BO-000001-1", "BO-000001-2"]);
    const [first] = stored(cost([mv({})]));
    expect(refs([{ ...first!, at: "2026-12-19T01:30:00.000Z" }])).toEqual(["BO-000001-2"]);
  });
});
