import type { Contract } from "@enzi/domain/procurement/contract";
import type { PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import { describe, expect, it } from "vitest";

import { comingUp } from "./coming-up";

const TODAY = "2026-12-10";
const aditi = { id: "u-a", role: "sourcing" as const };
const founder = { id: "u-f", role: "founder" as const };

const po = (id: string, dueDate: string, over: { status?: PurchaseOrder["status"]; ownerId?: string; received?: number } = {}): PurchaseOrder =>
  ({
    id,
    number: id,
    status: over.status ?? "confirmed",
    supplierId: "s1",
    ownerId: over.ownerId ?? aditi.id,
    lines: [{ id: "l", materialId: "m", qty: 100, uom: "m", rate: 1, taxPct: 0, tolerancePct: 0, dueDate, receivedQty: over.received ?? 0, invoicedQty: 0 }],
  }) as unknown as PurchaseOrder;

const contract = (id: string, endDate: string, over: Partial<Contract> = {}): Contract =>
  ({ id, title: "T", supplierId: "s1", ownerId: aditi.id, startDate: "2026-01-01", endDate, ...over }) as Contract;

const run = (pos: PurchaseOrder[], contracts: Contract[] = [], user: { id: string; role: "sourcing" | "founder" } = aditi, today = TODAY) =>
  comingUp({ pos, contracts, supplierName: () => "Shree", materialName: () => "Jersey" }, user, today);

describe("Coming up this week covers exactly seven days", () => {
  it("empty data gives nothing", () => {
    expect(run([])).toEqual([]);
  });

  it("today and today+6 are in; yesterday and today+7 are out", () => {
    const r = run([po("yday", "2026-12-09"), po("today", TODAY), po("plus6", "2026-12-16"), po("plus7", "2026-12-17")]);
    expect(r.map((x) => x.id)).toEqual(["today-l", "plus6-l"]);
  });

  it("the same window for contracts ending", () => {
    const r = run([], [contract("yday", "2026-12-09"), contract("today", TODAY), contract("plus6", "2026-12-16"), contract("plus7", "2026-12-17")]);
    expect(r.map((x) => x.id)).toEqual(["contract-today", "contract-plus6"]);
  });

  it("the window crosses a year end", () => {
    const r = run([po("a", "2027-01-02"), po("b", "2027-01-03")], [], aditi, "2026-12-28");
    expect(r.map((x) => x.id)).toEqual(["a-l", "b-l"]);
    expect(run([po("c", "2027-01-04")], [], aditi, "2026-12-28")).toEqual([]);
  });

  it("is in date order, merged across orders and contracts", () => {
    const r = run([po("late", "2026-12-15"), po("early", "2026-12-11")], [contract("mid", "2026-12-13")]);
    expect(r.map((x) => x.date)).toEqual(["2026-12-11", "2026-12-13", "2026-12-15"]);
  });

  it("fully received lines, drafts, closed, received and cancelled orders are left out", () => {
    const r = run([
      po("in", "2026-12-12", { received: 100 }),
      po("draft", "2026-12-12", { status: "draft" }),
      po("closed", "2026-12-12", { status: "closed" }),
      po("received", "2026-12-12", { status: "received" }),
      po("cancelled", "2026-12-12", { status: "cancelled" }),
    ]);
    expect(r).toEqual([]);
  });

  it("a renewed contract ending this week is left out", () => {
    expect(run([], [contract("r", "2026-12-12", { renewedToId: "next" })])).toEqual([]);
  });

  it("shows only what is mine, and everything to the founder", () => {
    const pos = [po("mine", "2026-12-12"), po("theirs", "2026-12-12", { ownerId: "u-x" })];
    expect(run(pos).map((x) => x.id)).toEqual(["mine-l"]);
    expect(run(pos, [], founder).map((x) => x.id)).toEqual(["mine-l", "theirs-l"]);
  });

  it("partly received lines say how much is still to come, with the unit", () => {
    const [r] = run([po("p", "2026-12-12", { status: "partly-received", received: 40 })]);
    expect(r.text).toMatch(/^60 m of Jersey due from Shree$/);
    expect(r.href).toBe("/buying/purchase-orders/view?id=p");
  });
});
