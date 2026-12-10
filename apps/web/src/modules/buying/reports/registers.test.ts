import { describe, expect, it } from "vitest";
import { poTracking, returnsRegister } from "./aggregate";

const f = { from: "2026-01-01", to: "2026-12-31", companyId: "" };
const line = (id: string, qty: number, receivedQty: number, dueDate: string) => ({ id, materialId: "m1", qty, receivedQty, dueDate });
const po = (id: string, status: string, lines: object[], over: object = {}) =>
  ({ id, number: id.toUpperCase(), status, companyId: "co-in", orderDate: "2026-11-01", lines, ...over }) as never;

describe("poTracking", () => {
  const pos = [
    po("po-b", "sent", [line("l1", 100, 40, "2026-12-01"), line("l2", 10, 10, "2026-12-01")]),
    po("po-a", "received", [line("l1", 5, 5, "2026-11-20")]),
    po("po-d", "draft", [line("l1", 5, 0, "2026-11-20")]),
    po("po-c", "cancelled", [line("l1", 5, 0, "2026-11-20")]),
    po("po-old", "sent", [line("l1", 5, 0, "2026-11-20")], { orderDate: "2025-01-01" }),
  ];
  it("lists every line of live orders, with pending and a late flag, and skips drafts, cancelled and out-of-range", () => {
    const rows = poTracking(pos, "2026-12-10", f);
    expect(rows.map((r) => [r.po.number, r.lineId, r.ordered, r.received, r.cancelled, r.pending, r.late])).toEqual([
      ["PO-A", "l1", 5, 5, 0, 0, false],
      ["PO-B", "l1", 100, 40, 0, 60, true],
      ["PO-B", "l2", 10, 10, 0, 0, false],
    ]);
  });
  it("is not late before the due date, and over-receipt leaves nothing pending", () => {
    const rows = poTracking([po("po-x", "sent", [line("l1", 10, 12, "2026-12-01"), line("l2", 10, 0, "2026-12-10")])], "2026-12-10", f);
    expect(rows.map((r) => [r.pending, r.late])).toEqual([[0, false], [10, false]]);
  });
  it("filters by company", () => {
    expect(poTracking(pos, "2026-12-10", { ...f, companyId: "co-sg" })).toEqual([]);
  });
});

describe("returnsRegister", () => {
  const note = (id: string, raisedOn: string, over: object = {}) =>
    ({ id, number: id.toUpperCase(), type: "debit-note", supplierId: "s", poId: "po-1", status: "raised", raisedOn, currency: "USD", fxRate: 80, lines: [{ qty: 2, rate: 10, taxPct: 10 }], ...over }) as never;
  const pos = [po("po-1", "sent", [])];
  it("gives amount in rupees at the note's rate and age in days, newest first", () => {
    const rows = returnsRegister([note("dn-1", "2026-12-01"), note("dn-2", "2026-12-08")], pos, "2026-12-10", f);
    expect(rows.map((r) => [r.note.number, r.amountInr, r.ageDays])).toEqual([["DN-2", 1760, 2], ["DN-1", 1760, 9]]);
  });
  it("respects the range and company, and keeps notes whose order is unknown out of a company view", () => {
    const all = [note("dn-1", "2025-12-01"), note("dn-2", "2026-12-08", { poId: "gone" })];
    expect(returnsRegister(all, pos, "2026-12-10", f).map((r) => r.note.number)).toEqual(["DN-2"]);
    expect(returnsRegister(all, pos, "2026-12-10", { ...f, companyId: "co-in" })).toEqual([]);
  });
});
