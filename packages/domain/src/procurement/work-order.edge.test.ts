import { describe, expect, it } from "vitest";
import type { ApprovalRule } from "./approvals";
import {
  PO_LIFECYCLE,
  PO_STATUSES,
  PO_STATUS_LABELS,
  PurchaseOrderSchema,
  amendOrder,
  applyTransition,
  approvalDocument,
  attentionKind,
  canReceive,
  canTransition,
  cancelOrder,
  decideApproval,
  isCommitted,
  isJobWork,
  isLate,
  nextStatuses,
  poLifecycle,
  poRequiredLevels,
  poStatusLabel,
  poTotals,
  submitOrSend,
  type Actor,
  type PoLine,
  type PoStatus,
  type PurchaseOrder,
} from "./purchase-order";
import { postReceipt, receiptLinesFromPo, type Receipt } from "./receipt";
import { policy } from "../policy";
import { canIssueMaterials, issuedQty, issueMaterials, maxIssuable, requiredQty, toIssueQty } from "./work-order";

/* Edge cases for SB2.1: work orders (job-work POs). */

const AT = "2026-12-10T10:00:00.000Z";
const LATER = "2026-12-11T10:00:00.000Z";
const who = (role: Actor["role"]): Actor => ({ id: `u-${role}`, name: role, role });
const warehouse = who("warehouse");
const founder = who("founder");
const sourcing = who("sourcing");
const charges0 = { freight: 0, insurance: 0, duty: 0, other: 0 };
const line = (over: Partial<PoLine> = {}): PoLine => ({ id: "l1", materialId: "gar", qty: 1000, uom: "pcs", rate: 50, taxPct: 0, tolerancePct: 5, dueDate: "2026-12-30", receivedQty: 0, invoicedQty: 0, ...over });
const wo = (over: Partial<PurchaseOrder> = {}): PurchaseOrder => ({
  id: "wo1", createdAt: "t", updatedAt: "t", number: "PO-IN-1", status: "sent", kind: "job-work", companyId: "co-in", supplierId: "sup-kavya", deliverToId: "loc", currency: "INR", fxRate: 1,
  paymentTerms: "", purpose: "", ownerId: "u", orderDate: "2026-12-01", lines: [line()], charges: charges0, notes: "", history: [],
  components: [
    { materialId: "fab", qtyPerUnit: 0.25, uom: "kg" },
    { materialId: "lbl", qtyPerUnit: 1, uom: "pcs" },
  ],
  ...over,
});
const goods = (over: Partial<PurchaseOrder> = {}): PurchaseOrder => {
  const { kind: _k, components: _c, ...rest } = wo();
  return { ...rest, lines: [line({ materialId: "m", uom: "m" })], ...over };
};
const rule = (over: Partial<ApprovalRule>): ApprovalRule => ({ id: "r", createdAt: "t", updatedAt: "t", document: "work-order", name: "r", minValueInr: 100000, levels: ["founder"], active: true, ...over });
/** The seeded demo rules (apps/web/src/data/seed/buying/approval-rules.json), as the engine sees them. */
const SEED_RULES: ApprovalRule[] = [
  rule({ id: "rule-po-200000", document: "po", minValueInr: 200000, levels: ["founder"] }),
  rule({ id: "rule-po-1000000", document: "po", minValueInr: 1000000, levels: ["founder", "finance"] }),
  rule({ id: "rule-template", document: "template", minValueInr: 0, levels: ["founder"] }),
  rule({ id: "rule-wo-100000", document: "work-order", minValueInr: 100000, levels: ["founder"] }),
];
const fab = (po: PurchaseOrder) => po.components!.find((c) => c.materialId === "fab")!;
const parses = (po: PurchaseOrder) => PurchaseOrderSchema.safeParse(po).success;

/* ---------------- required quantity ---------------- */

describe("edge: required quantity with decimals and units", () => {
  it("rounds per-unit decimals to the paisa: 0.333 kg × 10 = 3.33", () => {
    const p = wo({ lines: [line({ qty: 10 })], components: [{ materialId: "fab", qtyPerUnit: 0.333, uom: "kg" }] });
    expect(requiredQty(p, fab(p))).toBe(3.33);
  });
  it("binary noise does not leak: 0.1 m × 3 = 0.3, 0.07 kg × 100 = 7", () => {
    expect(requiredQty(wo({ lines: [line({ qty: 3 })] }), { qtyPerUnit: 0.1 })).toBe(0.3);
    expect(requiredQty(wo({ lines: [line({ qty: 100 })] }), { qtyPerUnit: 0.07 })).toBe(7);
  });
  it("sums every line's quantity, whatever the line's unit", () => {
    const p = wo({ lines: [line({ qty: 600 }), line({ id: "l2", qty: 400.5 })] });
    expect(requiredQty(p, { qtyPerUnit: 2 })).toBe(2001);
  });
  it("each component keeps its own unit; the unit does not change the arithmetic", () => {
    const p = wo({
      lines: [line({ qty: 120 })],
      components: [
        { materialId: "a", qtyPerUnit: 1.2, uom: "m" },
        { materialId: "b", qtyPerUnit: 0.18, uom: "kg" },
        { materialId: "c", qtyPerUnit: 0.01, uom: "roll" },
        { materialId: "d", qtyPerUnit: 2, uom: "pcs" },
      ],
    });
    expect(p.components!.map((c) => requiredQty(p, c))).toEqual([144, 21.6, 1.2, 240]);
    expect(parses(p)).toBe(true);
  });
  it("an order with no lines needs nothing, so nothing can be issued", () => {
    const p = wo({ lines: [] });
    expect(requiredQty(p, fab(p))).toBe(0);
    expect(maxIssuable(p, fab(p))).toBe(0);
    expect(() => issueMaterials(p, [{ materialId: "fab", qty: 0.01 }], warehouse, AT)).toThrow(/5%/);
  });
  it("records what the code does: required uses the ordered quantity, not ordered minus cancelled", () => {
    const p = wo({ lines: [line({ qty: 1000, cancelledQty: 400 })] });
    expect(requiredQty(p, fab(p))).toBe(250);
  });
  it("a per-unit quantity of zero or below is refused by the schema", () => {
    expect(parses(wo({ components: [{ materialId: "fab", qtyPerUnit: -0.1, uom: "kg" }] }))).toBe(false);
    expect(parses(wo({ components: [{ materialId: "", qtyPerUnit: 1, uom: "kg" }] }))).toBe(false);
    expect(parses(wo({ components: [{ materialId: "fab", qtyPerUnit: 1, uom: "litre" as never }] }))).toBe(false);
  });
});

/* ---------------- issue limits ---------------- */

describe("edge: the 5% over-issue limit", () => {
  // 0.25 kg × 1000 = 250 kg; +5% = 262.5 kg.
  it("is 5%", () => expect(policy("buying.overIssuePct")).toBe(5));

  it("exactly required + 5% in one issue is accepted", () => {
    const p = issueMaterials(wo(), [{ materialId: "fab", qty: 262.5 }], warehouse, AT);
    expect(issuedQty(p, "fab")).toBe(262.5);
    expect(toIssueQty(p, fab(p))).toBe(0);
  });

  it("0.01 over required + 5% is refused, and the order is not changed", () => {
    const before = wo();
    const snapshot = JSON.stringify(before);
    expect(() => issueMaterials(before, [{ materialId: "fab", qty: 262.51 }], warehouse, AT)).toThrow(/more than the 5% allowed/);
    expect(JSON.stringify(before)).toBe(snapshot);
  });

  it("the limit is floored to 2 decimals, never rounded up (required 1.05 → limit 1.10, not 1.11)", () => {
    const p = wo({ lines: [line({ qty: 7 })], components: [{ materialId: "fab", qtyPerUnit: 0.15, uom: "kg" }] });
    expect(requiredQty(p, fab(p))).toBe(1.05);
    expect(maxIssuable(p, fab(p))).toBe(1.1);
    expect(issueMaterials(p, [{ materialId: "fab", qty: 1.1 }], warehouse, AT).issues).toHaveLength(1);
    expect(() => issueMaterials(p, [{ materialId: "fab", qty: 1.11 }], warehouse, AT)).toThrow();
  });

  it("several partial issues add up to exactly the limit; one more 0.01 is refused", () => {
    let p = wo();
    for (const qty of [100, 0.1, 0.2, 62.2, 100]) p = issueMaterials(p, [{ materialId: "fab", qty }], warehouse, AT);
    expect(issuedQty(p, "fab")).toBe(262.5);
    expect(p.issues).toHaveLength(5);
    expect(() => issueMaterials(p, [{ materialId: "fab", qty: 0.01 }], warehouse, AT)).toThrow(/5%/);
  });

  it("partials that reach required leave nothing to issue, but up to 5% more is still allowed", () => {
    let p = issueMaterials(wo(), [{ materialId: "fab", qty: 125 }], warehouse, AT);
    p = issueMaterials(p, [{ materialId: "fab", qty: 125 }], warehouse, LATER);
    expect(toIssueQty(p, fab(p))).toBe(0);
    expect(issueMaterials(p, [{ materialId: "fab", qty: 12.5 }], warehouse, LATER).issues).toHaveLength(3);
  });

  it("the limit is per material: labels at their limit do not block fabric", () => {
    const p = issueMaterials(wo(), [{ materialId: "lbl", qty: 1050 }], warehouse, AT);
    expect(() => issueMaterials(p, [{ materialId: "lbl", qty: 1 }], warehouse, AT)).toThrow();
    expect(issuedQty(issueMaterials(p, [{ materialId: "fab", qty: 10 }], warehouse, AT), "fab")).toBe(10);
  });

  it("one over-issued line refuses the whole issue; the good line is not half-recorded", () => {
    expect(() =>
      issueMaterials(wo(), [{ materialId: "lbl", qty: 10 }, { materialId: "fab", qty: 300 }], warehouse, AT),
    ).toThrow(/5%/);
  });

  it("the same material twice in one issue is counted together against the limit", () => {
    // 200 + 200 = 400 kg against a 262.5 kg limit: each line alone fits, together they do not.
    expect(() =>
      issueMaterials(wo(), [{ materialId: "fab", qty: 200 }, { materialId: "fab", qty: 200 }], warehouse, AT),
    ).toThrow(/5%/);
  });

  it("decimal partials do not drift: 0.1 issued 3 times is 0.3 exactly", () => {
    const p = wo({ lines: [line({ qty: 1 })], components: [{ materialId: "fab", qtyPerUnit: 0.3, uom: "kg" }] });
    let q = p;
    for (let i = 0; i < 3; i++) q = issueMaterials(q, [{ materialId: "fab", qty: 0.1 }], warehouse, AT);
    expect(issuedQty(q, "fab")).toBe(0.3);
    expect(toIssueQty(q, fab(q))).toBe(0);
  });

  it("an infinite quantity is refused", () => {
    expect(() => issueMaterials(wo(), [{ materialId: "fab", qty: Infinity }], warehouse, AT)).toThrow();
  });
});

/* ---------------- bad issues ---------------- */

describe("edge: zero, negative and unknown issues", () => {
  it.each([0, -1, -0.01, Number.NaN])("a lone quantity of %s is refused as nothing to issue", (qty) => {
    expect(() => issueMaterials(wo(), [{ materialId: "fab", qty }], warehouse, AT)).toThrow("Enter a quantity to issue");
  });
  it("no lines at all is refused", () => {
    expect(() => issueMaterials(wo(), [], warehouse, AT)).toThrow("Enter a quantity to issue");
  });
  it.each([0, -5, Number.NaN])("a %s line next to a good one refuses the whole issue; the order is unchanged", (qty) => {
    const before = wo();
    const snapshot = JSON.stringify(before);
    expect(() => issueMaterials(before, [{ materialId: "fab", qty: 10 }, { materialId: "lbl", qty }], warehouse, AT)).toThrow("Enter a quantity to issue");
    expect(JSON.stringify(before)).toBe(snapshot);
  });
  it("duplicate lines that together fit the limit are accepted and both kept", () => {
    const p = issueMaterials(wo(), [{ materialId: "fab", qty: 131.25 }, { materialId: "fab", qty: 131.25 }], warehouse, AT);
    expect(issuedQty(p, "fab")).toBe(262.5);
    expect(p.issues![0].lines).toHaveLength(2);
  });
  it("a material that is not a component is refused, even with a good line beside it", () => {
    expect(() => issueMaterials(wo(), [{ materialId: "gar", qty: 1 }], warehouse, AT)).toThrow("That material is not on this work order");
    expect(() => issueMaterials(wo(), [{ materialId: "fab", qty: 1 }, { materialId: "zzz", qty: 1 }], warehouse, AT)).toThrow(/not on this work order/);
  });
  it("a work order with no components cannot issue", () => {
    expect(canIssueMaterials(wo({ components: [] }), warehouse)).toBe(false);
    expect(canIssueMaterials(wo({ components: undefined }), warehouse)).toBe(false);
    expect(() => issueMaterials(wo({ components: [] }), [{ materialId: "fab", qty: 1 }], warehouse, AT)).toThrow(/Cannot issue/);
  });
  it("an issue that fails the schema (qty ≤ 0, no lines) cannot be stored", () => {
    expect(parses(wo({ issues: [{ id: "i", lines: [{ materialId: "fab", qty: 0 }], by: "b", at: AT }] }))).toBe(false);
    expect(parses(wo({ issues: [{ id: "i", lines: [], by: "b", at: AT }] }))).toBe(false);
    expect(parses(wo({ issues: [{ id: "", lines: [{ materialId: "fab", qty: 1 }], by: "b", at: AT }] }))).toBe(false);
  });
});

/* ---------------- what an issue records ---------------- */

describe("edge: the issue record", () => {
  it("is newest first, keeps earlier issues untouched, and gives each its own id", () => {
    const a = issueMaterials(wo(), [{ materialId: "fab", qty: 10 }], warehouse, AT);
    const b = issueMaterials(a, [{ materialId: "lbl", qty: 20 }, { materialId: "fab", qty: 5 }], sourcing, LATER, "second");
    expect(b.issues!.map((i) => i.at)).toEqual([LATER, AT]);
    expect(b.issues![1]).toEqual(a.issues![0]);
    expect(b.issues![0].id).not.toBe(b.issues![1].id);
    expect(b.issues![0]).toMatchObject({ by: "sourcing", note: "second", lines: [{ materialId: "lbl", qty: 20 }, { materialId: "fab", qty: 5 }] });
    expect(b.history[0]).toEqual({ at: LATER, by: "sourcing", text: "Issued materials (2 lines)" });
    expect(parses(b)).toBe(true);
  });
  it("a blank or spaces-only note is left out", () => {
    expect(issueMaterials(wo(), [{ materialId: "fab", qty: 1 }], warehouse, AT, "   ").issues![0]).not.toHaveProperty("note");
    expect(issueMaterials(wo(), [{ materialId: "fab", qty: 1 }], warehouse, AT).issues![0]).not.toHaveProperty("note");
  });
  it("does not change the order it was given", () => {
    const before = wo();
    const snapshot = JSON.stringify(before);
    issueMaterials(before, [{ materialId: "fab", qty: 1 }], warehouse, AT);
    expect(JSON.stringify(before)).toBe(snapshot);
  });
  it("only the first issue moves the status; later ones keep materials-issued, in progress or partly received", () => {
    const first = issueMaterials(wo(), [{ materialId: "fab", qty: 1 }], warehouse, AT);
    expect(first.status).toBe("materials-issued");
    for (const status of ["materials-issued", "in-production", "partly-received"] as PoStatus[]) {
      expect(issueMaterials({ ...first, status }, [{ materialId: "fab", qty: 1 }], warehouse, LATER).status).toBe(status);
    }
  });
  it("issuing touches neither lines nor totals (nothing goes to stock or to the money)", () => {
    const before = wo();
    const after = issueMaterials(before, [{ materialId: "fab", qty: 100 }], warehouse, AT);
    expect(after.lines).toEqual(before.lines);
    expect(poTotals(after)).toEqual(poTotals(before));
  });
});

/* ---------------- statuses that may issue ---------------- */

describe("edge: which statuses may issue", () => {
  const allowed: PoStatus[] = ["sent", "materials-issued", "in-production", "partly-received"];
  const refused = PO_STATUSES.filter((s) => !allowed.includes(s));

  it("the refused list covers draft, waiting for approval, cancelled, received and closed", () => {
    for (const s of ["draft", "pending-approval", "cancelled", "received", "closed"] as PoStatus[]) expect(refused).toContain(s);
  });
  it.each(allowed)("%s may issue", (status) => {
    expect(canIssueMaterials(wo({ status }), warehouse)).toBe(true);
    expect(issueMaterials(wo({ status }), [{ materialId: "fab", qty: 1 }], warehouse, AT).issues).toHaveLength(1);
  });
  it.each(refused)("%s is refused, with the order number in the message", (status) => {
    expect(canIssueMaterials(wo({ status }), warehouse)).toBe(false);
    expect(() => issueMaterials(wo({ status }), [{ materialId: "fab", qty: 1 }], warehouse, AT)).toThrow("Cannot issue materials for PO-IN-1");
  });
});

/* ---------------- who may issue ---------------- */

describe("edge: who may issue (receipt.post)", () => {
  it.each(["warehouse", "sourcing", "founder"] as const)("%s may issue", (role) => {
    expect(canIssueMaterials(wo(), who(role))).toBe(true);
  });
  it.each(["auditor", "designer", "qc", "finance", "store"] as const)("%s may not, and an attempt throws", (role) => {
    expect(canIssueMaterials(wo(), who(role))).toBe(false);
    expect(() => issueMaterials(wo(), [{ materialId: "fab", qty: 1 }], who(role), AT)).toThrow(/Cannot issue/);
  });
  it("no user at all may not", () => {
    expect(canIssueMaterials(wo(), null)).toBe(false);
    expect(canIssueMaterials(wo(), undefined)).toBe(false);
  });
});

/* ---------------- every transition for both kinds ---------------- */

describe("edge: every transition for both kinds", () => {
  const GOODS: Record<PoStatus, PoStatus[]> = {
    draft: ["sent", "pending-approval", "cancelled"],
    "pending-approval": ["cancelled"],
    sent: ["confirmed", "cancelled"],
    "materials-issued": [],
    confirmed: ["in-production", "shipped", "cancelled"],
    "in-production": ["shipped"],
    shipped: [],
    "partly-received": ["closed"],
    received: ["closed"],
    closed: [],
    cancelled: [],
  };
  const WORK: Record<PoStatus, PoStatus[]> = {
    draft: ["sent", "pending-approval", "cancelled"],
    "pending-approval": ["cancelled"],
    sent: ["cancelled"],
    "materials-issued": ["in-production", "cancelled"],
    confirmed: [],
    "in-production": [],
    shipped: [],
    "partly-received": ["closed"],
    received: ["closed"],
    closed: [],
    cancelled: [],
  };
  const pairs = PO_STATUSES.flatMap((from) => PO_STATUSES.map((to) => [from, to] as const));

  it.each(pairs)("goods %s → %s matches the goods table", (from, to) => {
    expect(canTransition(goods({ status: from }), to, founder)).toBe(GOODS[from].includes(to));
  });
  it.each(pairs)("work order %s → %s matches the work-order table", (from, to) => {
    expect(canTransition(wo({ status: from }), to, founder)).toBe(WORK[from].includes(to));
  });
  it("nextStatuses agrees with both tables", () => {
    for (const s of PO_STATUSES) {
      expect([...nextStatuses(goods({ status: s }))].sort()).toEqual([...GOODS[s]].sort());
      expect([...nextStatuses(wo({ status: s }))].sort()).toEqual([...WORK[s]].sort());
    }
  });
  it("no plain transition ever lands on materials-issued: only an issue does", () => {
    for (const s of PO_STATUSES) {
      expect(canTransition(wo({ status: s }), "materials-issued", founder)).toBe(false);
      expect(canTransition(goods({ status: s }), "materials-issued", founder)).toBe(false);
    }
  });
  it("a work order cannot skip the issue: released → in progress is refused", () => {
    expect(() => applyTransition(wo({ status: "sent" }), "in-production", founder, AT)).toThrow(/Cannot move PO-IN-1 from sent to in-production/);
  });
  it("roles without po.transition move nothing on a work order", () => {
    for (const role of ["warehouse", "auditor", "designer", "qc", "finance", "store"] as const) {
      expect(canTransition(wo({ status: "materials-issued" }), "in-production", who(role))).toBe(false);
    }
    expect(canTransition(wo({ status: "materials-issued" }), "in-production", sourcing)).toBe(true);
  });
  it("releasing a work order with no lines is refused", () => {
    expect(canTransition(wo({ status: "draft", lines: [] }), "sent", founder)).toBe(false);
  });
  it("Start work says Started work; the same move on a goods order still says Moved into production", () => {
    expect(applyTransition(wo({ status: "materials-issued" }), "in-production", founder, AT).history[0].text).toBe("Started work");
    expect(applyTransition(goods({ status: "confirmed" }), "in-production", founder, AT).history[0].text).toBe("Moved into production");
  });
});

/* ---------------- the full work-order path ---------------- */

const receipt = (po: PurchaseOrder, qty?: number): Receipt => ({
  id: "r1", createdAt: "t", updatedAt: "t", number: "GRN-1", status: "draft", poId: po.id, locationId: "loc", receivedOn: "2026-12-20", receivedBy: "u", notes: "", history: [],
  lines: receiptLinesFromPo(po).map((l) => (qty === undefined ? l : { ...l, qty })),
});

describe("edge: the work-order path end to end", () => {
  it("draft → released → materials-issued → in progress → part-received → received → closed", () => {
    let p = wo({ status: "draft" });
    p = submitOrSend(p, SEED_RULES, sourcing, AT);
    expect(p.status).toBe("sent");
    expect(poStatusLabel(p)).toBe("Released");
    p = issueMaterials(p, [{ materialId: "fab", qty: 100 }], warehouse, AT);
    expect(p.status).toBe("materials-issued");
    p = applyTransition(p, "in-production", sourcing, AT);
    expect(poStatusLabel(p)).toBe("In progress");
    p = postReceipt(receipt(p, 400), p, warehouse, AT).po;
    expect(p.status).toBe("partly-received");
    p = issueMaterials(p, [{ materialId: "fab", qty: 150 }], warehouse, AT);
    expect(p.status).toBe("partly-received");
    p = postReceipt(receipt(p), p, warehouse, AT).po;
    expect(p.status).toBe("received");
    expect(canIssueMaterials(p, warehouse)).toBe(false);
    p = applyTransition(p, "closed", sourcing, AT);
    expect(p.status).toBe("closed");
    expect(poLifecycle(p).indexOf(p.status)).toBe(poLifecycle(p).length - 1);
    expect(parses(p)).toBe(true);
  });
  it("a delivery cannot be recorded until work is in progress", () => {
    for (const status of ["draft", "pending-approval", "sent", "materials-issued", "cancelled"] as PoStatus[]) {
      const p = wo({ status });
      expect(canReceive(p)).toBe(false);
      expect(() => postReceipt(receipt(p), p, warehouse, AT)).toThrow(/cannot take a delivery/);
    }
  });
  it("the work-order lifecycle has no confirmed or shipped, and keeps the goods order of steps", () => {
    const l = poLifecycle(wo());
    expect(l).toEqual(["draft", "sent", "materials-issued", "in-production", "partly-received", "received", "closed"]);
    const goodsIdx = (s: PoStatus) => PO_LIFECYCLE.indexOf(s);
    const shared = l.filter((s) => s !== "materials-issued");
    expect(shared.map(goodsIdx)).toEqual([...shared.map(goodsIdx)].sort((a, b) => a - b));
  });
});

/* ---------------- approvals ---------------- */

describe("edge: work-order approval threshold (seed rule ≥ ₹1,00,000 → founder)", () => {
  // qty 1000 × rate 100, no tax: exactly ₹1,00,000.
  const at = (rate: number, over: Partial<PurchaseOrder> = {}) => wo({ status: "draft", lines: [line({ rate })], ...over });

  it("exactly ₹1,00,000 needs the founder", () => {
    expect(poTotals(at(100)).totalInr).toBe(100000);
    expect(poRequiredLevels(at(100), SEED_RULES)).toEqual(["founder"]);
    const p = submitOrSend(at(100), SEED_RULES, sourcing, AT);
    expect(p.status).toBe("pending-approval");
    expect(p.approval?.levels.map((l) => l.role)).toEqual(["founder"]);
  });
  it("₹99,999 is released straight away, with the total stored", () => {
    const p = submitOrSend(at(99.999), SEED_RULES, sourcing, AT);
    expect(poTotals(at(99.999)).totalInr).toBe(99999);
    expect(p.status).toBe("sent");
    expect(p.approvedTotalInr).toBe(99999);
    expect(p.approval).toBeUndefined();
  });
  it("the same ₹1,00,000 as a goods order goes straight out (po rules start at ₹2,00,000)", () => {
    const g = goods({ status: "draft", lines: [line({ materialId: "m", uom: "m", rate: 100 })] });
    expect(poRequiredLevels(g, SEED_RULES)).toEqual([]);
    expect(submitOrSend(g, SEED_RULES, sourcing, AT).status).toBe("sent");
  });
  it("a ₹10,00,000+ work order still needs only the founder (po rules do not apply to work orders)", () => {
    expect(poRequiredLevels(at(1000), SEED_RULES)).toEqual(["founder"]);
  });
  it("counts tax and charges, in rupees: ₹95,000 + 5% tax is ₹99,750 (straight out); + ₹250 freight is ₹1,00,000 (founder)", () => {
    const p = wo({ status: "draft", lines: [line({ rate: 95, taxPct: 5 })] });
    expect(poRequiredLevels(p, SEED_RULES)).toEqual([]);
    expect(poRequiredLevels({ ...p, charges: { ...charges0, freight: 250 } }, SEED_RULES)).toEqual(["founder"]);
  });
  it("a foreign-currency work order is valued in rupees", () => {
    const p = wo({ status: "draft", currency: "USD", fxRate: 83.33, lines: [line({ rate: 1.2 })] }); // $1,200 ≈ ₹99,996
    expect(poTotals(p).totalInr).toBe(99996);
    expect(poRequiredLevels(p, SEED_RULES)).toEqual([]);
    expect(poRequiredLevels({ ...p, fxRate: 83.34 }, SEED_RULES)).toEqual(["founder"]);
  });
  it("a work order uses document work-order; goods (missing or explicit) use po", () => {
    expect(approvalDocument(wo())).toBe("work-order");
    expect(approvalDocument(goods())).toBe("po");
    expect(approvalDocument(goods({ kind: "goods" }))).toBe("po");
  });
  it("finance cannot approve a founder level; the founder's approval releases it", () => {
    const p = submitOrSend(at(100), SEED_RULES, sourcing, AT);
    expect(() => decideApproval(p, { type: "approve" }, who("finance"), AT)).toThrow();
    const out = decideApproval(p, { type: "approve" }, founder, LATER);
    expect(out.status).toBe("sent");
    expect(out.kind).toBe("job-work");
    expect(out.approvedTotalInr).toBe(100000);
    expect(poStatusLabel(out)).toBe("Released");
  });
  it("reject and return send it back to draft, still a work order with its components", () => {
    const p = submitOrSend(at(100), SEED_RULES, sourcing, AT);
    for (const out of [decideApproval(p, { type: "reject", note: "too dear" }, founder, AT), decideApproval(p, { type: "return", comment: "fix qty" }, founder, AT)]) {
      expect(out.status).toBe("draft");
      expect(out.kind).toBe("job-work");
      expect(out.components).toEqual(p.components);
    }
  });
  it("waiting for approval cannot issue materials", () => {
    const p = submitOrSend(at(100), SEED_RULES, sourcing, AT);
    expect(() => issueMaterials(p, [{ materialId: "fab", qty: 1 }], warehouse, AT)).toThrow(/Cannot issue/);
  });
  it("a released work order raised over its approved total and the threshold goes back for approval", () => {
    const p = submitOrSend(at(90), SEED_RULES, sourcing, AT); // ₹90,000, straight out
    const out = amendOrder(p, { lines: [line({ rate: 110 })] }, sourcing, LATER, SEED_RULES);
    expect(out.status).toBe("pending-approval");
    expect(out.approval?.levels.map((l) => l.role)).toEqual(["founder"]);
  });
});

/* ---------------- discount ---------------- */

describe("edge: line discount on a work order", () => {
  it("discount lowers the total and the approval value, but not the materials needed", () => {
    const full = wo({ status: "draft", lines: [line({ rate: 100 })] });
    const disc = wo({ status: "draft", lines: [line({ rate: 100, discountPct: 0.01 })] });
    expect(poTotals(disc).totalInr).toBe(99990);
    expect(poRequiredLevels(full, SEED_RULES)).toEqual(["founder"]);
    expect(poRequiredLevels(disc, SEED_RULES)).toEqual([]);
    expect(requiredQty(disc, fab(disc))).toBe(requiredQty(full, fab(full)));
    expect(maxIssuable(disc, fab(disc))).toBe(262.5);
  });
});

/* ---------------- cancelling ---------------- */

describe("edge: cancelling a work order", () => {
  it("released (nothing issued) cancels whole", () => {
    const out = cancelOrder(wo(), { reason: "duplicate" }, founder, AT);
    expect(out.status).toBe("cancelled");
    expect(out.issues).toBeUndefined();
  });
  it("after an issue: cancelled, the issue record is kept as it was, nothing more may be issued", () => {
    const issued = issueMaterials(wo(), [{ materialId: "fab", qty: 100 }], warehouse, AT);
    const out = cancelOrder(issued, { reason: "other", note: "buyer dropped the style" }, founder, LATER);
    expect(out.status).toBe("cancelled");
    expect(out.issues).toEqual(issued.issues);
    expect(issuedQty(out, "fab")).toBe(100);
    expect(toIssueQty(out, fab(out))).toBe(150);
    expect(out.history[0].text).toBe("Cancelled the order: Other (buyer dropped the style)");
    expect(canIssueMaterials(out, warehouse)).toBe(false);
    expect(isCommitted(out)).toBe(false);
    expect(parses(out)).toBe(true);
  });
  it("records what the code does: an in-progress work order cannot be cancelled", () => {
    expect(() => cancelOrder(wo({ status: "in-production" }), { reason: "duplicate" }, founder, AT)).toThrow(/Cannot move/);
  });
  it("part-received: the rest is cancelled and the order closes, issues kept", () => {
    const issued = issueMaterials(wo({ status: "partly-received", lines: [line({ receivedQty: 400 })] }), [{ materialId: "fab", qty: 100 }], warehouse, AT);
    const out = cancelOrder(issued, { reason: "price-changed" }, founder, LATER);
    expect(out.status).toBe("closed");
    expect(out.lines[0].cancelledQty).toBe(600);
    expect(out.issues).toEqual(issued.issues);
  });
  it("waiting for approval can be cancelled", () => {
    const p = submitOrSend(wo({ status: "draft", lines: [line({ rate: 100 })] }), SEED_RULES, sourcing, AT);
    expect(cancelOrder(p, { reason: "duplicate" }, founder, AT).status).toBe("cancelled");
  });
});

/* ---------------- committed and live ---------------- */

describe("edge: materials-issued is committed and live", () => {
  it("is committed, can be late and gets a late card", () => {
    const p = wo({ status: "materials-issued", lines: [line({ dueDate: "2026-12-01" })] });
    expect(isCommitted(p)).toBe(true);
    expect(isLate(p, "2026-12-10")).toBe(true);
    expect(attentionKind(p, "2026-12-10")).toBe("late");
    expect(isLate(p, "2026-12-01")).toBe(false);
  });
});

/* ---------------- goods orders unchanged ---------------- */

describe("edge: a goods order is unchanged by the kind field", () => {
  it("missing kind and kind goods behave the same everywhere", () => {
    for (const status of PO_STATUSES) {
      const a = goods({ status });
      const b = goods({ status, kind: "goods" });
      expect(isJobWork(a)).toBe(false);
      expect(isJobWork(b)).toBe(false);
      expect(poStatusLabel(a)).toBe(PO_STATUS_LABELS[status]);
      expect(poStatusLabel(b)).toBe(PO_STATUS_LABELS[status]);
      expect(nextStatuses(b)).toEqual(nextStatuses(a));
      expect(canIssueMaterials(a, founder)).toBe(false);
      expect(canIssueMaterials(b, founder)).toBe(false);
    }
    expect(poLifecycle(goods())).toBe(PO_LIFECYCLE);
    expect(poLifecycle(goods({ kind: "goods" }))).toBe(PO_LIFECYCLE);
  });
  it("the goods lifecycle is the old eight steps, without materials-issued", () => {
    expect(PO_LIFECYCLE).toEqual(["draft", "sent", "confirmed", "in-production", "shipped", "partly-received", "received", "closed"]);
  });
  it("a goods order with components (stray data) still cannot issue", () => {
    const g = goods({ components: [{ materialId: "fab", qtyPerUnit: 1, uom: "kg" }] });
    expect(canIssueMaterials(g, founder)).toBe(false);
    expect(() => issueMaterials(g, [{ materialId: "fab", qty: 1 }], founder, AT)).toThrow(/Cannot issue/);
  });
  it("Sent and In production keep their goods labels", () => {
    expect(poStatusLabel(goods({ status: "sent" }))).toBe("Sent");
    expect(poStatusLabel(goods({ status: "in-production" }))).toBe("In production");
  });
  it("the schema refuses an unknown kind and keeps an old order without one", () => {
    expect(parses(goods())).toBe(true);
    expect(parses(goods({ kind: "consignment" as never }))).toBe(false);
  });
  it("a goods submit is the same with or without kind: goods", () => {
    const rules = [rule({ document: "po", minValueInr: 0, levels: ["finance"] })];
    const a = submitOrSend(goods({ status: "draft" }), rules, sourcing, AT);
    const b = submitOrSend(goods({ status: "draft", kind: "goods" }), rules, sourcing, AT);
    expect(a.status).toBe("pending-approval");
    expect(b.status).toBe("pending-approval");
    expect(b.approval?.levels).toEqual(a.approval?.levels);
  });
});
