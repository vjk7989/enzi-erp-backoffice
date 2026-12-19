import { describe, expect, it } from "vitest";
import { MATERIAL_KINDS, MaterialSchema } from "../masters";
import { attentionKind, canReceive, canTransition, confirmDone, nextStatuses, PO_KINDS, poLifecycle, PoLineSchema, poStatusLabel, PurchaseOrderSchema, serviceAccounts, SERVICE_LIFECYCLE, serviceLinesProblem, type Actor, type PoLine, type PurchaseOrder } from "./purchase-order";

const AT = "2026-12-10T10:00:00.000Z";
const who = (role: Actor["role"]): Actor => ({ id: `u-${role}`, name: role, role });
const line = (over: Partial<PoLine> = {}): PoLine => ({ id: "l1", materialId: "svc", qty: 3, uom: "pcs", rate: 40000, taxPct: 18, tolerancePct: 0, dueDate: "2026-12-30", receivedQty: 0, invoicedQty: 0, accountCode: "6410", ...over });
const order = (over: Partial<PurchaseOrder> = {}): PurchaseOrder => ({
  id: "po1", createdAt: "t", updatedAt: "t", number: "PO-IN-000201", status: "sent", kind: "service", companyId: "co-in", supplierId: "s", deliverToId: "l", currency: "INR", fxRate: 1,
  paymentTerms: "", purpose: "", ownerId: "u", orderDate: "2026-12-01", lines: [line()], charges: { freight: 0, insurance: 0, duty: 0, other: 0 }, notes: "", history: [], ...over,
});
const mats = {
  svc: { kind: "service", name: "Packaging design", expenseAccount: "6410" },
  bare: { kind: "service", name: "Courier", expenseAccount: undefined },
  fab: { kind: "fabric", name: "Jersey", expenseAccount: undefined },
} as const;
const materialOf = (id: string) => (mats as Record<string, (typeof mats)[keyof typeof mats]>)[id];

describe("kinds and schemas", () => {
  it("ends the lists with service", () => {
    expect(MATERIAL_KINDS.at(-1)).toBe("service");
    expect(PO_KINDS.at(-1)).toBe("service");
  });
  it("refuses an account that is not 4 digits", () => {
    expect(PoLineSchema.safeParse(line({ accountCode: "64" })).success).toBe(false);
    expect(PoLineSchema.safeParse(line({ accountCode: "6410" })).success).toBe(true);
    const m = { id: "m", createdAt: "t", updatedAt: "t", kind: "service", code: "C", name: "N", uom: "pcs" };
    expect(MaterialSchema.safeParse({ ...m, expenseAccount: "64x0" }).success).toBe(false);
    expect(MaterialSchema.safeParse({ ...m, expenseAccount: "6410" }).success).toBe(true);
    expect(MaterialSchema.safeParse(m).success).toBe(true);
  });
  it("still parses an order without a kind", () => {
    const { kind: _k, ...rest } = order();
    expect(PurchaseOrderSchema.safeParse(rest).success).toBe(true);
  });
});

describe("service lines", () => {
  it("gives the three sentences", () => {
    expect(serviceLinesProblem(order({ lines: [line({ materialId: "fab" })] }), materialOf)).toBe("Jersey is not a service; a service order only takes services.");
    expect(serviceLinesProblem(order({ lines: [line({ materialId: "bare" })] }), materialOf)).toBe("Courier has no expense account. Set one on the service first.");
    expect(serviceLinesProblem(order({ kind: "goods", lines: [line()] }), materialOf)).toBe("Packaging design is a service; put it on a service order.");
    expect(serviceLinesProblem(order({ kind: "job-work" }), materialOf)).toBe("Packaging design is a service; put it on a service order.");
    expect(serviceLinesProblem(order(), materialOf)).toBeNull();
    expect(serviceLinesProblem(order({ kind: undefined, lines: [line({ materialId: "fab" })] }), materialOf)).toBeNull();
  });
  it("copies the account onto service lines and leaves goods lines alone", () => {
    const out = serviceAccounts([line({ accountCode: undefined }), line({ id: "l2", materialId: "fab", accountCode: undefined })], materialOf);
    expect(out[0]!.accountCode).toBe("6410");
    expect(out[1]!.accountCode).toBeUndefined();
  });
});

describe("lifecycle", () => {
  it("labels Done and Partly done only for services", () => {
    expect(poStatusLabel({ kind: "service", status: "received" })).toBe("Done");
    expect(poStatusLabel({ kind: "service", status: "partly-received" })).toBe("Partly done");
    expect(poStatusLabel({ kind: "service", status: "sent" })).toBe("Sent");
    expect(poStatusLabel({ kind: "goods", status: "received" })).toBe("Received");
    expect(poStatusLabel({ kind: "job-work", status: "partly-received" })).toBe("Partly received");
  });
  it("holds the service lifecycle and next statuses", () => {
    expect(poLifecycle({ kind: "service" })).toEqual(["draft", "sent", "received", "closed"]);
    expect(SERVICE_LIFECYCLE).toEqual(["draft", "sent", "received", "closed"]);
    expect(nextStatuses({ kind: "service", status: "sent" })).toEqual(["cancelled"]);
    expect(nextStatuses({ kind: "service", status: "partly-received" })).toEqual(["closed"]);
    expect(nextStatuses({ kind: "service", status: "received" })).toEqual(["closed"]);
    expect(nextStatuses({ kind: "goods", status: "sent" })).toEqual(["confirmed", "cancelled"]);
    expect(canTransition(order(), "confirmed", who("sourcing"))).toBe(false);
  });
  it("never receives a service, goods unchanged", () => {
    for (const status of ["sent", "confirmed", "in-production", "shipped", "partly-received", "received"] as const) {
      expect(canReceive({ kind: "service", status })).toBe(false);
    }
    expect(canReceive({ kind: "goods", status: "confirmed" })).toBe(true);
    expect(canReceive({ status: "shipped" })).toBe(true);
    expect(canReceive({ kind: "goods", status: "sent" })).toBe(false);
  });
  it("raises only late for a service", () => {
    const part = order({ status: "partly-received", lines: [line({ receivedQty: 1 })] });
    expect(attentionKind(part, "2026-12-20")).toBeNull();
    expect(attentionKind(part, "2026-12-31")).toBe("late");
    expect(attentionKind(order({ status: "received", lines: [line({ receivedQty: 3 })] }), "2027-01-31")).toBeNull();
  });
});

describe("confirmDone", () => {
  it("goes 2 to Partly done, then 1 to Done", () => {
    const a = confirmDone(order(), [{ lineId: "l1", qty: 2 }], who("sourcing"), AT);
    expect(a.status).toBe("partly-received");
    expect(poStatusLabel(a)).toBe("Partly done");
    expect(a.lines[0]!.receivedQty).toBe(2);
    expect(a.history[0]).toMatchObject({ by: "sourcing", at: AT, text: "Confirmed done: 2 of 3 on line 1" });
    const b = confirmDone(a, [{ lineId: "l1", qty: 1 }], who("sourcing"), AT);
    expect(b.status).toBe("received");
    expect(poStatusLabel(b)).toBe("Done");
    expect(b.history).toHaveLength(2);
  });
  it("refuses more than ordered and nothing entered", () => {
    expect(() => confirmDone(order(), [{ lineId: "l1", qty: 4 }], who("sourcing"), AT)).toThrow("Line 1: 4 done is more than the 3 ordered.");
    expect(() => confirmDone(order(), [{ lineId: "l1", qty: 0 }], who("sourcing"), AT)).toThrow("Enter how much was done.");
    expect(() => confirmDone(order(), [], who("sourcing"), AT)).toThrow("Enter how much was done.");
    expect(() => confirmDone(order(), [{ lineId: "l1" }], who("sourcing"), AT)).toThrow("Enter how much was done.");
    expect(() => confirmDone(order(), [{ lineId: "l1", qty: -1 }], who("sourcing"), AT)).toThrow("A quantity cannot be negative.");
  });
  it("refuses a second over-count on the running total", () => {
    const a = confirmDone(order(), [{ lineId: "l1", qty: 2 }], who("sourcing"), AT);
    expect(() => confirmDone(a, [{ lineId: "l1", qty: 2 }], who("sourcing"), AT)).toThrow("Line 1: 4 done is more than the 3 ordered.");
  });
  it("refuses the wrong kind, status and role", () => {
    expect(() => confirmDone(order({ kind: "goods" }), [{ lineId: "l1", qty: 1 }], who("sourcing"), AT)).toThrow("Only a service order is confirmed as done.");
    expect(() => confirmDone(order({ status: "draft" }), [{ lineId: "l1", qty: 1 }], who("sourcing"), AT)).toThrow("PO-IN-000201 is Draft, so nothing can be confirmed as done.");
    expect(() => confirmDone(order({ status: "received" }), [{ lineId: "l1", qty: 1 }], who("sourcing"), AT)).toThrow("PO-IN-000201 is Done, so nothing can be confirmed as done.");
    expect(() => confirmDone(order(), [{ lineId: "l1", qty: 1 }], who("auditor"), AT)).toThrow("You cannot confirm work on this order.");
  });
  it("joins parts over lines and adds the note", () => {
    const p = order({ lines: [line(), line({ id: "l2", qty: 5 })] });
    const out = confirmDone(p, [{ lineId: "l1", qty: 1 }, { lineId: "l2", qty: 2 }], who("sourcing"), AT, " shoot 1 ");
    expect(out.history[0]!.text).toBe("Confirmed done: 1 of 3 on line 1; 2 of 5 on line 2 (shoot 1)");
  });
});
