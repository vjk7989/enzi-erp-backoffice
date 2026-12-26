import type { Journal } from "@enzi/domain/finance/journal";
import type { LandedCost } from "@enzi/domain/finance/landed-cost";
import type { PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import type { Receipt } from "@enzi/domain/procurement/receipt";
import type { Movement } from "@enzi/domain/stock/ledger";

import { loadPostingData, pendingPostings, type PostingData } from "./posting";

// E38.15: later events of one order also reach the books. Average cost Rs 800 a piece, one point = Rs 1.
const SKU = "sku-pace-tee-ember-s";
const row = (id: string, at: string, pieces: number, over: Partial<Movement> = {}) =>
  ({ id, at, createdAt: at, skuId: SKU, locationId: "loc-bhiwandi", state: "ready", ownerId: "co-in", qty: -pieces, kind: "sale", refType: "sales-order", refId: "so-1", ...over }) as Movement;
const credit = (id: string, at: string, amount: number) => ({ id, at, createdAt: `${at}T06:00:00.000Z`, customerId: "cus-001", kind: "issue" as const, amount, ref: "WEB-1" });
const point = (id: string, at: string, points: number, kind: "earn" | "reverse" = "reverse") => ({ id, at, createdAt: `${at}T06:00:00.000Z`, customerId: "cus-001", kind, points, ref: "WEB-1" });

async function world(over: Partial<PostingData> = {}): Promise<PostingData> {
  const d = await loadPostingData();
  const po = { id: "po-s", number: "PO-S", companyId: "co-in", currency: "INR", lines: [{ id: "l1", materialId: "mat-gar-pace-tee", qty: 100, uom: "pcs", rate: 800, taxPct: 0, tolerancePct: 0 }] } as unknown as PurchaseOrder;
  const rc = { id: "rcp-s", number: "GRN-S", status: "posted", poId: "po-s", receivedOn: "2026-11-30", lines: [{ poLineId: "l1", materialId: "mat-gar-pace-tee", uom: "pcs", qty: 100, qc: "passed", sizes: [{ size: "S", qty: 100 }] }] } as unknown as Receipt;
  const stock = row("mv-in", "2026-11-30T06:00:00.000Z", -100, { kind: "receipt", refType: undefined, refId: undefined });
  return {
    ...d, journals: [], pos: [po], receipts: [rc], landedCosts: [], invoices: [], notes: [], taxInvoices: [], sales: [], orders: [], creditNotes: [], creditEntries: [], pointEntries: [],
    returns: [], sessions: [], conversions: [], advances: [], creditEvents: [], jobberBills: [], productionOrders: [], ...over, movements: [stock, ...(over.movements ?? [])],
  };
}

const TYPES = ["cogs", "credit-issue", "points"];
const mine = (d: PostingData) => pendingPostings(d).drafts.filter((x) => TYPES.includes(x.source.type));
/** [date, amount in paise, debit account, credit account] of each journal, by date and amount. */
const made = (d: PostingData) =>
  mine(d)
    .map((x) => [x.date, x.lines[0]!.debit, x.lines[0]!.account, x.lines[1]!.account] as [string, number, string, string])
    .sort((a, b) => a[0].localeCompare(b[0]) || b[1] - a[1]);
const cost = (date: string, amount: number) => [date, amount, "5000", "1300"];
const stored = (d: PostingData, at = "2026-12-20T10:00:00.000Z") => mine(d).map((x, i) => ({ ...x, number: `JE-${i}`, periodId: "p", by: "u", at }) as unknown as Journal);
/** A journal as the code before E38.15 wrote it: the key without the event. */
const old = (d: PostingData, at: string): Journal => {
  const [j] = stored(d, at);
  const source = j!.source as Exclude<Journal["source"], "manual">;
  const key = source.type === "cogs" ? `cogs:so-1:co-in` : source.type === "points" ? source.key.split(":").slice(0, 3).join(":") : `credit-issue:WEB-1`;
  return { ...j!, source: { ...source, key } };
};
const post = (d: PostingData, at?: string): PostingData => ({ ...d, journals: [...d.journals, ...stored(d, at)] });

const DEC5 = "2026-12-05T06:00:00.000Z";
const DEC8 = "2026-12-08T06:00:00.000Z";

describe("worked examples", () => {
  it("both unposted: 2 pieces on 30 Dec and 1 on 2 Jan give two journals", async () => {
    const d = await world({ movements: [row("a", "2026-12-30T06:00:00.000Z", 2), row("b", "2027-01-02T06:00:00.000Z", 1)] });
    expect(made(d)).toEqual([cost("2026-12-30", 160_000), cost("2027-01-02", 80_000)]);
    expect(made(post(d))).toEqual([]);
  });

  it("first posted under the old key: the third piece gives one new journal", async () => {
    const first = await world({ movements: [row("a", DEC5, 2)] });
    const journal = old(first, "2026-12-05T11:00:00.000Z");
    expect(journal.lines[0]!.debit).toBe(160_000);
    const d = await world({ movements: [row("a", DEC5, 2), row("b", DEC8, 1)], journals: [journal] });
    expect(made(d)).toEqual([cost("2026-12-08", 80_000)]);
    expect(made(post(d))).toEqual([]);
  });

  it("same day: a shipment recorded after the old journal was made is still offered", async () => {
    const journal = old(await world({ movements: [row("a", DEC5, 2)] }), "2026-12-05T11:00:00.000Z");
    const d = await world({ movements: [row("a", DEC5, 2), row("b", "2026-12-05T15:00:00.000Z", 1)], journals: [journal] });
    expect(made(d)).toEqual([cost("2026-12-05", 80_000)]);
    expect(made(post(d))).toEqual([]);
  });

  it("an old combined journal covers both shipments, and a third later that day is offered", async () => {
    const together = await world({ movements: [row("x", DEC8, 3)] });
    const journal = old(together, "2026-12-09T06:00:00.000Z");
    expect([journal.date, journal.lines[0]!.debit]).toEqual(["2026-12-08", 240_000]);
    const rows = [row("a", DEC5, 2), row("b", DEC8, 1)];
    expect(made(await world({ movements: rows, journals: [journal] }))).toEqual([]);
    const later = await world({ movements: [...rows, row("c", "2026-12-09T09:00:00.000Z", 1)], journals: [journal] });
    expect(made(later)).toEqual([cost("2026-12-09", 80_000)]);
    const sameDay = await world({ movements: [...rows, row("c", "2026-12-08T09:00:00.000Z", 1)], journals: [{ ...journal, at: "2026-12-08T08:00:00.000Z" }] });
    expect(made(sameDay)).toEqual([cost("2026-12-08", 80_000)]);
  });

  it("two cancels of one order give two journals, each with its own id", async () => {
    const d = await world({ creditEntries: [credit("cr-1", "2026-12-05", 1000), credit("cr-2", "2026-12-06", 500)] });
    expect(made(d)).toEqual([["2026-12-05", 100_000, "2300", "2400"], ["2026-12-06", 50_000, "2300", "2400"]]);
    expect(mine(d).map((x) => [x.source.id, x.source.key])).toEqual([["WEB-1", "credit-issue:WEB-1:cr-1"], ["WEB-1", "credit-issue:WEB-1:cr-2"]]);
    expect(made(post(d))).toEqual([]);
  });

  it("the second posted under the old key: the first is refused while its month is closed, then posted", async () => {
    const entries = [credit("cr-1", "2026-11-30", 1000), credit("cr-2", "2026-12-05", 500)];
    const journal = old(await world({ creditEntries: [entries[1]!] }), "2026-12-05T11:00:00.000Z");
    // an earlier journal, so the books had already started in November
    const books = { ...journal, number: "JE-M", date: "2026-11-01", source: "manual" as const };
    const d = await world({ creditEntries: entries, journals: [books, journal] });
    const closed = { ...d, periods: d.periods.map((p) => (p.start === "2026-11-01" ? { ...p, status: "closed" as const } : p)) };
    const p = pendingPostings(closed);
    expect(made(closed)).toEqual([]);
    expect(p.exceptions.filter((e) => e.sourceType === "credit-issue").map((e) => [e.sourceId, e.date])).toEqual([["WEB-1:cr-1", "2026-11-30"]]);
    expect(made(d)).toEqual([["2026-11-30", 100_000, "2300", "2400"]]);
    expect(made(post(d))).toEqual([]);
  });

  it("two returns on one day with one old journal of 30 points give one new journal", async () => {
    const entries = [point("pt-1", "2026-12-05", 30), point("pt-2", "2026-12-05", 30)];
    const journal = old(await world({ pointEntries: [entries[0]!] }), "2026-12-05T11:00:00.000Z");
    const d = await world({ pointEntries: entries, journals: [journal] });
    expect(made(d)).toEqual([["2026-12-05", 3000, "2410", "6000"]]);
    expect(made(post(d))).toEqual([]);
  });
});

describe("each type, with only new journals and with an old one", () => {
  const cases: [string, (n: number) => Partial<PostingData>][] = [
    ["cost of sales", (n) => ({ movements: [row("a", DEC5, 1), row("b", "2026-12-05T15:00:00.000Z", 1)].slice(0, n) })],
    ["store credit", (n) => ({ creditEntries: [credit("cr-1", "2026-12-05", 800), credit("cr-2", "2026-12-05", 800)].slice(0, n) })],
    ["points taken back", (n) => ({ pointEntries: [point("pt-1", "2026-12-05", 30), point("pt-2", "2026-12-05", 30)].slice(0, n) })],
    ["points earned", (n) => ({ pointEntries: [point("pt-1", "2026-12-05", 30, "earn"), point("pt-2", "2026-12-05", 30, "earn")].slice(0, n) })],
  ];

  it.each(cases)("%s: both unposted, then one after the other on the same day", async (_name, events) => {
    const both = await world(events(2));
    expect(made(both)).toHaveLength(2);
    expect(new Set(mine(both).map((x) => x.source.key)).size).toBe(2);
    expect(made(post(both))).toEqual([]);

    const first = post(await world(events(1)), "2026-12-05T11:00:00.000Z");
    const second = { ...(await world(events(2))), journals: first.journals };
    expect(made(second)).toHaveLength(1);
    expect(made(post(second))).toEqual([]);

    const legacy = { ...(await world(events(2))), journals: [old(await world(events(1)), "2026-12-05T11:00:00.000Z")] };
    expect(made(legacy)).toHaveLength(1);
    expect(made(post(legacy))).toEqual([]);
  });
});

describe("cost of sales", () => {
  it("one journal per shipping action and owner", async () => {
    // one manifest: two shipments of one order share their time
    const d = await world({ movements: [row("a", DEC5, 1), row("b", DEC5, 2), row("c", DEC5, 1, { binId: "bin-2" })] });
    expect(made(d)).toEqual([cost("2026-12-05", 320_000)]);
    const two = await world({ movements: [row("a", DEC5, 1), row("b", DEC5, 1, { ownerId: "co-sg" })] });
    expect(pendingPostings(two).drafts.filter((x) => x.source.type === "cogs").length + pendingPostings(two).exceptions.filter((e) => e.sourceType === "cogs").length).toBe(2);
  });

  it("a first shipment that is refused never hides or repeats the second", async () => {
    const d = await world({ movements: [row("a", "2026-12-05T06:00:00.000Z", 2), row("b", "2027-01-02T06:00:00.000Z", 1)] });
    const locked = { ...d, periods: d.periods.map((p) => (p.start === "2026-12-01" && p.companyId === "co-in" ? { ...p, status: "closed" as const } : p)) };
    // Nov stays open, so Dec is refused rather than opening history
    expect(made(locked)).toEqual([cost("2027-01-02", 80_000)]);
    const posted = post(locked);
    expect(made(posted)).toEqual([]);
    expect(pendingPostings(posted).exceptions.filter((e) => e.sourceType === "cogs").map((e) => e.sourceId)).toEqual([`so-1:${DEC5}`]);
    expect(made({ ...d, journals: posted.journals })).toEqual([cost("2026-12-05", 160_000)]);
  });

  it("the total posted is every sale row at its own day's average", async () => {
    const d = await world({ movements: [row("a", DEC5, 2), row("b", DEC8, 1), row("c", DEC8, 4, { refId: "so-2" })] });
    expect(made(d).reduce((s, x) => s + (x[1] as number), 0)).toBe(7 * 80_000);
  });
});

describe("late landed cost", () => {
  const DAY = "2026-12-05";
  const lc = {
    id: "lc-s", number: "LC-S", receiptId: "rcp-s", status: "posted", lineWeights: { l1: 5 }, charges: [{ kind: "freight", amount: 100_000, currency: "INR", payerCompanyId: "co-in" }],
    history: [{ at: `${DAY}T05:30:00.000Z`, by: "x", text: "x posted the landed cost." }],
  } as unknown as LandedCost;
  const landed = (d: PostingData) => pendingPostings(d).drafts.find((x) => x.source.type === "landed-cost")!.lines.map((l) => [l.account, l.debit]);
  const rows = [row("a", `${DAY}T06:00:00.000Z`, 30), row("b", `${DAY}T09:00:00.000Z`, 10)];

  it.each([false, true])("a sale of the posting day is judged shipment by shipment (old key: %s)", async (legacy) => {
    const first = await world({ movements: [rows[0]!] });
    const journal = legacy ? old(first, `${DAY}T07:00:00.000Z`) : stored(first, `${DAY}T07:00:00.000Z`)[0]!;
    const d = await world({ movements: rows, landedCosts: [lc], journals: [journal] });
    expect(landed(d)).toEqual([["1300", 70_000], ["5000", 30_000], ["2150", 0]]);
    expect(landed(await world({ movements: rows, landedCosts: [lc] }))).toEqual([["1300", 100_000], ["2150", 0]]);
  });
});
