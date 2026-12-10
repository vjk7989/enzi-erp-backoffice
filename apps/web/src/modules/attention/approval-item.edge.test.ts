import type { ApprovalState } from "@enzi/domain/procurement/approvals";
import type { PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import { describe, expect, it } from "vitest";

import { buildAttention, itemsFor, type AttentionData, type Person } from "./engine";

/* Edge cases for SB1.1: "Waiting for your approval" items per user. */

const TODAY = "2026-12-10";
const founder: Person = { id: "u-f", name: "Sujith", role: "founder" };
const aditi: Person = { id: "u-a", name: "Aditi", role: "sourcing" };
const farah: Person = { id: "u-fa", name: "Farah", role: "finance" };
const farah2: Person = { id: "u-fb", name: "Second finance", role: "finance" };
const anil: Person = { id: "u-an", name: "Anil", role: "auditor" };
const meera: Person = { id: "u-m", name: "Meera", role: "qc" };
const users = [founder, aditi, farah, farah2, anil, meera];

const state = (levels: ApprovalState["levels"], outcome: ApprovalState["outcome"] = "pending"): ApprovalState => ({
  levels,
  outcome,
  submittedBy: aditi.id,
  submittedAt: "2026-12-09T10:00:00.000Z",
  revision: 0,
  history: [],
});
const P = (role: ApprovalState["levels"][number]["role"], status: ApprovalState["levels"][number]["status"] = "pending") => ({ role, status });
const po = (id: string, approval: ApprovalState | undefined, over: Partial<PurchaseOrder> = {}): PurchaseOrder =>
  ({
    id, createdAt: "t", updatedAt: "t", number: id.toUpperCase(), status: "pending-approval", companyId: "co-in", supplierId: "s1", deliverToId: "l1", currency: "INR", fxRate: 1,
    paymentTerms: "", purpose: "Zips", ownerId: aditi.id, orderDate: "2026-12-01",
    lines: [{ id: "l1", materialId: "m1", qty: 1, uom: "pcs", rate: 250000, taxPct: 0, tolerancePct: 5, dueDate: "2027-01-07", receivedQty: 0, invoicedQty: 0 }],
    charges: { freight: 0, insurance: 0, duty: 0, other: 0 }, notes: "", history: [], approval, ...over,
  }) as PurchaseOrder;
const data = (pos: PurchaseOrder[], u: Person[] = users): AttentionData => ({ pos, rfqs: [], samples: [], requisitions: [], contractItems: [], users: u, supplierName: () => "Metro", materialName: () => "Zip" });
const approvals = (pos: PurchaseOrder[], user: Person, u?: Person[]) => buildAttention(data(pos, u), user, TODAY).filter((i) => i.kind === "approval-waiting");
const mineOnList = (pos: PurchaseOrder[], user: Person) => itemsFor(approvals(pos, user), user);

const atFounder = po("po-a", state([P("founder")]));
const atFinance = po("po-b", state([P("founder", "approved"), P("finance")]));

describe("edge: who sees an approval item, and how it reads", () => {
  it("the founder sees every waiting order on their list, 'your' only where the level is theirs", () => {
    const items = mineOnList([atFounder, atFinance], founder);
    expect(items).toHaveLength(2);
    expect(items.find((i) => i.recordId === "po-a")!.title).toBe("Waiting for your approval: PO-A ₹2,50,000");
    expect(items.find((i) => i.recordId === "po-b")!.title).toBe("Waiting for finance approval: PO-B ₹2,50,000");
  });

  it("finance's list holds only the finance-level order, as 'your approval'", () => {
    const items = mineOnList([atFounder, atFinance], farah);
    expect(items.map((i) => i.recordId)).toEqual(["po-b"]);
    expect(items[0].title).toMatch(/^Waiting for your approval: /);
  });

  it("sourcing, qc and the submitter get nothing on their list", () => {
    for (const u of [aditi, meera]) expect(mineOnList([atFounder, atFinance], u)).toEqual([]);
  });

  it("the auditor sees everything but never 'your approval' (cannot approve)", () => {
    const items = mineOnList([atFounder, atFinance], anil);
    expect(items).toHaveLength(2);
    for (const i of items) expect(i.title).not.toMatch(/your approval/);
  });

  it("the owner is the FIRST user with the level's role; a second finance user can approve but it is not on their list", () => {
    const [item] = approvals([atFinance], farah2);
    expect(item.ownerId).toBe(farah.id);
    expect(item.title).toMatch(/^Waiting for your approval/);
    expect(itemsFor([item], farah2)).toEqual([]);
  });

  it("a level whose role cannot approve (sourcing) never reads 'your approval', even for that role", () => {
    const stuck = po("po-c", state([P("sourcing")]));
    const [item] = approvals([stuck], aditi);
    expect(item.title).toBe("Waiting for sourcing approval: PO-C ₹2,50,000");
    expect(item.actions[0].label).toBe("Open the order");
  });

  it("no user holds the level's role: the item has no owner and is only on the founder's list", () => {
    const [item] = approvals([atFinance], founder, [founder, aditi]);
    expect(item.ownerId).toBe("");
    expect(itemsFor([item], founder)).toHaveLength(1);
    expect(itemsFor([item], aditi)).toEqual([]);
  });

  it("the value shown is the rupee total of a foreign-currency order", () => {
    const usd = po("po-d", state([P("founder")]), { currency: "USD", fxRate: 83.6, lines: [{ ...atFounder.lines[0], rate: 3000 }] });
    expect(approvals([usd], founder)[0].title).toBe("Waiting for your approval: PO-D ₹2,50,800");
  });

  it("the item id follows the level, so approving level 1 gives a new item for level 2", () => {
    expect(approvals([atFounder], founder)[0].id).toBe("approval-po-a-0");
    expect(approvals([atFinance], founder)[0].id).toBe("approval-po-b-1");
  });

  it.each([
    ["cancelled with a stale pending round", po("po-x", state([P("founder")]), { status: "cancelled" })],
    ["back in draft after a reject", po("po-x", state([P("founder", "rejected")], "rejected"), { status: "draft" })],
    ["sent after the last approval", po("po-x", state([P("founder", "approved")], "approved"), { status: "sent" })],
    ["withdrawn", po("po-x", state([P("founder")], "withdrawn"), { status: "draft" })],
    ["pending status but every level decided", po("po-x", state([P("founder", "approved")]))],
  ])("no item when the order is %s", (_n, order) => {
    expect(approvals([order], founder)).toEqual([]);
  });
});
