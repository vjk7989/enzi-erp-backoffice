import { can } from "@enzi/domain/access";
import { ApprovalRuleSchema, approvePermission, currentLevel, type ApprovalRule } from "@enzi/domain/procurement/approvals";
import { PurchaseOrderSchema, poRequiredLevels, poTotals, type PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import { describe, expect, it } from "vitest";

import rulesSeed from "./buying/approval-rules.json";
import posSeed from "./buying/purchase-orders.json";
import users from "./users.json";

/* Edge cases for SB1.1: the approval seed is consistent with the rules, the users and the PO schema. */

const stamp = { createdAt: "2026-12-10T00:00:00.000Z", updatedAt: "2026-12-10T00:00:00.000Z" };
const rules = rulesSeed.map((r) => ApprovalRuleSchema.parse({ ...r, ...stamp })) as ApprovalRule[];
const pos = posSeed.map((p) => PurchaseOrderSchema.parse({ ...p, ...stamp })) as PurchaseOrder[];
const byId = (id: string) => pos.find((p) => p.id === id)!;
const userById = (id: string) => users.find((u) => u.id === id);
const userByName = (name: string) => users.find((u) => u.name === name);

describe("edge: seeded approval rules", () => {
  it("are the four accepted demo rules, all active, without timestamps", () => {
    expect(rules.map((r) => [r.document, r.minValueInr, r.maxValueInr, r.levels, r.active])).toEqual([
      ["po", 200000, undefined, ["founder"], true],
      ["po", 1000000, undefined, ["founder", "finance"], true],
      ["template", 0, undefined, ["founder"], true],
      ["work-order", 100000, undefined, ["founder"], true],
    ]);
    for (const r of rulesSeed) {
      expect(r).not.toHaveProperty("createdAt");
      expect(r).not.toHaveProperty("updatedAt");
    }
  });

  it("ids are unique", () => {
    expect(new Set(rules.map((r) => r.id)).size).toBe(rules.length);
  });

  it("every level role holds the approve action for the rule's document", () => {
    for (const r of rules) for (const role of r.levels) expect(can({ role }, approvePermission(r.document)), `${r.id} ${role}`).toBe(true);
  });
});

describe("edge: seeded orders waiting for approval", () => {
  it("exactly po-sg-000009 and po-in-000220 are pending", () => {
    expect(pos.filter((p) => p.status === "pending-approval").map((p) => p.id).sort()).toEqual(["po-in-000220", "po-sg-000009"]);
  });

  it("po-sg-000009 (USD) is worth between ₹2,00,000 and ₹10,00,000 in rupees, needs [founder], and waits at level 1", () => {
    const p = byId("po-sg-000009");
    const inr = poTotals(p).totalInr;
    expect(inr).toBeGreaterThanOrEqual(200000);
    expect(inr).toBeLessThan(1000000);
    expect(poRequiredLevels(p, rules)).toEqual(["founder"]);
    expect(p.approval?.levels.map((l) => l.role)).toEqual(["founder"]);
    expect(p.approval?.outcome).toBe("pending");
    expect(currentLevel(p.approval!)).toBe(0);
  });

  it("po-in-000220 needs [founder, finance], the founder has approved and finance is pending", () => {
    const p = byId("po-in-000220");
    expect(poTotals(p).totalInr).toBeGreaterThanOrEqual(1000000);
    expect(poRequiredLevels(p, rules)).toEqual(["founder", "finance"]);
    const a = p.approval!;
    expect(a.levels.map((l) => [l.role, l.status])).toEqual([
      ["founder", "approved"],
      ["finance", "pending"],
    ]);
    expect(userByName(a.levels[0].by!)?.role).toBe("founder");
    expect(a.levels[0].at! >= a.submittedAt).toBe(true);
    expect(currentLevel(a)).toBe(1);
  });

  it.each(["po-sg-000009", "po-in-000220"])("%s: submitter is a real user who may send orders; round revision matches the order", (id) => {
    const p = byId(id);
    const submitter = userById(p.approval!.submittedBy);
    expect(submitter).toBeDefined();
    expect(can(submitter as never, "po.transition")).toBe(true);
    expect(p.approval!.revision).toBe(p.revision ?? 0);
  });

  it.each(["po-sg-000009", "po-in-000220"])("%s: order history and approval history are newest first and agree on the submit time", (id) => {
    const p = byId(id);
    const sorted = (xs: { at: string }[]) => xs.every((x, i) => i === 0 || xs[i - 1].at >= x.at);
    expect(sorted(p.history)).toBe(true);
    expect(sorted(p.approval!.history)).toBe(true);
    expect(p.history.some((h) => h.at === p.approval!.submittedAt && h.text.startsWith("Sent for approval"))).toBe(true);
    expect(p.approval!.history.at(-1)!.at).toBe(p.approval!.submittedAt);
  });

  it("no seeded order that is not pending carries a pending approval round", () => {
    for (const p of pos) if (p.status !== "pending-approval") expect(p.approval?.outcome === "pending", p.id).toBe(false);
  });
});
