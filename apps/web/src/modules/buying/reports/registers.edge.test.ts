import { describe, expect, it } from "vitest";

import { PO_STATUSES } from "@enzi/domain/procurement/purchase-order";
import { RETURN_STATUSES, RETURN_TYPES } from "@enzi/domain/procurement/return-note";

import { poTracking, returnsRegister } from "./aggregate";

const f = { from: "2026-01-01", to: "2026-12-31", companyId: "" };
const TODAY = "2026-12-10";
const line = (id: string, qty: number, receivedQty: number, dueDate = "2026-12-20", materialId = "m1") => ({ id, materialId, qty, receivedQty, dueDate });
const po = (id: string, status: string, lines: object[], over: object = {}) =>
  ({ id, number: id.toUpperCase(), status, companyId: "co-in", supplierId: "s", orderDate: "2026-11-01", lines, ...over }) as never;

describe("edge: poTracking", () => {
  it("no orders give no rows", () => {
    expect(poTracking([], TODAY, f)).toEqual([]);
  });

  it("ordered / received / pending per line; cancelled is 0 on every row for now", () => {
    const rows = poTracking([po("po-1", "partly-received", [line("a", 100, 30), line("b", 7.5, 2.5), line("c", 10, 0)])], TODAY, f);
    expect(rows.map((r) => [r.lineId, r.ordered, r.received, r.cancelled, r.pending])).toEqual([
      ["a", 100, 30, 0, 70],
      ["b", 7.5, 2.5, 0, 5],
      ["c", 10, 0, 0, 10],
    ]);
  });

  it("a fully received line has pending 0 and is never late, even long past due", () => {
    const [r] = poTracking([po("po-1", "received", [line("a", 50, 50, "2026-01-01")])], TODAY, f);
    expect(r).toMatchObject({ ordered: 50, received: 50, pending: 0, late: false });
  });

  it("late flag: due yesterday with something pending is late; due today or tomorrow is not", () => {
    const rows = poTracking(
      [po("po-1", "sent", [line("y", 10, 0, "2026-12-09"), line("t", 10, 0, TODAY), line("n", 10, 0, "2026-12-11"), line("p", 10, 9, "2026-12-09")])],
      TODAY,
      f,
    );
    expect(rows.map((r) => [r.lineId, r.late])).toEqual([
      ["y", true],
      ["t", false],
      ["n", false],
      ["p", true],
    ]);
  });

  it("every committed status is listed; draft, pending-approval and cancelled orders are not", () => {
    const pos = PO_STATUSES.map((s, i) => po(`po-${i}-${s}`, s, [line("a", 1, 0)]));
    const listed = new Set(poTracking(pos, TODAY, f).map((r) => r.po.status));
    expect([...listed].sort()).toEqual(PO_STATUSES.filter((s) => !["draft", "pending-approval", "cancelled"].includes(s)).sort());
  });

  it("order date on the range bounds is inside; a day outside is not", () => {
    const pos = [
      po("po-a", "sent", [line("a", 1, 0)], { orderDate: "2026-01-01" }),
      po("po-b", "sent", [line("a", 1, 0)], { orderDate: "2026-12-31" }),
      po("po-c", "sent", [line("a", 1, 0)], { orderDate: "2025-12-31" }),
      po("po-d", "sent", [line("a", 1, 0)], { orderDate: "2027-01-01" }),
    ];
    expect(poTracking(pos, TODAY, f).map((r) => r.po.number)).toEqual(["PO-A", "PO-B"]);
  });

  it("rows are ordered by order number, then in line order within an order", () => {
    const pos = [po("po-b", "sent", [line("2", 1, 0), line("1", 1, 0)]), po("po-a", "sent", [line("z", 1, 0)])];
    expect(poTracking(pos, TODAY, f).map((r) => `${r.po.number}/${r.lineId}`)).toEqual(["PO-A/z", "PO-B/2", "PO-B/1"]);
  });

  it("keeps each line's material and due date", () => {
    const [r] = poTracking([po("po-1", "sent", [line("a", 1, 0, "2027-02-02", "mat-x")])], TODAY, f);
    expect(r).toMatchObject({ materialId: "mat-x", dueDate: "2027-02-02" });
  });

  it("filters by the order's company", () => {
    const pos = [po("po-in", "sent", [line("a", 1, 0)]), po("po-sg", "sent", [line("a", 1, 0)], { companyId: "co-sg" })];
    expect(poTracking(pos, TODAY, { ...f, companyId: "co-sg" }).map((r) => r.po.number)).toEqual(["PO-SG"]);
  });
});

describe("edge: returnsRegister", () => {
  const note = (id: string, raisedOn: string, over: object = {}) =>
    ({
      id,
      number: id.toUpperCase(),
      type: "debit-note",
      supplierId: "s",
      poId: "po-1",
      status: "raised",
      raisedOn,
      currency: "INR",
      fxRate: 1,
      lines: [{ qty: 1, rate: 100, taxPct: 0 }],
      ...over,
    }) as never;
  const pos = [po("po-1", "sent", [])];

  it("no notes give no rows", () => {
    expect(returnsRegister([], pos, TODAY, f)).toEqual([]);
    expect(returnsRegister([], [], TODAY, { ...f, companyId: "co-in" })).toEqual([]);
  });

  it("age in days: 0 when raised today, 1 when raised yesterday", () => {
    const rows = returnsRegister([note("n-0", TODAY), note("n-1", "2026-12-09")], pos, TODAY, f);
    expect(rows.map((r) => [r.note.number, r.ageDays])).toEqual([
      ["N-0", 0],
      ["N-1", 1],
    ]);
  });

  it("age counts calendar days across a year end and a leap day", () => {
    expect(returnsRegister([note("n", "2026-12-31")], pos, "2027-01-01", { ...f, to: "2027-12-31" })[0].ageDays).toBe(1);
    expect(returnsRegister([note("n", "2028-02-28")], pos, "2028-03-01", { from: "2028-01-01", to: "2028-12-31", companyId: "" })[0].ageDays).toBe(2);
  });

  it("age does not shift across a daylight-saving change (dates are calendar days)", () => {
    // Europe/US DST changes fall in late March; the count must still be whole days.
    const [r] = returnsRegister([note("n", "2026-03-01")], pos, "2026-04-01", f);
    expect(r.ageDays).toBe(31);
  });

  it("every type and every status is listed", () => {
    const notes = RETURN_TYPES.flatMap((type, i) => RETURN_STATUSES.map((status, j) => note(`n-${i}${j}`, "2026-12-01", { type, status })));
    const rows = returnsRegister(notes, pos, TODAY, f);
    expect(rows).toHaveLength(RETURN_TYPES.length * RETURN_STATUSES.length);
    expect(new Set(rows.map((r) => r.note.type))).toEqual(new Set(RETURN_TYPES));
    expect(new Set(rows.map((r) => r.note.status))).toEqual(new Set(RETURN_STATUSES));
  });

  it("amount is the note total with tax, in rupees at the note's rate", () => {
    const [r] = returnsRegister([note("n", "2026-12-01", { currency: "EUR", fxRate: 90.4, lines: [{ qty: 3, rate: 9.4, taxPct: 5 }, { qty: 1, rate: 1.1, taxPct: 0 }] })], pos, TODAY, f);
    // 28.2 + 1.41 tax + 1.1 = 30.71 → × 90.4 = 2776.18 → 2776
    expect(r.amountInr).toBe(2776);
  });

  it("raised-on dates on the range bounds are inside; outside are not", () => {
    const notes = [note("a", "2026-01-01"), note("b", "2026-12-31"), note("c", "2025-12-31"), note("d", "2027-01-01")];
    expect(returnsRegister(notes, pos, TODAY, f).map((r) => r.note.number)).toEqual(["B", "A"]);
  });

  it("newest first; on the same day the higher number first", () => {
    const rows = returnsRegister([note("dn-1", "2026-12-01"), note("dn-3", "2026-12-01"), note("dn-2", "2026-12-05")], pos, TODAY, f);
    expect(rows.map((r) => r.note.number)).toEqual(["DN-2", "DN-3", "DN-1"]);
  });

  it("a note whose order is unknown stays in the all-companies view with no order", () => {
    const [r] = returnsRegister([note("n", "2026-12-01", { poId: "gone" })], pos, TODAY, f);
    expect(r.po).toBeUndefined();
  });

  it("the company comes from the note's order", () => {
    const both = [po("po-1", "sent", []), po("po-2", "sent", [], { companyId: "co-sg" })];
    const notes = [note("a", "2026-12-01"), note("b", "2026-12-02", { poId: "po-2" })];
    expect(returnsRegister(notes, both, TODAY, { ...f, companyId: "co-sg" }).map((r) => r.note.number)).toEqual(["B"]);
    expect(returnsRegister(notes, both, TODAY, { ...f, companyId: "co-in" }).map((r) => r.note.number)).toEqual(["A"]);
  });
});
