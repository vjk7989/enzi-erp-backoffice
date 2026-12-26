import { describe, expect, it } from "vitest";

import type { ApprovalRule } from "./approvals";
import { AmendmentSchema, CHANGE_REASONS, PO_STATUSES, changeOrder, changeProblem, poTotals, type Actor, type PoLine, type PurchaseOrder } from "./purchase-order";

/* Edge cases for E34.3 (R4, R5): a reason on every change after draft, and due dates on record without a new approval. */

const AT = "2026-12-10T10:00:00.000Z";
const RULES: ApprovalRule[] = [{ id: "r", createdAt: "t", updatedAt: "t", document: "po", name: "r", minValueInr: 200000, levels: ["founder"], active: true }];
const aditi: Actor = { id: "u-aditi", name: "Aditi", role: "sourcing" };
const WHY = { reason: "supplier-asked" } as const;

const line = (over: Partial<PoLine> = {}): PoLine => ({ id: "l1", materialId: "m", qty: 1000, uom: "m", rate: 100, taxPct: 0, tolerancePct: 5, dueDate: "2026-12-12", receivedQty: 0, invoicedQty: 0, ...over });
const po = (over: Partial<PurchaseOrder> = {}): PurchaseOrder => ({
  id: "po1", createdAt: "t", updatedAt: "t", number: "PO-1", status: "sent", companyId: "co-in", supplierId: "s", deliverToId: "l", currency: "INR", fxRate: 1,
  paymentTerms: "", purpose: "", ownerId: "u", orderDate: "2026-12-01", lines: [line()], charges: { freight: 0, insurance: 0, duty: 0, other: 0 }, notes: "",
  history: [{ at: "t0", by: "Aditi", text: "Created the order" }], ...over,
});
const change = (p: PurchaseOrder, edited: Parameters<typeof changeOrder>[1], why: Parameters<typeof changeOrder>[2] = WHY, overBudget?: string) =>
  changeOrder(p, edited, why, aditi, AT, RULES, undefined, overBudget);
const logged = (p: PurchaseOrder) => p.amendments?.map((a) => [a.version, a.field, a.from, a.to, a.reason, a.note]);

describe("edge: when a reason is needed", () => {
  it.each(PO_STATUSES.filter((s) => s !== "draft"))("a change on %s without a reason is refused and leaves the order as it was", (status) => {
    const p = po({ status });
    const before = structuredClone(p);
    for (const why of [undefined, {}, { note: "They rang" }]) {
      expect(() => changeOrder(p, { lines: [line({ qty: 900 })] }, why, aditi, AT, RULES)).toThrow("Choose a reason");
    }
    expect(p).toEqual(before);
  });

  it("a draft needs none, and a reason given anyway is not recorded", () => {
    const d = change(po({ status: "draft" }), { lines: [line({ rate: 900, dueDate: "2027-01-01" })] }, WHY);
    expect(d).toMatchObject({ status: "draft", lines: [{ rate: 900, dueDate: "2027-01-01" }] });
    expect(d.revision).toBeUndefined();
    expect(d.amendments).toBeUndefined();
    expect(d.history[0].text).toBe("Changed the order");
  });

  it("only Other needs a note, and a blank one is no note", () => {
    for (const reason of CHANGE_REASONS.filter((r) => r !== "other")) expect(changeProblem({ reason, note: " " })).toBeNull();
    for (const note of [undefined, "", " \n\t "]) expect(changeProblem({ reason: "other", note })).toBe("Add a note when the reason is Other");
    expect(changeProblem({ reason: "other", note: "x" })).toBeNull();
  });

  it("saving with nothing changed still needs a reason; it goes in the history and records no amendment", () => {
    const p = po();
    expect(() => changeOrder(p, { lines: p.lines }, undefined, aditi, AT, RULES)).toThrow("Choose a reason");
    const same = change(p, { lines: p.lines });
    expect(same.status).toBe("sent");
    expect(same.revision).toBeUndefined();
    expect(same.amendments).toBeUndefined();
    expect(same.history.map((h) => h.text)).toEqual(["Changed the order: Supplier asked", "Created the order"]);
  });
});

describe("edge: what the reason is written on", () => {
  it("several lines changed at once share the reason and trimmed note; an older amendment without one stays as stored", () => {
    const old = { version: 1, at: "t1", by: "Sujith", field: "Line 1 rate", from: "90", to: "100" };
    const p = po({ revision: 1, amendments: [old], lines: [line(), line({ id: "l2", qty: 10 })] });
    const next = change(p, { lines: [line({ qty: 900 }), line({ id: "l2", qty: 10, dueDate: "2026-12-20" })] }, { reason: "other", note: "  Short of yarn " });
    expect(logged(next)).toEqual([
      [2, "Line 1 quantity", "1000", "900", "other", "Short of yarn"],
      [2, "Line 2 due date", "2026-12-12", "2026-12-20", "other", "Short of yarn"],
      [1, "Line 1 rate", "90", "100", undefined, undefined],
    ]);
    expect(next.amendments![2]).toEqual(old);
    expect(AmendmentSchema.parse(old)).toEqual(old);
    expect(next.history.map((h) => h.text)).toEqual(["Changed the order (revision 2): Other (Short of yarn)", "Created the order"]);
  });

  it("a second change keeps the first one's reason, in the amendments and the history", () => {
    const one = change(po(), { lines: [line({ qty: 900 })] }, { reason: "need-changed" });
    const two = change(one, { lines: [line({ qty: 900, dueDate: "2026-12-11" })] }, { reason: "date-moved" });
    expect(two.amendments?.map((a) => [a.version, a.reason])).toEqual([[2, "date-moved"], [1, "need-changed"]]);
    expect(two.history.map((h) => h.text)).toEqual(["Changed the order (revision 2): Date moved", "Changed the order (revision 1): Our need changed", "Created the order"]);
  });

  it.each([
    ["added", [line()], [line(), line({ id: "l2", qty: 1 })]],
    ["removed", [line(), line({ id: "l2", qty: 1 })], [line()]],
  ])("a line %s raises the revision and keeps the reason in the history", (_n, lines, edited) => {
    const next = change(po({ lines }), { lines: edited }, { reason: "correction" });
    expect(next).toMatchObject({ status: "sent", revision: 1, lines: edited });
    expect(next.amendments).toBeUndefined();
    expect(next.history[0].text).toBe("Changed the order (revision 1): Correcting a mistake");
  });

  it("a service order follows the same rule", () => {
    const p = po({ kind: "service", lines: [line({ accountCode: "6410" })] });
    const edited = { lines: [line({ accountCode: "6410", dueDate: "2026-12-20" })] };
    expect(() => changeOrder(p, edited, undefined, aditi, AT, RULES)).toThrow("Choose a reason");
    const next = change(p, edited);
    expect(next).toMatchObject({ kind: "service", status: "sent" });
    expect(logged(next)).toEqual([[1, "Line 1 due date", "2026-12-12", "2026-12-20", "supplier-asked", undefined]]);
  });
});

describe("edge: due dates and approval", () => {
  const big = (approvedTotalInr?: number) => po({ lines: [line({ rate: 300 })], approvedTotalInr }); // 3,00,000: over the rule

  it.each([undefined, 300000, 299999])("a due date alone never asks again (last approved total %s, order 3,00,000)", (approved) => {
    const p = big(approved);
    expect(poTotals(p).totalInr).toBe(300000);
    const next = change(p, { lines: [line({ rate: 300, dueDate: "2026-12-20" })] }, WHY, "Over budget");
    expect(next.status).toBe("sent");
    expect(next.approval).toBeUndefined();
    expect(next.revision).toBe(1);
    expect(next.history.map((h) => h.text)).toEqual(["Changed the order (revision 1): Supplier asked", "Created the order"]);
  });

  it("a due date with a dearer rate goes for approval, with the reason in the history for the approver", () => {
    const next = change(big(300000), { lines: [line({ rate: 301, dueDate: "2026-12-20" })] }, { reason: "price-agreed" }, "Over budget");
    expect(next.status).toBe("pending-approval");
    expect(next.approval?.revision).toBe(1);
    expect(logged(next)).toEqual([
      [1, "Line 1 rate", "300", "301", "price-agreed", undefined],
      [1, "Line 1 due date", "2026-12-12", "2026-12-20", "price-agreed", undefined],
    ]);
    expect(next.history.map((h) => h.text)).toEqual(["Sent for approval (founder)", "Over budget", "Changed the order (revision 1): New price agreed", "Created the order"]);
  });

  it("a due date with a cheaper rate stays sent", () => {
    expect(change(big(300000), { lines: [line({ rate: 299, dueDate: "2026-12-20" })] })).toMatchObject({ status: "sent", revision: 1 });
  });
});
