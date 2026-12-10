import type { ApprovalState } from "@enzi/domain/procurement/approvals";
import type { PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import { describe, expect, it } from "vitest";

import { buildAttention, itemsFor, type AttentionData, type Person } from "./engine";

const TODAY = "2026-12-10";
const founder: Person = { id: "u-f", name: "Sujith", role: "founder" };
const aditi: Person = { id: "u-a", name: "Aditi", role: "sourcing" };
const farah: Person = { id: "u-fa", name: "Farah", role: "finance" };
const users = [founder, aditi, farah];

const approval = (done: number): ApprovalState => ({
  levels: [
    { role: "founder", status: done > 0 ? "approved" : "pending" },
    { role: "finance", status: "pending" },
  ],
  outcome: "pending",
  submittedBy: "u-a",
  submittedAt: "2026-12-09T10:00:00.000Z",
  revision: 0,
  history: [],
});
const po = (done: number, status: PurchaseOrder["status"] = "pending-approval"): PurchaseOrder =>
  ({
    id: "po1", createdAt: "t", updatedAt: "t", number: "PO-IN-000220", status, companyId: "co-in", supplierId: "s1", deliverToId: "l1", currency: "INR", fxRate: 1,
    paymentTerms: "", purpose: "Zips", ownerId: "u-a", orderDate: "2026-12-01",
    lines: [{ id: "l1", materialId: "m1", qty: 30000, uom: "pcs", rate: 32, taxPct: 12, tolerancePct: 5, dueDate: "2027-01-07", receivedQty: 0, invoicedQty: 0 }],
    charges: { freight: 0, insurance: 0, duty: 0, other: 0 }, notes: "", history: [], approval: approval(done),
  }) as PurchaseOrder;
const data = (pos: PurchaseOrder[]): AttentionData => ({ pos, rfqs: [], samples: [], requisitions: [], contractItems: [], users, supplierName: () => "Metro Trims", materialName: () => "Zip" });
const approvals = (pos: PurchaseOrder[], user: Person) => buildAttention(data(pos), user, TODAY).filter((i) => i.kind === "approval-waiting");

describe("Waiting for your approval", () => {
  it("level 1 is the founder's: 'your approval' for them, with a link to the order", () => {
    const [item] = approvals([po(0)], founder);
    expect(item.title).toBe("Waiting for your approval: PO-IN-000220 ₹10,75,200");
    expect(item.actions[0].href).toBe("/buying/purchase-orders/view?id=po1");
    expect(item.ownerId).toBe("u-f");
  });
  it("level 2 belongs to finance, and shows as theirs only to them", () => {
    expect(approvals([po(1)], farah)[0].title).toContain("Waiting for your approval");
    expect(approvals([po(1)], farah)[0].ownerId).toBe("u-fa");
    expect(approvals([po(1)], founder)[0].title).toBe("Waiting for finance approval: PO-IN-000220 ₹10,75,200");
  });
  it("is on the list of the level's person, and not on sourcing's", () => {
    const items = approvals([po(1)], aditi);
    expect(itemsFor(items, aditi)).toEqual([]);
    expect(itemsFor(items, farah)).toHaveLength(1);
  });
  it("an order that is not waiting, or has no approval, gives no item", () => {
    expect(approvals([po(0, "sent")], founder)).toEqual([]);
    expect(approvals([{ ...po(0), approval: undefined }], founder)).toEqual([]);
    expect(approvals([{ ...po(0), approval: { ...approval(0), outcome: "rejected" } }], founder)).toEqual([]);
  });
});
