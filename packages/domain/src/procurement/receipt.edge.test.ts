import { describe, expect, it } from "vitest";
import type { UserRole } from "../masters";
import type { PoLine, PoStatus, PurchaseOrder } from "./purchase-order";
import {
  canPostReceipt,
  postReceipt,
  receiptLinesFromPo,
  receiptProblems,
  ReceiptSchema,
  type Receipt,
  type ReceiptLine,
} from "./receipt";

const poLine = (over: Partial<PoLine> = {}): PoLine => ({
  id: "l1",
  materialId: "mat-jer-ember",
  qty: 1000,
  uom: "m",
  rate: 300,
  taxPct: 5,
  tolerancePct: 5,
  dueDate: "2026-12-20",
  receivedQty: 0,
  invoicedQty: 0,
  ...over,
});

const po = (status: PoStatus = "shipped", lines: PoLine[] = [poLine()]): PurchaseOrder => ({
  id: "po1",
  createdAt: "t",
  updatedAt: "t",
  number: "PO-IN-000300",
  status,
  companyId: "co-in",
  supplierId: "sup-shree",
  deliverToId: "loc-kavya",
  currency: "INR",
  fxRate: 1,
  paymentTerms: "",
  purpose: "",
  ownerId: "usr-aditi",
  orderDate: "2026-12-01",
  lines,
  charges: { freight: 0, insurance: 0, duty: 0, other: 0 },
  notes: "",
  history: [],
});

const rl = (qty: number, over: Partial<ReceiptLine> = {}): ReceiptLine => ({
  poLineId: "l1",
  materialId: "mat-jer-ember",
  uom: "m",
  qty,
  qc: "awaiting-inspection",
  ...over,
});

const receipt = (lines: ReceiptLine[], over: Partial<Receipt> = {}): Receipt => ({
  id: "rc1",
  createdAt: "t",
  updatedAt: "t",
  number: "GRN-000100",
  status: "draft",
  poId: "po1",
  locationId: "loc-kavya",
  receivedOn: "2026-12-10",
  receivedBy: "Rajesh Patil",
  notes: "",
  lines,
  history: [],
  ...over,
});

const actor = (role: UserRole) => ({ id: `usr-${role}`, name: role, role });
const warehouse = actor("warehouse");

describe("postReceipt: status follows", () => {
  it("partly-received after the first part, received after the rest", () => {
    const first = postReceipt(receipt([rl(400)]), po("shipped"), warehouse, "t1");
    expect(first.po.status).toBe("partly-received");
    expect(first.po.lines[0].receivedQty).toBe(400);
    const second = postReceipt(receipt([rl(600)], { id: "rc2", number: "GRN-000101" }), first.po, warehouse, "t2");
    expect(second.po.status).toBe("received");
    expect(second.po.lines[0].receivedQty).toBe(1000);
  });

  it.each(["confirmed", "in-production", "shipped", "partly-received"] as const)("posts against a %s order", (s) => {
    expect(() => postReceipt(receipt([rl(1)]), po(s), warehouse, "t")).not.toThrow();
  });

  it("a multi-line order stays partly-received until every line is in", () => {
    const p = po("shipped", [poLine(), poLine({ id: "l2", qty: 50, uom: "pcs" })]);
    const out = postReceipt(receipt([rl(1000)]), p, warehouse, "t");
    expect(out.po.status).toBe("partly-received");
    expect(out.po.lines[1].receivedQty).toBe(0);
  });

  it("an over-delivery within tolerance makes the line received", () => {
    const out = postReceipt(receipt([rl(1050)]), po(), warehouse, "t");
    expect(out.po.status).toBe("received");
    expect(out.po.lines[0].receivedQty).toBe(1050);
  });

  it("adds a history entry on both the order and the receipt", () => {
    const out = postReceipt(receipt([rl(400)]), po(), warehouse, "2026-12-10T10:00:00Z");
    expect(out.po.history[0]).toMatchObject({ at: "2026-12-10T10:00:00Z", by: "warehouse" });
    expect(out.po.history[0].text).toContain("GRN-000100");
    expect(out.receipt.history[0].text).toContain("PO-IN-000300");
    expect(out.receipt.status).toBe("posted");
  });

  it("decimal quantities do not leave floating dust", () => {
    const p = po("shipped", [poLine({ qty: 0.3, receivedQty: 0.1 })]);
    const out = postReceipt(receipt([rl(0.2)]), p, warehouse, "t");
    expect(out.po.lines[0].receivedQty).toBe(0.3);
    expect(out.po.status).toBe("received");
  });

  it("does not mutate its inputs", () => {
    const p = po();
    const r = receipt([rl(400)]);
    postReceipt(r, p, warehouse, "t");
    expect(p.lines[0].receivedQty).toBe(0);
    expect(r.status).toBe("draft");
  });
});

describe("postReceipt: never double counts", () => {
  it("refuses to post a posted receipt again", () => {
    const out = postReceipt(receipt([rl(400)]), po(), warehouse, "t");
    expect(() => postReceipt(out.receipt, out.po, warehouse, "t2")).toThrow("This receipt is already posted.");
  });
});

describe("postReceipt: refusals", () => {
  it.each(["draft", "sent", "received", "closed", "cancelled"] as const)("refuses an order that is %s", (s) => {
    const p = po(s);
    expect(receiptProblems(receipt([rl(1)]), p, warehouse)[0]).toMatch(/cannot take a delivery/);
    expect(() => postReceipt(receipt([rl(1)]), p, warehouse, "t")).toThrow(/cannot take a delivery/);
  });

  it("says a cancelled order is cancelled", () => {
    expect(receiptProblems(receipt([rl(1)]), po("cancelled"), warehouse)[0]).toBe("PO-IN-000300 is cancelled, so it cannot take a delivery.");
  });

  it("refuses an all-zero receipt", () => {
    expect(receiptProblems(receipt([rl(0)]), po(), warehouse)).toContain("Enter a quantity on at least one line.");
    expect(() => postReceipt(receipt([rl(0)]), po(), warehouse, "t")).toThrow("Enter a quantity on at least one line.");
  });

  it("allows zero on one line when another line has a quantity", () => {
    const p = po("shipped", [poLine(), poLine({ id: "l2" })]);
    const out = postReceipt(receipt([rl(10), rl(0, { poLineId: "l2" })]), p, warehouse, "t");
    expect(out.po.lines.map((l) => l.receivedQty)).toEqual([10, 0]);
  });

  it("refuses a negative quantity", () => {
    const p = po("shipped", [poLine({ receivedQty: 500 }), poLine({ id: "l2" })]);
    const r = receipt([rl(-100), rl(10, { poLineId: "l2" })]);
    expect(receiptProblems(r, p, warehouse).length).toBeGreaterThan(0);
    expect(() => postReceipt(r, p, warehouse, "t")).toThrow();
  });

  it("refuses above ordered × (1 + tolerance%); the exact limit is fine", () => {
    expect(receiptProblems(receipt([rl(1050)]), po(), warehouse)).toEqual([]);
    expect(receiptProblems(receipt([rl(1050.01)]), po(), warehouse)).toEqual([
      "1050.01 m is more than the 1050 m this line allows.",
    ]);
  });

  it("tolerance 0 refuses even a little extra", () => {
    const p = po("shipped", [poLine({ tolerancePct: 0 })]);
    expect(receiptProblems(receipt([rl(1000)]), p, warehouse)).toEqual([]);
    expect(receiptProblems(receipt([rl(1000.01)]), p, warehouse)).toHaveLength(1);
  });

  it("several receipts that together exceed the tolerance: the last one is refused", () => {
    // a second line still open keeps the order receivable, so only the tolerance can refuse
    let p = po("shipped", [poLine(), poLine({ id: "l2" })]);
    p = postReceipt(receipt([rl(600)]), p, warehouse, "t1").po;
    p = postReceipt(receipt([rl(400)], { id: "rc2" }), p, warehouse, "t2").po;
    expect(p.lines[0].receivedQty).toBe(1000);
    p = postReceipt(receipt([rl(50)], { id: "rc3" }), p, warehouse, "t3").po;
    expect(p.lines[0].receivedQty).toBe(1050);
    expect(p.status).toBe("partly-received");
    expect(() => postReceipt(receipt([rl(0.01)], { id: "rc4" }), p, warehouse, "t4")).toThrow(/more than the 1050 m/);
  });

  it("a partly-received order cannot take a delivery that pushes the line over the limit", () => {
    const p = po("partly-received", [poLine({ receivedQty: 900 })]);
    expect(receiptProblems(receipt([rl(150)]), p, warehouse)).toEqual([]);
    expect(receiptProblems(receipt([rl(150.01)]), p, warehouse)).toHaveLength(1);
  });

  it("two receipt lines for the same order line are counted together against the tolerance", () => {
    // 1,000 m with 5% allows 1,050 m; 600 + 600 = 1,200 m must be refused.
    const r = receipt([rl(600), rl(600)]);
    expect(receiptProblems(r, po(), warehouse).length).toBeGreaterThan(0);
    expect(() => postReceipt(r, po(), warehouse, "t")).toThrow();
  });

  it("refuses a line that is not on this order", () => {
    expect(receiptProblems(receipt([rl(10, { poLineId: "other" })]), po(), warehouse)).toContain(
      "A receipt line does not belong to this order.",
    );
  });

  it.each(["qc", "designer", "finance"] as const)("%s cannot post", (role) => {
    expect(canPostReceipt(actor(role))).toBe(false);
    expect(() => postReceipt(receipt([rl(1)]), po(), actor(role), "t")).toThrow(/Only warehouse, sourcing or the founder/);
  });

  it.each(["warehouse", "sourcing", "founder"] as const)("%s can post", (role) => {
    expect(canPostReceipt(actor(role))).toBe(true);
  });
});

describe("receiptLinesFromPo", () => {
  it("prefills what is still owed, awaiting inspection, and skips lines already in", () => {
    const p = po("partly-received", [
      poLine({ receivedQty: 400 }),
      poLine({ id: "l2", receivedQty: 1000 }),
      poLine({ id: "l3", receivedQty: 1020 }),
      poLine({ id: "l4", qty: 0.3, receivedQty: 0.1 }),
    ]);
    expect(receiptLinesFromPo(p)).toEqual([
      { poLineId: "l1", materialId: "mat-jer-ember", uom: "m", qty: 600, qc: "awaiting-inspection" },
      { poLineId: "l4", materialId: "mat-jer-ember", uom: "m", qty: 0.2, qc: "awaiting-inspection" },
    ]);
  });
  it("is empty when everything is in", () => {
    expect(receiptLinesFromPo(po("received", [poLine({ receivedQty: 1000 })]))).toEqual([]);
  });
});

describe("ReceiptSchema", () => {
  it("refuses a negative line, no lines, a bad date and no location", () => {
    expect(ReceiptSchema.safeParse(receipt([rl(-1)])).success).toBe(false);
    expect(ReceiptSchema.safeParse(receipt([])).success).toBe(false);
    expect(ReceiptSchema.safeParse(receipt([rl(1)], { receivedOn: "10/12/2026" })).success).toBe(false);
    expect(ReceiptSchema.safeParse(receipt([rl(1)], { locationId: "" })).success).toBe(false);
  });
  it("accepts a zero line", () => expect(ReceiptSchema.safeParse(receipt([rl(0)])).success).toBe(true));
});

describe("wholly damaged deliveries", () => {
  it("damaged goes up to ordered plus tolerance: 1,050 of 1,000 m at 5%, 1,050.01 gives one sentence; what could be posted before still can", () => {
    const problems = (qty: number, damagedQty: number, p = po()) => receiptProblems(receipt([rl(qty, { damagedQty })]), p, warehouse);
    expect(problems(0, 1050)).toEqual([]);
    expect(problems(0, 1050.01)).toEqual(["Damaged can't be more than the 1,050 m this line allows."]);
    // the old limit was damaged = received, at most the tolerance
    expect(problems(1050, 1050)).toEqual([]);
    expect(problems(650, 650, po("partly-received", [poLine({ receivedQty: 400 })]))).toEqual([]);
    expect(problems(0, 0)).toEqual(["Enter a quantity on at least one line."]);
    expect(problems(0, -1).length).toBeGreaterThan(0);
  });

  it.each(["confirmed", "in-production", "shipped", "partly-received"] as const)("leaves a %s order as it was, with its history told", (status) => {
    const before = po(status, [poLine({ receivedQty: status === "partly-received" ? 400 : 0 })]);
    const out = postReceipt(receipt([rl(0, { damagedQty: 50 })]), before, warehouse, "t1");
    expect(out.receipt.status).toBe("posted");
    expect([out.po.status, out.po.lines]).toEqual([status, before.lines]);
    expect(out.po.history).toHaveLength(1);
    expect(JSON.stringify([out.po.history, out.receipt.history])).not.toMatch(/undefined|NaN| {2}|· *"/);
  });
});
