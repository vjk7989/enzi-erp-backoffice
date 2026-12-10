import { cancelOrder, type PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import { describe, expect, it } from "vitest";

import { buyingOverview } from "./buying-numbers";
import { comingUp } from "./coming-up";
import { buildAttention, type AttentionData, type Person } from "./engine";

/* SB2.3: pending = ordered − received − cancelled on Today, Coming up and Buying numbers. */

const TODAY = "2026-12-10";
const founder: Person = { id: "u-f", name: "Sujith", role: "founder" };
const aditi: Person = { id: "u-a", name: "Aditi Rao", role: "sourcing" };
type Line = PurchaseOrder["lines"][number];
const ln = (over: Partial<Line>): Line => ({ id: "l1", materialId: "m1", qty: 100, uom: "m", rate: 10, taxPct: 0, tolerancePct: 5, dueDate: "2026-12-01", receivedQty: 0, invoicedQty: 0, ...over });
const po = (lines: Line[], over: Partial<PurchaseOrder> = {}): PurchaseOrder =>
  ({
    id: "po1", createdAt: "t", updatedAt: "t", number: "PO-IN-000001", status: "partly-received", companyId: "co-in", supplierId: "s1", deliverToId: "l1", currency: "INR", fxRate: 1,
    paymentTerms: "", purpose: "Pace Tee", ownerId: aditi.id, orderDate: "2026-11-01", lines, charges: { freight: 0, insurance: 0, duty: 0, other: 0 }, notes: "", history: [], ...over,
  }) as PurchaseOrder;
const data = (pos: PurchaseOrder[]): AttentionData => ({
  pos, rfqs: [], samples: [], requisitions: [], contractItems: [], users: [founder, aditi], supplierName: () => "Shree", materialName: () => "Jersey",
});
const today = (pos: PurchaseOrder[]) => buildAttention(data(pos), founder, TODAY).filter((i) => i.recordHref.includes("po1"));
const overview = (pos: PurchaseOrder[]) => buyingOverview({ pos, rfqs: [], requisitions: [], awaitingDecision: 0 }, TODAY);
const soon = (pos: PurchaseOrder[]) => comingUp({ pos, contracts: [], supplierName: () => "Shree", materialName: () => "Jersey" }, aditi, TODAY);

describe("edge: a remainder-cancelled order drops out everywhere", () => {
  const closed = cancelOrder(po([ln({ receivedQty: 40 })]), { reason: "supplier-cannot-deliver" }, { id: "u-f", name: "Sujith", role: "founder" }, "2026-12-10T09:00:00.000Z");

  it("no Today item, not late in Buying numbers", () => {
    expect(closed.status).toBe("closed");
    expect(today([closed])).toEqual([]);
    expect(overview([closed]).late).toEqual([]);
  });

  it("nothing coming up from it", () => {
    const c = { ...closed, lines: closed.lines.map((l) => ({ ...l, dueDate: "2026-12-12" })) };
    expect(soon([c])).toEqual([]);
  });
});

describe("edge: an open order with a cancelled line", () => {
  // Line 1 is settled (40 in, 60 cancelled, overdue); line 2 is still open and due later.
  const mixed = (due2: string) => po([ln({ receivedQty: 40, cancelledQty: 60 }), ln({ id: "l2", dueDate: due2 })], { status: "confirmed" });

  it("the settled overdue line is not late; the open line decides", () => {
    expect(overview([mixed("2026-12-20")]).late).toEqual([]);
    const late = overview([mixed("2026-12-05")]).late;
    expect(late.map((l) => [l.dueDate, l.daysLate])).toEqual([["2026-12-05", 5]]);
  });

  it("Today raises no late item when only the cancelled line is overdue", () => {
    expect(today([mixed("2026-12-20")]).filter((i) => i.kind === "late-po")).toEqual([]);
  });

  it("coming up shows only the pending part: 100 − 30 − 20 = 50 m", () => {
    const p = po([ln({ dueDate: "2026-12-12", receivedQty: 30, cancelledQty: 20 })], { status: "confirmed" });
    const r = soon([p]);
    expect(r).toHaveLength(1);
    expect(r[0].text).toMatch(/^50 m of Jersey due from Shree/);
  });

  it("coming up skips a line fully covered by received + cancelled", () => {
    expect(soon([po([ln({ dueDate: "2026-12-12", receivedQty: 70, cancelledQty: 30 })], { status: "confirmed" })])).toEqual([]);
  });
});

describe("edge: an old record without cancelledQty behaves as before", () => {
  it("is late, short and coming up exactly as a 0-cancelled line", () => {
    const old = po([ln({ receivedQty: 40 })]);
    const zero = po([ln({ receivedQty: 40, cancelledQty: 0 })]);
    expect(overview([old]).late.map((l) => l.daysLate)).toEqual(overview([zero]).late.map((l) => l.daysLate));
    expect(today([old]).map((i) => i.title)).toEqual(today([zero]).map((i) => i.title));
    expect(today([old]).length).toBeGreaterThan(0);
  });
});

describe("edge: a settled line does not make a short delivery", () => {
  it("40 in + 60 cancelled on a partly-received order with another open line: no short item for it", () => {
    const p = po([ln({ receivedQty: 40, cancelledQty: 60 }), ln({ id: "l2", dueDate: "2026-12-20" })]);
    expect(today([p]).filter((i) => i.kind === "short-delivery")).toEqual([]);
  });
});
