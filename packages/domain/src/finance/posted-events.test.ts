import { describe, expect, it } from "vitest";
import type { Movement } from "../stock/ledger";
import type { Journal, NewJournal } from "./journal";
import { coversOne, forEvent, openEvents, openSales } from "./posted-events";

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
