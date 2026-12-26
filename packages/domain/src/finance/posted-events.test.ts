import { describe, expect, it } from "vitest";
import type { Movement } from "../stock/ledger";
import type { Journal, NewJournal } from "./journal";
import { postCreditNote } from "./post-selling";
import { coversOne, forEvent, openEvents, openSales, splitRestores } from "./posted-events";

const journal = (key: string, over: Partial<Journal> = {}): Journal => ({
  number: "JE-1", companyId: "co-in", date: "2026-12-05", periodId: "p", source: { type: "cogs", id: "so-1", key }, memo: "", lines: [], by: "u", at: "2026-12-05T11:00:00.000Z", ...over,
});
const row = (id: string, at: string, over: Partial<Movement> = {}) =>
  ({ id, at, createdAt: at, kind: "sale", refType: "sales-order", refId: "so-1", ownerId: "co-in", qty: -1, ...over }) as Movement;
const shape = (s: ReturnType<typeof openSales>) => s.map((x) => [x.refId, x.ownerId, x.id, x.rows.map((r) => r.id)]);

const A = "2026-12-05T06:00:00.000Z";
const B = "2026-12-05T15:00:00.000Z";

describe("openSales", () => {
  it("gives one item per order, owner and shipping action, for sale rows of the till and the web only", () => {
    const rows = [row("a", A), row("b", A), row("c", A, { ownerId: "co-sg" }), row("d", B), row("e", A, { refType: "customs" }), row("f", A, { refId: undefined }), row("g", A, { kind: "sale-return" })];
    expect(shape(openSales(rows, []))).toEqual([
      ["so-1", "co-in", A, ["a", "b"]],
      ["so-1", "co-in", B, ["d"]],
      ["so-1", "co-sg", A, ["c"]],
    ]);
  });

  it("covers with an old journal only the rows recorded and dated up to it", () => {
    const rows = [row("a", A), row("b", B), row("late", A, { createdAt: "2026-12-06T06:00:00.000Z" })];
    expect(shape(openSales(rows, [journal("cogs:so-1:co-in")]))).toEqual([
      ["so-1", "co-in", B, ["b"]],
      ["so-1", "co-in", A, ["late"]],
    ]);
    expect(openSales(rows.slice(0, 2), [journal("cogs:so-1:co-in"), journal(`cogs:so-1:co-in:${B}`)])).toEqual([]);
  });
});

describe("openEvents", () => {
  const draft = (date: string, amount: number): NewJournal => ({
    companyId: "co-in", date, source: { type: "points", id: "W-1", key: "points:W-1:reverse" }, memo: "", by: "posting", at: date,
    lines: [{ account: "2410", debit: amount, credit: 0 }, { account: "6000", debit: 0, credit: amount }],
  });
  const events = [{ id: "a", draft: draft("2026-12-05", 3000) }, { id: "b", draft: draft("2026-12-05", 3000) }];
  const old = journal("points:W-1:reverse", { lines: draft("2026-12-05", 3000).lines });
  const open = (journals: Journal[]) => openEvents("points:W-1:reverse", events, journals, coversOne).map((e) => e.id);

  it("an old journal covers one of two equal events; new keys cover their own", () => {
    expect(open([])).toEqual(["a", "b"]);
    expect(open([old])).toEqual(["b"]);
    expect(open([old, journal("points:W-1:reverse:b")])).toEqual([]);
    expect(open([journal("points:W-1:reverse:a")])).toEqual(["b"]);
  });

  it("an old journal of another date or amount covers nothing", () => {
    expect(open([{ ...old, date: "2026-12-06" }])).toEqual(["a", "b"]);
    expect(open([{ ...old, lines: draft("2026-12-05", 2000).lines }])).toEqual(["a", "b"]);
  });

  it("forEvent keeps the source and adds the event to the key", () => {
    expect(forEvent(draft("2026-12-05", 1), "a").source).toEqual({ type: "points", id: "W-1", key: "points:W-1:reverse:a" });
  });
});

describe("splitRestores", () => {
  const time = (n: number) => `2026-12-05T06:0${n}:00.000Z`;
  const restore = (id: string, n: number, points = 10, ref = "W-1") => ({ id, createdAt: time(n), at: "2026-12-05", customerId: "c", kind: "restore" as const, points, ref });
  const credit = (ref: string, n: number) => ({ createdAt: time(n), at: "2026-12-05", customerId: "c", kind: "issue" as const, amount: 1, ref });
  const ret = (id: string, creditNoteId?: string, orderNumber = "W-1") => ({ id, orderNumber, customerId: "c", creditNoteId });
  const note = (id: string, n: number) => ({ id, date: "2026-12-05", createdAt: time(n) });
  const split = (i: Partial<Parameters<typeof splitRestores>[0]>) => {
    const s = splitRestores({ restores: [], credits: [], cancelledOrders: new Set(["W-1"]), returns: [], notes: [], ...i });
    return { byReturn: [...s.byReturn], cancels: s.cancels.map((e) => e.id), unfinished: s.unfinished.map((e) => e.id) };
  };

  it("gives each return the entry written between its credit and its note, and the rest to the cancels", () => {
    expect(
      split({
        restores: [restore("cancel", 1, 5), restore("one", 3, 10), restore("two", 6, 20)],
        credits: [credit("W-1", 0), credit("r1", 2), credit("r2", 5)],
        returns: [ret("r2", "n2"), ret("r1", "n1")],
        notes: [note("n1", 4), note("n2", 7)],
      }),
    ).toEqual({ byReturn: [["r1", 10], ["r2", 20]], cancels: ["cancel"], unfinished: [] });
  });

  it("a return that gave no points does not take an entry written before its credit", () => {
    expect(split({ restores: [restore("cancel", 1)], credits: [credit("r1", 2)], returns: [ret("r1", "n1")], notes: [note("n1", 4)] })).toEqual({ byReturn: [], cancels: ["cancel"], unfinished: [] });
  });

  it("keeps a half-saved return and a left-over entry of an order with nothing cancelled out of the cancels", () => {
    expect(split({ restores: [restore("half", 3)], credits: [credit("r1", 2)], returns: [ret("r1")] }).unfinished).toEqual(["half"]);
    expect(split({ restores: [restore("till", 3, 10, "S-1")] }).unfinished).toEqual(["till"]);
  });

  it("equal times count as fitting", () => {
    expect(split({ restores: [restore("a", 0)], credits: [credit("r1", 0)], returns: [ret("r1", "n1")], notes: [note("n1", 0)] }).byReturn).toEqual([["r1", 10]]);
  });
});

describe("the points on a credit note", () => {
  const credited = (taxable: number, credit: number, points: number, paidWithPoints?: boolean) => {
    const out = postCreditNote({ id: "n", number: "CN", date: "2026-12-05", totals: { taxable, cgst: 0, sgst: 0, igst: 0 } } as never, credit, points, paidWithPoints);
    return "refusal" in out ? "refused" : out.draft.lines.map((l) => `${l.account} ${l.debit - l.credit}`);
  };

  it("takes up to Rs 1.01 to 6000 on the side that balances, only when points were used", () => {
    expect(credited(101.01, 100, 0, true)).toEqual(["4050 10101", "2400 -10000", "6000 -101"]);
    expect(credited(100, 100, 1, true)).toEqual(["4050 10000", "6000 100", "2400 -10000", "2410 -100"]);
    expect(credited(101.02, 100, 0, true)).toBe("refused");
    expect(credited(100.01, 100, 0)).toBe("refused");
    expect(credited(100.01, 100, 0, false)).toBe("refused");
  });
});
