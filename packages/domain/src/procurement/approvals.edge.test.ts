import { describe, expect, it } from "vitest";

import { can } from "../access";
import {
  approve,
  ApprovalRuleSchema,
  approvePermission,
  canDecide,
  currentLevel,
  reject,
  requiredLevels,
  returnForChanges,
  submit,
  withdraw,
  type ApprovalActor,
  type ApprovalRule,
  type ApprovalState,
} from "./approvals";
import {
  amendOrder,
  applyTransition,
  canTransition,
  decideApproval,
  isCommitted,
  isEditable,
  PO_LIFECYCLE,
  PO_STATUSES,
  poRequiredLevels,
  poTotals,
  submitOrSend,
  type Actor,
  type PoLine,
  type PurchaseOrder,
} from "./purchase-order";

/* Edge cases for SB1.1 (ADR-033): the approval engine and PO approvals. */

const AT = "2026-12-10T10:00:00.000Z";
const LATER = "2026-12-11T10:00:00.000Z";
const rule = (over: Partial<ApprovalRule> = {}): ApprovalRule => ({ id: "r", createdAt: "t", updatedAt: "t", document: "po", name: "r", minValueInr: 0, levels: ["founder"], active: true, ...over });
/** The seeded demo rules. */
const SEED: ApprovalRule[] = [
  rule({ id: "rule-po-200000", minValueInr: 200000, levels: ["founder"] }),
  rule({ id: "rule-po-1000000", minValueInr: 1000000, levels: ["founder", "finance"] }),
  rule({ id: "rule-template", document: "template", minValueInr: 0, levels: ["founder"] }),
  rule({ id: "rule-wo-100000", document: "work-order", minValueInr: 100000, levels: ["founder"] }),
];
const who = (role: Actor["role"], over: Partial<ApprovalActor> = {}): ApprovalActor => ({ id: `u-${role}`, name: role, role, ...over });
const founder = who("founder");
const finance = who("finance");
const sourcing = who("sourcing");

const line = (over: Partial<PoLine> = {}): PoLine => ({ id: "l1", materialId: "m", qty: 1, uom: "m", rate: 100, taxPct: 0, tolerancePct: 5, dueDate: "2026-12-30", receivedQty: 0, invoicedQty: 0, ...over });
const NO_CHARGES = { freight: 0, insurance: 0, duty: 0, other: 0 };
const po = (over: Partial<PurchaseOrder> = {}): PurchaseOrder => ({
  id: "po1", createdAt: "t", updatedAt: "t", number: "PO-1", status: "draft", companyId: "co-in", supplierId: "s", deliverToId: "l", currency: "INR", fxRate: 1,
  paymentTerms: "", purpose: "", ownerId: "u", orderDate: "2026-12-01", lines: [line()], charges: NO_CHARGES, notes: "", history: [], ...over,
});
/** A one-line INR order whose grand total is exactly `total` rupees. */
const worth = (total: number, over: Partial<PurchaseOrder> = {}) => po({ lines: [line({ qty: 1, rate: total })], ...over });
const levelsFor = (total: number, rules = SEED) => poRequiredLevels(worth(total), rules);

const okState = (r: ReturnType<typeof submit>): ApprovalState => {
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const pending = (levels: Actor["role"][] = ["founder", "finance"], by: ApprovalActor = sourcing) => okState(submit(levels, by, AT));

/* ---------- AC: rules and requiredLevels ---------- */

describe("edge: thresholds on the seeded rules (value = grand total in rupees)", () => {
  it.each([
    [0, []],
    [199999, []],
    [199999.49, []],
    [200000, ["founder"]],
    [200000.01, ["founder"]],
    [999999, ["founder"]],
    [999999.49, ["founder"]],
    [1000000, ["founder", "finance"]],
    [5000000, ["founder", "finance"]],
  ] as const)("₹%d needs %j", (total, levels) => {
    expect(levelsFor(total)).toEqual(levels);
  });

  it("₹1,99,999.99 rounds to ₹2,00,000 in poTotals().totalInr, so it needs the founder (rounding sits on the threshold)", () => {
    // Recorded behaviour: totalInr is Math.round(total × fx); anything from ₹1,99,999.50 counts as ₹2,00,000.
    expect(poTotals(worth(199999.99)).totalInr).toBe(200000);
    expect(levelsFor(199999.99)).toEqual(["founder"]);
    expect(levelsFor(999999.5)).toEqual(["founder", "finance"]);
  });

  it("tax and every charge push a sub-threshold subtotal over the line", () => {
    const base = { lines: [line({ qty: 1, rate: 190000 })] };
    expect(poRequiredLevels(po(base), SEED)).toEqual([]);
    expect(poRequiredLevels(po({ lines: [line({ qty: 1, rate: 190000, taxPct: 5.27 })] }), SEED)).toEqual(["founder"]);
    for (const k of ["freight", "insurance", "duty", "other"] as const) {
      expect(poRequiredLevels(po({ ...base, charges: { ...NO_CHARGES, [k]: 10000 } }), SEED)).toEqual(["founder"]);
      expect(poRequiredLevels(po({ ...base, charges: { ...NO_CHARGES, [k]: 9999 } }), SEED)).toEqual([]);
    }
  });

  it("a PO rule never applies to templates or work orders, and vice versa", () => {
    expect(requiredLevels(SEED, { document: "template", valueInr: 0 })).toEqual(["founder"]);
    expect(requiredLevels(SEED, { document: "work-order", valueInr: 99999 })).toEqual([]);
    expect(requiredLevels(SEED, { document: "work-order", valueInr: 100000 })).toEqual(["founder"]);
    expect(requiredLevels(SEED, { document: "work-order", valueInr: 5000000 })).toEqual(["founder"]);
  });

  it("no rules, or only switched-off rules, means no approval", () => {
    expect(levelsFor(50_00_000, [])).toEqual([]);
    expect(levelsFor(50_00_000, SEED.map((r) => ({ ...r, active: false })))).toEqual([]);
  });
});

describe("edge: maxValueInr, overlaps, ties, inactive", () => {
  it("maxValueInr is INCLUSIVE: the top value itself still matches, one paisa/rupee above does not", () => {
    const rules = [rule({ minValueInr: 100, maxValueInr: 200 })];
    expect(requiredLevels(rules, { document: "po", valueInr: 200 })).toEqual(["founder"]);
    expect(requiredLevels(rules, { document: "po", valueInr: 200.01 })).toEqual([]);
    expect(requiredLevels(rules, { document: "po", valueInr: 99.99 })).toEqual([]);
  });

  it("adjacent bands sharing an edge both match at the edge: the one with more levels wins there", () => {
    const rules = [rule({ id: "low", minValueInr: 0, maxValueInr: 1000000, levels: ["founder"] }), rule({ id: "high", minValueInr: 1000000, levels: ["founder", "finance"] })];
    expect(requiredLevels(rules, { document: "po", valueInr: 1000000 })).toEqual(["founder", "finance"]);
  });

  it("adjacent bands with equal level counts tie at the shared edge: the first listed wins", () => {
    const rules = [rule({ id: "a", minValueInr: 0, maxValueInr: 1000, levels: ["founder"] }), rule({ id: "b", minValueInr: 1000, levels: ["finance"] })];
    expect(requiredLevels(rules, { document: "po", valueInr: 1000 })).toEqual(["founder"]);
    expect(requiredLevels([...rules].reverse(), { document: "po", valueInr: 1000 })).toEqual(["finance"]);
  });

  it("min equal to max is a one-value band", () => {
    const rules = [rule({ minValueInr: 500, maxValueInr: 500 })];
    expect(ApprovalRuleSchema.safeParse(rules[0]).success).toBe(true);
    expect(requiredLevels(rules, { document: "po", valueInr: 500 })).toEqual(["founder"]);
    expect(requiredLevels(rules, { document: "po", valueInr: 501 })).toEqual([]);
  });

  it("the most levels wins regardless of order; a later longer rule beats an earlier shorter one", () => {
    const rules = [rule({ id: "one", levels: ["founder"] }), rule({ id: "three", levels: ["founder", "finance", "founder"] }), rule({ id: "two", levels: ["finance", "founder"] })];
    expect(requiredLevels(rules, { document: "po", valueInr: 1 })).toEqual(["founder", "finance", "founder"]);
  });

  it("an inactive rule with more levels does not win over an active one", () => {
    const rules = [rule({ id: "off", levels: ["founder", "finance"], active: false }), rule({ id: "on", levels: ["finance"] })];
    expect(requiredLevels(rules, { document: "po", valueInr: 1 })).toEqual(["finance"]);
  });

  it("returns a copy: changing the result does not change the rule", () => {
    const rules = [rule({ levels: ["founder"] })];
    const got = requiredLevels(rules, { document: "po", valueInr: 1 });
    got.push("finance");
    expect(rules[0].levels).toEqual(["founder"]);
  });

  it("a supplier/company filter never matches a subject that has no supplier/company", () => {
    expect(requiredLevels([rule({ supplierIds: ["s1"] })], { document: "po", valueInr: 1 })).toEqual([]);
    expect(requiredLevels([rule({ companyIds: ["co-in"] })], { document: "po", valueInr: 1 })).toEqual([]);
  });

  it("a material-kind rule never applies to a PO checked without a kind lookup", () => {
    const rules = [rule({ materialKinds: ["fabric"] })];
    expect(poRequiredLevels(worth(1), rules)).toEqual([]);
    expect(poRequiredLevels(worth(1), rules, () => "fabric")).toEqual(["founder"]);
    expect(poRequiredLevels(worth(1), rules, () => undefined)).toEqual([]);
  });
});

describe("edge: rule schema boundaries", () => {
  const parse = (over: Partial<ApprovalRule>) => ApprovalRuleSchema.safeParse(rule(over)).success;
  it("levels: 0 and 4 are refused, 1 and 3 accepted", () => {
    expect(parse({ levels: [] })).toBe(false);
    expect(parse({ levels: ["founder"] })).toBe(true);
    expect(parse({ levels: ["founder", "finance", "founder"] })).toBe(true);
    expect(parse({ levels: ["founder", "finance", "founder", "finance"] })).toBe(false);
  });
  it("minValueInr: -0.01 refused, 0 accepted; max below min refused", () => {
    expect(parse({ minValueInr: -0.01 })).toBe(false);
    expect(parse({ minValueInr: 0 })).toBe(true);
    expect(parse({ minValueInr: 10, maxValueInr: 9.99 })).toBe(false);
  });
  it("a blank or whitespace name is refused; an unknown document or role is refused", () => {
    expect(parse({ name: "   " })).toBe(false);
    expect(ApprovalRuleSchema.safeParse({ ...rule(), document: "invoice" }).success).toBe(false);
    expect(ApprovalRuleSchema.safeParse({ ...rule(), levels: ["boss"] }).success).toBe(false);
  });
  it("NaN as the bottom value is refused (an empty form field)", () => {
    expect(parse({ minValueInr: Number.NaN })).toBe(false);
  });
  it.each([
    ["po", "sourcing"],
    ["po", "auditor"],
    ["work-order", "sourcing"],
    ["template", "finance"],
    ["template", "sourcing"],
  ] as const)("a %s rule with a %s level is refused, and the error names the role", (document, role) => {
    const r = ApprovalRuleSchema.safeParse(rule({ document, levels: ["founder", role] }));
    expect(r.success).toBe(false);
    if (r.success) return;
    const issue = r.error.issues.find((i) => i.path[0] === "levels");
    expect(issue?.message).toContain(role);
  });
  it.each([
    ["po", ["founder", "finance"]],
    ["work-order", ["finance"]],
    ["template", ["founder"]],
  ] as const)("a %s rule with %j levels is accepted", (document, levels) => {
    expect(parse({ document, levels: [...levels] })).toBe(true);
  });
});

/* ---------- foreign currency ---------- */

describe("edge: foreign-currency orders are judged on the rupee total", () => {
  const usd = (fxRate: number) => po({ currency: "USD", fxRate, lines: [line({ qty: 1, rate: 2392 })] });
  it("the same USD total is under the threshold at 83.6 and over it at 83.7", () => {
    expect(poTotals(usd(83.6)).totalInr).toBe(199971);
    expect(poRequiredLevels(usd(83.6), SEED)).toEqual([]);
    expect(poRequiredLevels(usd(83.7), SEED)).toEqual(["founder"]);
  });
  it("a USD order worth ₹10,00,000 or more needs two levels", () => {
    expect(poRequiredLevels(po({ currency: "USD", fxRate: 100, lines: [line({ qty: 1, rate: 10000 })] }), SEED)).toEqual(["founder", "finance"]);
    expect(poRequiredLevels(po({ currency: "USD", fxRate: 100, lines: [line({ qty: 1, rate: 9999.99 })] }), SEED)).toEqual(["founder"]);
  });
  it("submitOrSend uses the INR value, not the document-currency value", () => {
    const p = po({ currency: "USD", fxRate: 83.6, lines: [line({ qty: 1, rate: 3000 })] }); // $3,000 = ₹2,50,800
    expect(submitOrSend(p, SEED, sourcing, AT).status).toBe("pending-approval");
  });
});

/* ---------- AC: actions ---------- */

describe("edge: approve order and who may approve", () => {
  it("finance cannot skip level 1; the founder cannot decide level 2", () => {
    const s = pending();
    expect(approve(s, "po", finance, AT).ok).toBe(false);
    const after1 = approve(s, "po", founder, AT);
    expect(after1.ok).toBe(true);
    if (!after1.ok) return;
    expect(currentLevel(after1.state)).toBe(1);
    expect(approve(after1.state, "po", founder, LATER).ok).toBe(false);
  });

  it("approving twice: the second press on a finished one-level approval is refused", () => {
    const s = pending(["founder"]);
    const r = approve(s, "po", founder, AT);
    expect(r.ok && r.state.outcome).toBe("approved");
    if (!r.ok) return;
    expect(approve(r.state, "po", founder, LATER)).toEqual({ ok: false, error: "Nothing is waiting for approval." });
  });

  it("engine level: a round whose role lacks po.approve (sourcing) can be decided by nobody", () => {
    expect(can(sourcing, "po.approve")).toBe(false);
    const s = pending(["sourcing"]);
    for (const u of [sourcing, founder, finance, who("auditor")]) {
      expect(canDecide(s, "po", u)).toBe(false);
      expect(approve(s, "po", u, AT).ok).toBe(false);
    }
  });

  it("every role other than founder and finance is refused at a founder level", () => {
    const s = pending(["founder"]);
    for (const role of ["sourcing", "designer", "qc", "warehouse", "store", "auditor", "finance"] as const) {
      expect(approve(s, "po", who(role), AT).ok).toBe(false);
    }
  });

  it("a switched-off founder cannot approve", () => {
    expect(approve(pending(["founder"]), "po", who("founder", { status: "inactive" }), AT).ok).toBe(false);
  });

  it("work orders use po.approve; templates use template.approve (finance cannot approve a template even at a finance level)", () => {
    expect(approvePermission("work-order")).toBe("po.approve");
    expect(approvePermission("template")).toBe("template.approve");
    expect(canDecide(pending(["finance"]), "work-order", finance)).toBe(true);
    expect(canDecide(pending(["finance"]), "template", finance)).toBe(false);
  });

  it("records: the founder who submitted can approve their own request (no self-approval guard)", () => {
    const s = pending(["founder"], founder);
    const r = approve(s, "po", founder, LATER);
    expect(r.ok).toBe(true);
  });

  it("records: a rule [founder, founder] lets the same founder approve both levels", () => {
    const s = pending(["founder", "founder"]);
    const a = approve(s, "po", founder, AT);
    if (!a.ok) throw new Error(a.error);
    const b = approve(a.state, "po", founder, LATER);
    expect(b.ok && b.state.outcome).toBe("approved");
  });

  it("approve does not mutate the state it was given", () => {
    const s = pending();
    const copy = structuredClone(s);
    approve(s, "po", founder, AT);
    expect(s).toEqual(copy);
  });
});

describe("edge: reject, return, withdraw", () => {
  it.each(["", " ", "   ", "\n\t "])("reject with a whitespace-only note %j is refused", (note) => {
    expect(reject(pending(), "po", founder, AT, note).ok).toBe(false);
  });

  it("a rejection note is stored trimmed", () => {
    const r = reject(pending(), "po", founder, AT, "  too dear  ");
    expect(r.ok && r.state.levels[0].note).toBe("too dear");
  });

  it("reject by the wrong level is refused even with a note", () => {
    expect(reject(pending(), "po", finance, AT, "no").ok).toBe(false);
  });

  // Spec: "Return needs a comment." The engine and panel treat it as optional.
  it.each([undefined, "", "   "])("return with no comment (%j) is refused", (comment) => {
    expect(returnForChanges(pending(), "po", founder, AT, comment).ok).toBe(false);
  });

  it("return with a comment goes through and records it", () => {
    const r = returnForChanges(pending(), "po", founder, AT, "split the lines");
    expect(r.ok && r.state.outcome).toBe("returned");
    expect(r.ok && r.state.levels[0].note).toBe("split the lines");
  });

  it("withdraw: only the submitter, by id (same name and role is not enough)", () => {
    const s = pending(["founder"], who("sourcing", { id: "u-aditi", name: "Aditi" }));
    expect(withdraw(s, who("sourcing", { id: "u-other", name: "Aditi" }), AT).ok).toBe(false);
    expect(withdraw(s, founder, AT).ok).toBe(false);
    expect(withdraw(s, who("sourcing", { id: "u-aditi", name: "Aditi" }), AT).ok).toBe(true);
  });

  it("withdraw after level 1 was approved still works while level 2 is pending", () => {
    const a = approve(pending(), "po", founder, AT);
    if (!a.ok) throw new Error(a.error);
    expect(withdraw(a.state, sourcing, LATER).ok).toBe(true);
  });

  it("every action adds exactly one history entry, newest first", () => {
    const s = pending();
    expect(s.history).toHaveLength(1);
    const a = approve(s, "po", founder, AT);
    if (!a.ok) throw new Error(a.error);
    expect(a.state.history).toHaveLength(2);
    expect(a.state.history[0].text).toMatch(/level 1 of 2/);
    for (const r of [reject(a.state, "po", finance, LATER, "x"), returnForChanges(a.state, "po", finance, LATER, "y"), withdraw(a.state, sourcing, LATER)]) {
      expect(r.ok && r.state.history).toHaveLength(3);
    }
  });
});

/* ---------- AC: PO lifecycle ---------- */

describe("edge: PO lifecycle around pending-approval", () => {
  it("PO_LIFECYCLE leaves out pending-approval and cancelled, and keeps draft first", () => {
    expect(PO_LIFECYCLE).not.toContain("pending-approval");
    expect(PO_LIFECYCLE).not.toContain("cancelled");
    expect(PO_LIFECYCLE[0]).toBe("draft");
    expect(PO_STATUSES).toContain("pending-approval");
  });

  it("from pending-approval the only hand move is cancel", () => {
    const p = po({ status: "pending-approval" });
    for (const to of PO_STATUSES) expect(canTransition(p, to, founder)).toBe(to === "cancelled");
  });

  it("isCommitted: draft, pending-approval and cancelled are out; every other status is in", () => {
    for (const s of PO_STATUSES) expect(isCommitted({ status: s })).toBe(!["draft", "pending-approval", "cancelled"].includes(s));
  });

  it("not editable while pending", () => {
    expect(isEditable({ status: "pending-approval" })).toBe(false);
    expect(isEditable({ status: "draft" })).toBe(true);
    expect(isEditable({ status: "sent" })).toBe(true);
  });

  it("send exactly at ₹2,00,000 waits; at ₹1,99,999 goes out", () => {
    expect(submitOrSend(worth(200000), SEED, sourcing, AT).status).toBe("pending-approval");
    expect(submitOrSend(worth(199999), SEED, sourcing, AT).status).toBe("sent");
  });

  it("two-level order: one approval keeps it pending, the second sends it, with history on the order each time", () => {
    const p = submitOrSend(worth(1000000), SEED, sourcing, AT);
    const h0 = p.history.length;
    const a = decideApproval(p, { type: "approve" }, founder, AT);
    expect(a.status).toBe("pending-approval");
    expect(a.history.length).toBe(h0 + 1);
    const b = decideApproval(a, { type: "approve" }, finance, LATER);
    expect(b.status).toBe("sent");
    expect(b.history.length).toBe(h0 + 3);
    expect(b.approval?.outcome).toBe("approved");
    expect(() => decideApproval(b, { type: "approve" }, finance, LATER)).toThrow();
  });

  it.each([
    ["reject", { type: "reject", note: "no" }, founder],
    ["return", { type: "return", comment: "fix" }, founder],
    ["withdraw", { type: "withdraw" }, sourcing],
  ] as const)("%s sends the PO to draft and writes PO history", (_n, action, by) => {
    const p = submitOrSend(worth(300000), SEED, sourcing, AT);
    const d = decideApproval(p, action, by, LATER);
    expect(d.status).toBe("draft");
    expect(d.history.length).toBe(p.history.length + 1);
  });

  it("the rejected note stays on the order after it goes back to draft", () => {
    const d = decideApproval(submitOrSend(worth(300000), SEED, sourcing, AT), { type: "reject", note: "freight too high" }, founder, LATER);
    expect(d.approval?.outcome).toBe("rejected");
    expect(d.approval?.levels[0].note).toBe("freight too high");
    expect(d.history[0].text).toContain("freight too high");
  });

  it("re-submit after a reject starts a fresh round: every level pending, the old note gone from the levels", () => {
    const rejected = decideApproval(submitOrSend(worth(1500000), SEED, sourcing, AT), { type: "reject", note: "no" }, founder, LATER);
    const again = submitOrSend(rejected, SEED, sourcing, LATER);
    expect(again.status).toBe("pending-approval");
    expect(again.approval?.outcome).toBe("pending");
    expect(again.approval?.levels).toEqual([{ role: "founder", status: "pending" }, { role: "finance", status: "pending" }]);
    expect(again.approval?.revision).toBe(0);
  });

  it("re-submit after a reject, with a cheaper order under the threshold, goes straight out", () => {
    const rejected = decideApproval(submitOrSend(worth(300000), SEED, sourcing, AT), { type: "reject", note: "too dear" }, founder, LATER);
    const cheaper = { ...rejected, lines: [line({ qty: 1, rate: 150000 })] };
    expect(submitOrSend(cheaper, SEED, sourcing, LATER).status).toBe("sent");
  });

  it("re-submit carries the order's revision into the new round", () => {
    const rejected = decideApproval(submitOrSend(worth(300000, { revision: 2 }), SEED, sourcing, AT), { type: "reject", note: "x" }, founder, LATER);
    expect(submitOrSend(rejected, SEED, sourcing, LATER).approval?.revision).toBe(2);
  });

  it("a cancelled pending PO cannot be decided, is not committed, and is not editable", () => {
    const p = submitOrSend(worth(300000), SEED, sourcing, AT);
    expect(canTransition(p, "cancelled", sourcing)).toBe(true);
    const c = applyTransition(p, "cancelled", sourcing, LATER);
    expect(c.status).toBe("cancelled");
    expect(() => decideApproval(c, { type: "approve" }, founder, LATER)).toThrow();
    expect(() => decideApproval(c, { type: "withdraw" }, sourcing, LATER)).toThrow();
    expect(isCommitted(c)).toBe(false);
    expect(isEditable(c)).toBe(false);
  });

  it("a pending PO cannot be sent again with submitOrSend", () => {
    expect(() => submitOrSend(submitOrSend(worth(300000), SEED, sourcing, AT), SEED, sourcing, LATER)).toThrow();
  });

  it("a PO marked pending without an approval round cannot be decided", () => {
    expect(() => decideApproval(po({ status: "pending-approval" }), { type: "approve" }, founder, AT)).toThrow();
  });
});

/* ---------- AC: amendments ---------- */

describe("edge: amendments that cross thresholds", () => {
  const sent = (total: number, over: Partial<PurchaseOrder> = {}) => worth(total, { status: "sent", ...over });
  const amend = (p: PurchaseOrder, rate: number, by = founder) => amendOrder(p, { lines: [line({ qty: 1, rate })] }, by, LATER, SEED);

  it("crossing UP from ₹1,99,999 to ₹2,00,000 goes to pending-approval at one level", () => {
    const a = amend(sent(199999), 200000);
    expect(a.status).toBe("pending-approval");
    expect(a.revision).toBe(1);
    expect(a.approval?.levels.map((l) => l.role)).toEqual(["founder"]);
  });

  it("crossing UP into the ₹10,00,000 band goes to two levels", () => {
    expect(amend(sent(500000), 1000000).approval?.levels.map((l) => l.role)).toEqual(["founder", "finance"]);
  });

  it("crossing DOWN under ₹2,00,000 stays sent, still logged", () => {
    const a = amend(sent(250000), 199999);
    expect(a.status).toBe("sent");
    expect(a.revision).toBe(1);
    expect(a.amendments).toHaveLength(1);
  });

  it("a cut that stays above a threshold stays sent (a cut never re-approves), with a revision bump", () => {
    const a = amend(sent(900000), 800000);
    expect(a.status).toBe("sent");
    expect(a.revision).toBe(1);
    expect(a.approval).toBeUndefined();
  });

  it("a cut out of the two-level band into the one-level band stays sent", () => {
    expect(amend(sent(1500000), 1200000).status).toBe("sent");
    expect(amend(sent(1500000), 500000).status).toBe("sent");
  });

  it("an increase inside the same band re-approves when a rule applies (higher than the approved total)", () => {
    const approved = decideApproval(submitOrSend(worth(300000), SEED, sourcing, AT), { type: "approve" }, founder, AT);
    const a = amend(approved, 300001);
    expect(a.status).toBe("pending-approval");
    expect(a.approval?.levels.map((l) => l.role)).toEqual(["founder"]);
  });

  it("an increase that no rule covers stays sent but still bumps the revision", () => {
    const a = amend(sent(100000), 199999);
    expect(a.status).toBe("sent");
    expect(a.revision).toBe(1);
  });

  it("a rise back up to exactly the approved total does not re-approve; one rupee more does", () => {
    const approved = decideApproval(submitOrSend(worth(500000), SEED, sourcing, AT), { type: "approve" }, founder, AT);
    const cut = amend(approved, 400000);
    expect(cut.status).toBe("sent");
    expect(amend(cut, 500000).status).toBe("sent");
    expect(amend(cut, 500001).status).toBe("pending-approval");
  });

  it("a seeded sent order without approvedTotalInr compares to its pre-edit total", () => {
    const p = sent(300000);
    expect(p.approvedTotalInr).toBeUndefined();
    expect(amend(p, 300000.4).status).toBe("sent"); // rounds to the same rupee total: not higher
    expect(amend(p, 300001).status).toBe("pending-approval");
    expect(amend(p, 299999).status).toBe("sent");
  });

  it("an amendment by sourcing on a sent order is logged under sourcing's name", () => {
    const a = amendOrder(sent(1000), { lines: [line({ qty: 2, rate: 1000 })] }, sourcing, LATER, SEED);
    expect(a.amendments?.[0]).toMatchObject({ version: 1, by: "sourcing", at: LATER, field: "Line 1 quantity", from: "1", to: "2" });
  });

  it("rate and qty changed together on one line give two entries with the same version", () => {
    const a = amendOrder(sent(100), { lines: [line({ qty: 3, rate: 50 })] }, founder, LATER, SEED);
    expect(a.amendments?.map((x) => [x.version, x.field])).toEqual([
      [1, "Line 1 rate"],
      [1, "Line 1 quantity"],
    ]);
  });

  it("a tax and charges change bumps the revision but adds no amendment; the moved due date is the only one logged", () => {
    const a = amendOrder(sent(100), { lines: [line({ qty: 1, rate: 100, taxPct: 18, dueDate: "2027-02-01" })], charges: { ...NO_CHARGES, freight: 10 } }, founder, LATER, SEED);
    expect(a.amendments).toEqual([{ version: 1, at: LATER, by: "founder", field: "Line 1 due date", from: "2026-12-30", to: "2027-02-01" }]);
    expect(a.revision).toBe(1);
    expect(a.history[0].text).toContain("revision 1");
  });

  it.each([
    ["tax", (p: PurchaseOrder) => ({ lines: [{ ...p.lines[0], taxPct: 5 }] })],
    ["freight", (p: PurchaseOrder) => ({ lines: p.lines, charges: { ...NO_CHARGES, freight: 1 } })],
    ["fx", (p: PurchaseOrder) => ({ lines: p.lines, fxRate: 1.01 })],
    ["a removed line", (p: PurchaseOrder) => ({ lines: [p.lines[0]] })],
  ] as const)("a %s-only change on a sent order bumps the revision", (_n, edit) => {
    const p = po({ status: "sent", lines: [line({ qty: 1, rate: 1000 }), line({ id: "l2", qty: 1, rate: 10 })] });
    const a = amendOrder(p, edit(p), founder, LATER, SEED);
    expect(a.revision).toBe(1);
    expect(a.amendments).toBeUndefined();
  });

  it("an unchanged save on a sent order leaves the revision alone", () => {
    const p = sent(300000);
    const a = amendOrder(p, { lines: p.lines }, founder, LATER, SEED);
    expect(a.revision).toBeUndefined();
    expect(a.status).toBe("sent");
  });

  it("consecutive edits keep counting the revision", () => {
    const a = amendOrder(sent(100), { lines: [line({ qty: 1, rate: 100, taxPct: 5 })] }, founder, AT, SEED);
    const b = amendOrder(a, { lines: [line({ qty: 2, rate: 100, taxPct: 5 })] }, founder, LATER, SEED);
    expect(b.revision).toBe(2);
    expect(b.amendments?.map((x) => x.version)).toEqual([2]);
  });

  it.each(["confirmed", "in-production", "shipped", "partly-received"] as const)("on %s an amendment over a threshold is logged with a revision but never re-approved", (status) => {
    const a = amend(sent(100, { status }), 5000000);
    expect(a.status).toBe(status);
    expect(a.revision).toBe(1);
    expect(a.approval).toBeUndefined();
  });

  it("an amendment that re-opens approval on an already-approved order starts a fresh round at the new revision", () => {
    const approved = decideApproval(submitOrSend(worth(300000), SEED, sourcing, AT), { type: "approve" }, founder, AT);
    expect(approved.status).toBe("sent");
    const a = amend(approved, 1200000);
    expect(a.approval?.outcome).toBe("pending");
    expect(a.approval?.revision).toBe(1);
    expect(a.approval?.levels.every((l) => l.status === "pending")).toBe(true);
  });

  it("an amendment on a foreign-currency order is judged on the new INR total", () => {
    const usd = po({ status: "sent", currency: "USD", fxRate: 83.6, lines: [line({ qty: 1, rate: 2000 })] }); // ₹1,67,200
    const a = amendOrder(usd, { lines: [line({ qty: 1, rate: 2400 })] }, founder, LATER, SEED); // ₹2,00,640
    expect(a.status).toBe("pending-approval");
  });

  it("an fx-rate change alone that lifts the INR total over a threshold re-approves, with a revision bump but no amendment", () => {
    const usd = po({ status: "sent", currency: "USD", fxRate: 83.6, lines: [line({ qty: 1, rate: 2392 })] }); // ₹1,99,971
    const a = amendOrder(usd, { lines: usd.lines, fxRate: 90 }, founder, LATER, SEED); // ₹2,15,280
    expect(a.status).toBe("pending-approval");
    expect(a.revision).toBe(1);
    expect(a.amendments).toBeUndefined();
  });

  it("an fx-rate drop on an approved USD order stays sent", () => {
    const usd = po({ currency: "USD", fxRate: 83.6, lines: [line({ qty: 1, rate: 3000 })] });
    const approved = decideApproval(submitOrSend(usd, SEED, sourcing, AT), { type: "approve" }, founder, AT);
    expect(amendOrder(approved, { lines: approved.lines, fxRate: 80 }, founder, LATER, SEED).status).toBe("sent");
  });

  it("a charges-only increase over a threshold re-approves", () => {
    const p = sent(150000);
    const a = amendOrder(p, { lines: p.lines, charges: { ...NO_CHARGES, freight: 50000 } }, founder, LATER, SEED);
    expect(a.status).toBe("pending-approval");
    expect(a.revision).toBe(1);
  });

  it("a tax-only increase over a threshold re-approves", () => {
    const p = sent(190000);
    const a = amendOrder(p, { lines: [{ ...p.lines[0], taxPct: 12 }] }, founder, LATER, SEED);
    expect(a.status).toBe("pending-approval");
  });

  it("a new line added to a sent order that crosses a threshold re-approves; the new line is not in the amendment log", () => {
    const p = sent(150000);
    const a = amendOrder(p, { lines: [...p.lines, line({ id: "l2", qty: 1, rate: 100000 })] }, founder, LATER, SEED);
    expect(poTotals(a).totalInr).toBe(250000);
    expect(a.status).toBe("pending-approval");
    expect(a.revision).toBe(1);
    expect(a.amendments).toBeUndefined();
  });

  it("on confirmed, an fx/charges increase over a threshold bumps the revision but never re-approves", () => {
    const p = worth(150000, { status: "confirmed" });
    const a = amendOrder(p, { lines: p.lines, charges: { ...NO_CHARGES, freight: 900000 } }, founder, LATER, SEED);
    expect(a.status).toBe("confirmed");
    expect(a.revision).toBe(1);
  });

  it("records: swapping a line's material at the same count and total is not seen as an edit (no revision)", () => {
    const p = sent(1000);
    const a = amendOrder(p, { lines: [{ ...p.lines[0], materialId: "other" }] }, founder, LATER, SEED);
    expect(a.revision).toBeUndefined();
  });
});

/* ---------- AC: new access keys ---------- */

describe("edge: new access keys hold exactly the listed roles", () => {
  const ROLES_ALL = ["founder", "sourcing", "designer", "qc", "finance", "warehouse", "store", "auditor"] as const;
  it.each([
    ["approvals.manage", ["founder"]],
    ["po.approve", ["founder", "finance"]],
    ["template.manage", ["founder", "sourcing"]],
    ["template.approve", ["founder"]],
    ["priceList.manage", ["founder", "sourcing"]],
  ] as const)("%s → %j", (key, roles) => {
    expect(ROLES_ALL.filter((role) => can({ role }, key))).toEqual([...roles].sort((a, b) => ROLES_ALL.indexOf(a) - ROLES_ALL.indexOf(b)));
    expect(can({ role: "founder", status: "inactive" } as never, key)).toBe(false);
  });
});

describe("edge: approvedTotalInr", () => {
  it("is set to the rupee total on a direct send", () => {
    expect(submitOrSend(worth(199999), SEED, sourcing, AT).approvedTotalInr).toBe(199999);
  });
  it("is the rupee (not USD) total on a direct send of a foreign-currency order", () => {
    const usd = po({ currency: "USD", fxRate: 83.6, lines: [line({ qty: 1, rate: 2392 })] });
    expect(submitOrSend(usd, SEED, sourcing, AT).approvedTotalInr).toBe(199971);
  });
  it("is not set while waiting, nor after level 1 of 2; it is set on the final approval", () => {
    const p = submitOrSend(worth(1200000), SEED, sourcing, AT);
    expect(p.approvedTotalInr).toBeUndefined();
    const a = decideApproval(p, { type: "approve" }, founder, AT);
    expect(a.approvedTotalInr).toBeUndefined();
    expect(decideApproval(a, { type: "approve" }, finance, LATER).approvedTotalInr).toBe(1200000);
  });
  it.each([
    ["reject", { type: "reject", note: "no" }, founder],
    ["return", { type: "return", comment: "fix" }, founder],
    ["withdraw", { type: "withdraw" }, sourcing],
  ] as const)("is not set by %s", (_n, action, by) => {
    expect(decideApproval(submitOrSend(worth(300000), SEED, sourcing, AT), action, by, LATER).approvedTotalInr).toBeUndefined();
  });
  it("re-approval after an increase moves it up to the new total", () => {
    const approved = decideApproval(submitOrSend(worth(300000), SEED, sourcing, AT), { type: "approve" }, founder, AT);
    expect(approved.approvedTotalInr).toBe(300000);
    const up = amendOrder(approved, { lines: [line({ qty: 1, rate: 400000 })] }, founder, LATER, SEED);
    expect(up.approvedTotalInr).toBe(300000);
    expect(decideApproval(up, { type: "approve" }, founder, LATER).approvedTotalInr).toBe(400000);
  });
  it("a cut that stays sent does not lower it", () => {
    const approved = decideApproval(submitOrSend(worth(500000), SEED, sourcing, AT), { type: "approve" }, founder, AT);
    expect(amendOrder(approved, { lines: [line({ qty: 1, rate: 300000 })] }, founder, LATER, SEED).approvedTotalInr).toBe(500000);
  });
});
