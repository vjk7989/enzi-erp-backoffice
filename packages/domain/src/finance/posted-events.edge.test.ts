// E38.15 edges (spec "The rule", AC 2-5, ADR-248): nothing in the books is offered again, and no event is left out.
import { describe, expect, it } from "vitest";
import type { Movement } from "../stock/ledger";
import type { Journal, NewJournal } from "./journal";
import { coversOne, forEvent, openEvents, openSales } from "./posted-events";

const DAY = "2026-12-05";
const T06 = `${DAY}T06:00:00.000Z`;
const T09 = `${DAY}T09:00:00.000Z`;
const T11 = `${DAY}T11:00:00.000Z`;
const T15 = `${DAY}T15:00:00.000Z`;

const journal = (key: string, over: Partial<Journal> = {}): Journal => ({
  number: "JE-1", companyId: "co-in", date: DAY, periodId: "p", source: { type: "cogs", id: "so-1", key }, memo: "", lines: [], by: "u", at: T11, ...over,
});
const row = (id: string, at: string, over: Partial<Movement> = {}) =>
  ({ id, at, createdAt: at, kind: "sale", refType: "sales-order", refId: "so-1", ownerId: "co-in", qty: -1, ...over }) as Movement;
const open = (rows: Movement[], journals: Journal[] = []) => openSales(rows, journals).flatMap((s) => s.rows.map((r) => r.id)).sort();
const OLD = "cogs:so-1:co-in";

describe("openSales: what an old journal covers", () => {
  it("a row recorded at the very moment of the journal is in it; one millisecond later is not", () => {
    const rows = [row("same", T06, { createdAt: T11 }), row("after", T09, { createdAt: `${DAY}T11:00:00.001Z` })];
    expect(open(rows, [journal(OLD)])).toEqual(["after"]);
  });

  it("recorded in time but dated after the journal is offered, and dated in time but recorded later is offered", () => {
    const rows = [row("a", T06), row("dated-later", "2026-12-06T06:00:00.000Z", { createdAt: T06 }), row("back-dated", "2026-12-04T06:00:00.000Z", { createdAt: T15 })];
    expect(open(rows, [journal(OLD)])).toEqual(["back-dated", "dated-later"]);
  });

  it("a row recorded after its own date but before the journal is covered", () => {
    expect(open([row("a", "2026-12-01T06:00:00.000Z", { createdAt: T09 })], [journal(OLD)])).toEqual([]);
  });

  it("seeded rows, all recorded long before, are judged by their date alone", () => {
    const seeded = { createdAt: "2026-01-01T00:00:00.000Z" };
    const rows = [row("a", "2026-11-25T09:00:00.000Z", seeded), row("b", T15, seeded), row("c", "2026-12-08T09:00:00.000Z", seeded)];
    expect(open(rows, [journal(OLD)])).toEqual(["c"]);
  });

  it("one owner's old journal says nothing about the other owner", () => {
    const rows = [row("in", T06), row("sg", T06, { ownerId: "co-sg" })];
    expect(open(rows, [journal(OLD)])).toEqual(["sg"]);
    expect(open(rows, [journal(OLD), journal("cogs:so-1:co-sg", { companyId: "co-sg" })])).toEqual([]);
  });

  it("orders whose ids begin alike or contain a colon do not answer for each other", () => {
    const rows = [row("one", T06), row("ten", T06, { refId: "so-10" }), row("colon", T06, { refId: "so-1:co-in" }), row("part", T06, { refId: "so" })];
    expect(open(rows, [journal(OLD)])).toEqual(["colon", "part", "ten"]);
    expect(open(rows, [journal("cogs:so-10:co-in"), journal(`cogs:so-1:co-in:co-in:${T06}`)])).toEqual(["one", "part"]);
    expect(open(rows, [journal("cogs:so-1:co-in:co-in")])).toEqual(["one", "part", "ten"]);
  });

  it("a new journal of one shipment leaves the others open, before and after it", () => {
    const rows = [row("a", T06), row("b", T09), row("c", T15)];
    expect(open(rows, [journal(`${OLD}:${T09}`, { at: "2026-12-20T00:00:00.000Z" })])).toEqual(["a", "c"]);
  });

  it("a manual journal, a reversal included, covers nothing and opens nothing", () => {
    const reversal = journal("x", { number: "JE-2", source: "manual", reversalOf: "JE-1" });
    const rows = [row("a", T06), row("b", T15)];
    expect(open(rows, [reversal])).toEqual(["a", "b"]);
    expect(open(rows, [journal(OLD), reversal])).toEqual(["b"]);
    expect(open(rows, [journal(OLD), reversal, journal(`${OLD}:${T15}`)])).toEqual([]);
  });

  it("no rows and no journals give nothing", () => {
    expect(openSales([], [])).toEqual([]);
    expect(openSales([], [journal(OLD)])).toEqual([]);
  });
});

describe("openEvents with coversOne: store credit and points", () => {
  const BASE = "points:W-1:reverse";
  const draft = (date: string, amount: number): NewJournal => ({
    companyId: "co-in", date, source: { type: "points", id: "W-1", key: BASE }, memo: "", by: "posting", at: date,
    lines: [{ account: "2410", debit: amount, credit: 0 }, { account: "6000", debit: 0, credit: amount }],
  });
  const event = (id: string, amount: number, date = DAY) => ({ id, draft: draft(date, amount) });
  const booked = (amount: number, date = DAY) => journal(BASE, { date, lines: draft(date, amount).lines });
  const left = (events: ReturnType<typeof event>[], journals: Journal[]) => openEvents(BASE, events, journals, coversOne).map((e) => e.id);

  it("three equal events: the old journal takes one, new ones take their own, none twice", () => {
    const events = [event("a", 3000), event("b", 3000), event("c", 3000)];
    expect(left(events, [booked(3000)])).toHaveLength(2);
    // "a" has its own journal, so the old one stands for one of the other two
    expect(left(events, [booked(3000), journal(`${BASE}:a`)])).toHaveLength(1);
    expect(left(events, [booked(3000), journal(`${BASE}:b`), journal(`${BASE}:c`)])).toEqual([]);
  });

  it("the old journal finds the later event by date and by amount, never the refused first", () => {
    const events = [event("a", 3000, "2026-11-30"), event("b", 3000), event("c", 2000)];
    expect(left(events, [booked(3000)])).toEqual(["a", "c"]);
    expect(left(events, [booked(2000)])).toEqual(["a", "b"]);
  });

  it("an event id that begins like another, or is empty of journals, is judged alone", () => {
    expect(left([event("pt-1", 100), event("pt-10", 200)], [journal(`${BASE}:pt-10`)])).toEqual(["pt-1"]);
    expect(left([], [booked(3000)])).toEqual([]);
  });

  it("forEvent leaves a manual draft and the draft it was given as they were", () => {
    const manual: NewJournal = { ...draft(DAY, 1), source: "manual" };
    expect(forEvent(manual, "a")).toEqual(manual);
    const d = draft(DAY, 1);
    forEvent(d, "a");
    expect(d.source).toEqual({ type: "points", id: "W-1", key: BASE });
  });
});
