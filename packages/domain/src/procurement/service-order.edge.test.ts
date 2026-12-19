import { describe, expect, it } from "vitest";
import { localToday } from "../dates";
import { MaterialSchema, type Material } from "../masters";
import { productionNeeds } from "../production/material-need";
import { attentionKind, canReceive, canTransition, confirmDone, nextStatuses, PO_STATUSES, PoLineSchema, serviceAccounts, type Actor, type PoLine, type PurchaseOrder } from "./purchase-order";
import { suggestBuys, type SuggestBuysInput } from "./suggested-buy";

const AT = "2026-12-10T10:00:00.000Z";
const who = (role: Actor["role"]): Actor => ({ id: `u-${role}`, name: role, role });
const sourcing = who("sourcing");
const line = (over: Partial<PoLine> = {}): PoLine => ({ id: "l1", materialId: "svc", qty: 3, uom: "pcs", rate: 40000, taxPct: 18, tolerancePct: 0, dueDate: "2026-12-30", receivedQty: 0, invoicedQty: 0, accountCode: "6410", ...over });
const order = (over: Partial<PurchaseOrder> = {}): PurchaseOrder => ({
  id: "po1", createdAt: "t", updatedAt: "t", number: "PO-IN-000201", status: "sent", kind: "service", companyId: "co-in", supplierId: "s", deliverToId: "l", currency: "INR", fxRate: 1,
  paymentTerms: "", purpose: "", ownerId: "u", orderDate: "2026-12-01", lines: [line()], charges: { freight: 0, insurance: 0, duty: 0, other: 0 }, notes: "", history: [], ...over,
});
const day = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return localToday(d);
};

describe("confirmDone boundaries (R4)", () => {
  it("confirming exactly the remaining 3 goes straight to Done", () => {
    const out = confirmDone(order(), [{ lineId: "l1", qty: 3 }], sourcing, AT);
    expect(out.status).toBe("received");
    expect(out.lines[0]!.receivedQty).toBe(3);
    expect(out.history[0]!.text).toBe("Confirmed done: 3 of 3 on line 1");
  });
  it("after 2 done, the remaining 1 is allowed and 1.01 is refused with the running total", () => {
    const a = confirmDone(order(), [{ lineId: "l1", qty: 2 }], sourcing, AT);
    expect(() => confirmDone(a, [{ lineId: "l1", qty: 1.01 }], sourcing, AT)).toThrow("Line 1: 3.01 done is more than the 3 ordered.");
    expect(confirmDone(a, [{ lineId: "l1", qty: 1 }], sourcing, AT).status).toBe("received");
  });
  it("adds fractions with round2, so 0.1 then 0.2 is 0.3 and 1.5 + 1.5 is Done", () => {
    const a = confirmDone(order(), [{ lineId: "l1", qty: 0.1 }], sourcing, AT);
    expect(confirmDone(a, [{ lineId: "l1", qty: 0.2 }], sourcing, AT).lines[0]!.receivedQty).toBe(0.3);
    const b = confirmDone(confirmDone(order(), [{ lineId: "l1", qty: 1.5 }], sourcing, AT), [{ lineId: "l1", qty: 1.5 }], sourcing, AT);
    expect(b.status).toBe("received");
  });
  it("a 0 next to a real quantity is ignored, and the untouched line keeps the order partly done", () => {
    const p = order({ lines: [line(), line({ id: "l2", qty: 5 })] });
    const out = confirmDone(p, [{ lineId: "l1", qty: 3 }, { lineId: "l2", qty: 0 }], sourcing, AT);
    expect(out.status).toBe("partly-received");
    expect(out.lines[1]!.receivedQty).toBe(0);
    expect(out.history[0]!.text).toBe("Confirmed done: 3 of 3 on line 1");
  });
  it("a negative quantity is refused even next to a positive one, and nothing changes", () => {
    const p = order({ lines: [line(), line({ id: "l2", qty: 5 })] });
    expect(() => confirmDone(p, [{ lineId: "l1", qty: 1 }, { lineId: "l2", qty: -1 }], sourcing, AT)).toThrow("A quantity cannot be negative.");
    expect(p.lines.map((l) => l.receivedQty)).toEqual([0, 0]);
  });
  it("an over-count on line 2 names line 2", () => {
    const p = order({ lines: [line(), line({ id: "l2", qty: 5 })] });
    expect(() => confirmDone(p, [{ lineId: "l1", qty: 1 }, { lineId: "l2", qty: 6 }], sourcing, AT)).toThrow("Line 2: 6 done is more than the 5 ordered.");
  });
  it.each([
    ["pending-approval", "Waiting for approval"],
    ["closed", "Closed"],
    ["cancelled", "Cancelled"],
  ] as const)("refuses a %s service order with its label", (status, label) => {
    expect(() => confirmDone(order({ status }), [{ lineId: "l1", qty: 1 }], sourcing, AT)).toThrow(`PO-IN-000201 is ${label}, so nothing can be confirmed as done.`);
  });
  it("refuses a job-work order and an order without a kind", () => {
    expect(() => confirmDone(order({ kind: "job-work" }), [{ lineId: "l1", qty: 1 }], sourcing, AT)).toThrow("Only a service order is confirmed as done.");
    expect(() => confirmDone(order({ kind: undefined }), [{ lineId: "l1", qty: 1 }], sourcing, AT)).toThrow("Only a service order is confirmed as done.");
  });
  it("checks kind before status before permission", () => {
    expect(() => confirmDone(order({ kind: "goods", status: "draft" }), [{ lineId: "l1", qty: 1 }], who("auditor"), AT)).toThrow("Only a service order is confirmed as done.");
    expect(() => confirmDone(order({ status: "draft" }), [{ lineId: "l1", qty: 1 }], who("auditor"), AT)).toThrow("PO-IN-000201 is Draft, so nothing can be confirmed as done.");
  });
  it("puts the newest history first, by the user's name, and drops a blank note", () => {
    const old = { at: "2026-12-01T00:00:00.000Z", by: "x", text: "PO-IN-000201 sent" };
    const out = confirmDone(order({ history: [old] }), [{ lineId: "l1", qty: 1 }], { id: "u1", name: "Priya", role: "sourcing" }, AT, "   ");
    expect(out.history).toEqual([{ at: AT, by: "Priya", text: "Confirmed done: 1 of 3 on line 1" }, old]);
  });
});

describe("service lifecycle edges (R3)", () => {
  it("canReceive is false for a service in every status, and goods keep their four receivable statuses", () => {
    for (const status of PO_STATUSES) expect(canReceive({ kind: "service", status }), status).toBe(false);
    const goods = PO_STATUSES.filter((status) => canReceive({ kind: "goods", status }));
    expect([...goods].sort()).toEqual(["confirmed", "in-production", "partly-received", "shipped"]);
    expect(PO_STATUSES.filter((status) => canReceive({ status }))).toEqual(goods);
  });
  it("a sent service only cancels: no confirm, ship or production step, for any role", () => {
    expect(nextStatuses({ kind: "service", status: "sent" })).toEqual(["cancelled"]);
    for (const to of ["confirmed", "in-production", "shipped", "materials-issued", "received"] as const) expect(canTransition(order(), to, who("founder")), to).toBe(false);
    expect(canTransition(order(), "cancelled", sourcing)).toBe(true);
    expect(nextStatuses({ kind: "service", status: "draft" })).toEqual(["sent", "pending-approval", "cancelled"]);
  });
  it("attentionKind: due today or tomorrow is null, due yesterday is late (dueDate < today)", () => {
    const today = localToday();
    const part = (due: string) => order({ status: "partly-received", lines: [line({ receivedQty: 1, dueDate: due })] });
    expect(attentionKind(part(day(1)), today)).toBeNull();
    expect(attentionKind(part(today), today)).toBeNull();
    expect(attentionKind(part(day(-1)), today)).toBe("late");
    expect(attentionKind(order({ lines: [line({ dueDate: day(-1) })] }), today)).toBe("late");
  });
  it("attentionKind never says short or over for a service, where goods would", () => {
    const today = localToday();
    const over = (kind: PurchaseOrder["kind"]) => order({ kind, status: "received", lines: [line({ receivedQty: 3.3, tolerancePct: 10, dueDate: day(5) })] });
    expect(attentionKind(over("goods"), today)).toBe("over");
    expect(attentionKind(over("service"), today)).toBeNull();
    const short = (kind: PurchaseOrder["kind"]) => order({ kind, status: "partly-received", lines: [line({ receivedQty: 1, dueDate: day(5) })] });
    expect(attentionKind(short("goods"), today)).toBe("short");
    expect(attentionKind(short("service"), today)).toBeNull();
  });
});

describe("accounts (AC 1, 2)", () => {
  it.each(["641", "64100", "64a0", "", " 6410", "6410\n"])("accountCode and expenseAccount refuse %j", (code) => {
    expect(PoLineSchema.safeParse(line({ accountCode: code })).success).toBe(false);
    const m = { id: "m", createdAt: "t", updatedAt: "t", kind: "service", code: "C", name: "N", uom: "pcs", expenseAccount: code };
    expect(MaterialSchema.safeParse(m).success).toBe(false);
  });
  it("serviceAccounts copies the service account over a stale one, leaves goods and unknown lines alone, and does not mutate", () => {
    const materialOf = (id: string) => ({ svc: { kind: "service" as const, name: "Packaging design", expenseAccount: "6410" }, fab: { kind: "fabric" as const, name: "Jersey", expenseAccount: undefined } })[id as "svc" | "fab"];
    const input = [line({ accountCode: "6420" }), line({ id: "l2", materialId: "fab", accountCode: undefined }), line({ id: "l3", materialId: "gone", accountCode: undefined })];
    const out = serviceAccounts(input, materialOf);
    expect(out.map((l) => l.accountCode)).toEqual(["6410", undefined, undefined]);
    expect(out[1]).toBe(input[1]);
    expect(input[0]!.accountCode).toBe("6420");
    expect(serviceAccounts([], materialOf)).toEqual([]);
  });
});

/* Main session ruling: a service material is never a suggested buy and never a production need. */
const t = "2026-06-01T00:00:00.000Z";
const LOC = "loc-bhiwandi";
const mat = (o: Partial<Material> & { id: string }): Material => ({ createdAt: t, updatedAt: t, kind: "fabric", code: o.id.toUpperCase(), name: o.id, uom: "kg", ...o });
const svc = mat({ id: "mat-svc-courier", kind: "service", uom: "pcs", expenseAccount: "6420", preferredSupplierId: "sup-a" });
const jer = mat({ id: "mat-jer", preferredSupplierId: "sup-a" });

describe("services are never bought as stock (ruling 2)", () => {
  const base = (o: Partial<SuggestBuysInput> = {}): SuggestBuysInput => ({
    levels: [], materials: [svc, jer], suppliers: [{ id: "sup-a" }], ledger: [], pos: [], orders: [], priceLists: [], today: "2026-06-15", ownerOf: () => "co-in", ...o,
  });
  it("a service with a reorder level and nothing on hand is not suggested; a fabric with the same level is", () => {
    const out = suggestBuys(base({ levels: [{ materialId: svc.id, locationId: LOC, min: 10, max: 20 }, { materialId: jer.id, locationId: LOC, min: 10, max: 20 }] }));
    expect(out.map((b) => b.materialId)).toEqual([jer.id]);
  });
  it("a service named in production needs is not suggested; the fabric need is", () => {
    const needs = [{ materialId: svc.id, locationId: LOC, qty: 5, orders: ["PRD-000001"] }, { materialId: jer.id, locationId: LOC, qty: 5, orders: ["PRD-000001"] }];
    const out = suggestBuys(base({ needs }));
    expect(out.map((b) => b.materialId)).toEqual([jer.id]);
  });
  it("a service on a BOM and on the job-work components is never a production need", () => {
    const materials = [jer, svc];
    const pack = { id: "tp", bom: [{ materialId: jer.id, qtyPerGarment: 0.28, uom: "kg" }, { materialId: svc.id, qtyPerGarment: 1, uom: "pcs" }] };
    const prd = { number: "PRD-000001", poId: "po1", status: "planned", fabricBy: "enzi", colourCode: "ember", techPackId: "tp", sizeRatio: [{ size: "M", qty: 100 }] };
    const wo = { id: "po1", status: "sent", deliverToId: LOC, lines: [{ qty: 100 }], components: [{ materialId: jer.id, qtyPerUnit: 0.28, uom: "kg" }, { materialId: svc.id, qtyPerUnit: 1, uom: "pcs" }], issues: [] };
    const r = productionNeeds({ orders: [prd], pos: [wo], techPacks: [pack], materials } as never);
    expect(r.needs.map((n) => n.materialId)).toEqual([jer.id]);
    expect(r.problems).toEqual([]);
    expect(suggestBuys({ levels: [], materials, suppliers: [{ id: "sup-a" }], ledger: [], pos: [], orders: [], priceLists: [], today: "2026-06-15", ownerOf: () => "co-in", needs: r.needs }).some((b) => b.materialId === svc.id)).toBe(false);
  });
});
