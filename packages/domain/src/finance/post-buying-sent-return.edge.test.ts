// E31.3 edges (AC1, rule R2, spec "E31.3"): the journal of a goods return that was sent. Figures by hand, in minor units.
import type { PurchaseOrder } from "../procurement/purchase-order";
import type { ReturnNote } from "../procurement/return-note";
import type { Book } from "./books";
import { validateJournal } from "./journal";
import type { RateRow } from "./money";
import { postDebitNote, type JournalDraft } from "./post-buying";

const book = (companyId: string, currency: string): Book => ({ companyId, currency, fiscalStartMonth: 4, status: "active", settings: [] });
const books = [book("co-sg", "SGD"), book("co-in", "INR")];
const rates: RateRow[] = [
  { from: "USD", to: "SGD", date: "2026-11-01", rate: 1.3 },
  { from: "USD", to: "SGD", date: "2026-11-20", rate: 1.4 },
  { from: "INR", to: "SGD", date: "2026-11-01", rate: 0.016 },
];
type Lines = ReturnNote["lines"];
const line = (qty: number, rate: number, taxPct: number, materialId = "g1"): Lines[number] => ({ poLineId: "l1", materialId, description: "back", qty, uom: "pcs", rate, taxPct });

function post(companyId: string, currency: string, lines: Lines, costMinor: Record<string, number>): JournalDraft[] {
  const note = { id: "n1", number: "GRT-000003", type: "goods-return", status: "sent", currency, fxRate: 1, poId: "po1", lines } as unknown as ReturnNote;
  const po = { id: "po1", number: "PO-1", companyId, currency, lines: [] } as unknown as PurchaseOrder;
  const r = postDebitNote({ rates, books, note, po, date: "2026-11-20", garmentIds: new Set(["g1"]), costMinor });
  if ("refusal" in r) throw new Error(r.refusal);
  // validateJournal refuses a journal that does not balance
  for (const d of r.drafts) expect(validateJournal(d, books.find((b) => b.companyId === d.companyId)!)).toBeUndefined();
  return r.drafts;
}
const rows = (d: JournalDraft | undefined) => d?.lines.map((l) => [l.account, l.debit, l.credit]);

// 10 at Rs 105 = 105000, tax 5 % = 5250, credit 110250. Singapore leg: 110250 x 0.016 = 1764.
it.each([
  ["one paisa above cost: credit on 5100", 104_999, [["5100", 0, 1]]],
  ["equal to cost: no 5100 line", 105_000, []],
  ["one paisa below cost: debit on 5100", 105_001, [["5100", 1, 0]]],
])("India order, credit %s", (_, cost, diff) => {
  const [own, sg, ...rest] = post("co-in", "INR", [line(10, 105, 5)], { "1300": cost });
  expect(rows(own)).toEqual([["2500", 110_250, 0], ["1400", 0, 5250], ["1300", 0, cost], ...diff]);
  expect(rows(sg)).toEqual([["2000", 1764, 0], ["1250", 0, 1764]]);
  expect(rest).toEqual([]);
});

it("Singapore order in dollars with garments and fabric: one journal, two inventory accounts, the rounding cent on tax", () => {
  // Garment 3 x 11.11 = 33.33, tax 7 % = 2.33. Fabric 2.5 x 8 = 20.00, tax 9 % = 1.80. Total USD 57.46.
  // Book 5746 x 1.4 = 8044.4 = 8044. Tax share 413/5746 of 8044 = 578.17; the two spare cents go to 4665.97 and 2799.86, so tax is 578.
  // Before tax 8044 - 578 = 7466; cost 4000 + 3500 = 7500; 34 more left than was credited.
  const ds = post("co-sg", "USD", [line(3, 11.11, 7), line(2.5, 8, 9, "m1")], { "1320": 4000, "1310": 3500 });
  expect(ds).toHaveLength(1);
  expect(ds[0]).toMatchObject({ companyId: "co-sg", memo: "GRT-000003 sent", source: { key: "debit-note:n1" } });
  expect(new Map(ds[0]!.lines.map((l) => [l.account, l.debit - l.credit]))).toEqual(new Map([["2000", 8044], ["1400", -578], ["1320", -4000], ["1310", -3500], ["5100", 34]]));
  expect(ds[0]!.lines.find((l) => l.account === "2000")!.fx).toEqual({ currency: "USD", amount: 5746 });
});

it("a price of zero still takes the stock out against 5100, with no payable and no Singapore leg", () => {
  // Nothing is credited, so the whole cost of 50000 is the difference.
  const india = post("co-in", "INR", [line(5, 0, 5)], { "1300": 50_000 });
  expect(india.map((d) => [d.source.key, rows(d)])).toEqual([["debit-note:n1:in", [["1300", 0, 50_000], ["5100", 50_000, 0]]]]);
  const singapore = post("co-sg", "USD", [line(5, 0, 5)], { "1320": 700 });
  expect(singapore.map((d) => [d.source.key, rows(d)])).toEqual([["debit-note:n1", [["1320", 0, 700], ["5100", 700, 0]]]]);
});
