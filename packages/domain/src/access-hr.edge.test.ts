// E39.1 edges: what every older role held before HR came, the four salary rights nobody can give away, and HR's own limits.
import { afterEach, describe, expect, it } from "vitest";
import { ACTIONS, AREAS, applyRight, can, canSee, rightProblem, setOverrideSource, type Right } from "./access";
import { USER_ROLES, type UserRole } from "./masters";

type OldRole = Exclude<UserRole, "hr">;
const OLD_ROLES = USER_ROLES.filter((r): r is OldRole => r !== "hr");

// Written down by hand from access.ts on main before E39.1, not read back from the code.
const AREAS_BEFORE: Record<OldRole, string> = {
  founder: "today attention buying stock warehouse making selling money reports settings",
  sourcing: "today attention buying stock warehouse making reports settings",
  designer: "today attention buying making settings",
  qc: "today attention buying stock warehouse making settings",
  finance: "today attention buying stock selling money reports settings",
  warehouse: "today attention buying stock warehouse selling settings",
  store: "today attention stock selling settings",
  support: "today attention stock selling settings",
  auditor: "today attention buying stock warehouse making selling money reports settings",
};
const ACTIONS_BEFORE: Record<OldRole, string> = {
  founder:
    "po.raise po.transition po.changePrice receipt.post invoice.match invoice.decide return.raise return.settle sample.manage sample.approveFounder sample.approve " +
    "requisition.raise requisition.approve requisition.override quote.manage quote.award supplier.manage supplier.approve material.manage contract.manage attention.seeAll " +
    "stock.adjust style.manage location.manage transfer.request transfer.dispatch transfer.receive transfer.resolve stock.move stock.count stock.release stockLevels.manage " +
    "users.manage approvals.manage policy.manage po.approve template.manage template.approve priceList.manage order.create order.change order.fulfil shipment.update " +
    "customer.manage salesReturn.manage salesReturn.inspect pos.sell till.review techpack.edit techpack.approve production.manage production.writeOff inspection.manage " +
    "inspection.record money.post journal.control period.close period.reopen payment.prepare payment.approve bank.verify adviser.confirm promotion.manage case.manage audit.view demo.reset",
  sourcing:
    "po.raise po.transition receipt.post invoice.match return.raise return.settle sample.manage requisition.raise requisition.approve quote.manage quote.award supplier.manage " +
    "material.manage contract.manage stock.adjust style.manage transfer.request stockLevels.manage template.manage priceList.manage production.manage inspection.manage demo.reset",
  designer: "sample.approveDesigner sample.approve requisition.raise techpack.edit demo.reset",
  qc: "requisition.raise stock.release inspection.manage inspection.record inspection.reinspect demo.reset",
  finance:
    "invoice.match invoice.decide return.raise return.settle requisition.raise stock.adjust po.approve till.review money.post period.close payment.prepare payment.approve " +
    "bank.verify adviser.confirm demo.reset",
  warehouse:
    "receipt.post return.raise requisition.raise transfer.request transfer.dispatch transfer.receive transfer.resolve stock.move stock.count order.fulfil shipment.update " +
    "salesReturn.inspect demo.reset",
  store: "transfer.request transfer.receive transfer.resolve stock.move stock.count customer.manage salesReturn.inspect pos.sell demo.reset",
  support: "order.create order.change shipment.update customer.manage salesReturn.manage case.manage demo.reset",
  auditor: "attention.seeAll audit.view",
};
// The only additions, from the table in section 3.
const AREAS_ADDED: Partial<Record<OldRole, string>> = { founder: "staff payroll", store: "staff" };
const ACTIONS_ADDED: Partial<Record<OldRole, string>> = { founder: "staff.manage staff.team trip.topUp pay.manage pay.approve", store: "staff.team" };

const list = (...texts: (string | undefined)[]) => texts.flatMap((t) => (t ? t.split(" ") : [])).sort();
const areasOf = (role: UserRole) => AREAS.filter((a) => canSee({ role }, a.id)).map((a) => a.id as string).sort();
const actionsOf = (role: UserRole) => ACTIONS.filter((a) => can({ role }, a.key)).map((a) => a.key as string).sort();

/** The rights no stored row may move, and who holds each. */
const FIXED = [
  { kind: "area", key: "payroll", holders: ["founder", "hr"], why: "Only the founder and HR see salaries." },
  { kind: "action", key: "pay.manage", holders: ["founder", "hr"], why: "Only the founder and HR see salaries." },
  { kind: "action", key: "pay.approve", holders: ["founder"], why: "Only the founder can do this." },
  { kind: "action", key: "trip.topUp", holders: ["founder"], why: "Only the founder can do this." },
] as const;
const holds = (role: UserRole, kind: Right["kind"], key: string) => (kind === "area" ? canSee({ role }, key) : can({ role }, key));

afterEach(() => setOverrideSource(() => []));

describe("the older roles after E39.1", () => {
  it.each(OLD_ROLES)("%s keeps exactly the rights it had, plus only what the section 3 table adds", (role) => {
    expect(areasOf(role)).toEqual(list(AREAS_BEFORE[role], AREAS_ADDED[role]));
    expect(actionsOf(role)).toEqual(list(ACTIONS_BEFORE[role], ACTIONS_ADDED[role]));
  });

  it("the console gained two areas and five actions and lost none", () => {
    const before = (table: Record<OldRole, string>) => [...new Set(list(...Object.values(table)))];
    expect(AREAS.map((a) => a.id as string).sort()).toEqual([...before(AREAS_BEFORE), "payroll", "staff"].sort());
    expect(ACTIONS.map((a) => a.key as string).sort()).toEqual([...before(ACTIONS_BEFORE), "pay.approve", "pay.manage", "staff.manage", "staff.team", "trip.topUp"].sort());
  });
});

describe("stored rows and the fixed rights", () => {
  it.each(FIXED)("a hand-made row cannot give $key to any other role", ({ kind, key, holders }) => {
    setOverrideSource(() => USER_ROLES.map((role) => ({ role, kind, key, allowed: true })));
    expect(USER_ROLES.filter((r) => holds(r, kind, key))).toEqual(holders);
  });

  it.each(FIXED)("a hand-made row cannot take $key away from who holds it", ({ kind, key, holders }) => {
    setOverrideSource(() => USER_ROLES.map((role) => ({ role, kind, key, allowed: false })));
    expect(USER_ROLES.filter((r) => holds(r, kind, key))).toEqual(holders);
  });

  it.each(FIXED)("asking for $key is refused with the sentence for every role on the roles page", ({ kind, key, why }) => {
    for (const role of USER_ROLES.filter((r) => r !== "founder" && r !== "auditor")) {
      for (const allowed of [true, false]) expect(rightProblem([], { role, kind, key, allowed }, []), `${role} ${allowed}`).toBe(why);
    }
    // These two have no editable right at all; what matters is that the answer is still no.
    for (const role of ["founder", "auditor"] as const) expect(rightProblem([], { role, kind, key, allowed: true }, []), role).toMatch(/cannot be changed/);
  });

  it("finance given the Staff area and both editable Staff rights still has no salary right and no top-up", () => {
    const rows = [
      { role: "finance", kind: "area", key: "staff", allowed: true },
      { role: "finance", kind: "action", key: "staff.manage", allowed: true },
      { role: "finance", kind: "action", key: "staff.team", allowed: true },
    ] satisfies Right[];
    let stored: Right[] = [];
    for (const change of rows) {
      expect(rightProblem(stored, change, [])).toBeUndefined();
      stored = applyRight(stored, change);
    }
    setOverrideSource(() => stored);
    expect(can({ role: "finance" }, "staff.manage")).toBe(true);
    for (const f of FIXED) {
      expect(holds("finance", f.kind, f.key), f.key).toBe(false);
      expect(rightProblem(stored, { role: "finance", kind: f.kind, key: f.key, allowed: true }, []), f.key).toBe(f.why);
    }
  });

  it("switching HR's Staff area off takes its two Staff rights and leaves Payroll", () => {
    const off: Right = { role: "hr", kind: "area", key: "staff", allowed: false };
    expect(rightProblem([], off, [])).toBeUndefined();
    const stored = applyRight([], off);
    setOverrideSource(() => stored);
    expect(areasOf("hr")).toEqual(["attention", "payroll", "settings", "today"]);
    expect(actionsOf("hr")).toEqual(["demo.reset", "pay.manage"]);
  });
});

describe("who is not HR", () => {
  it("a switched-off HR or founder account, a miscased role and nobody hold no salary right", () => {
    for (const who of [{ role: "hr", status: "inactive" }, { role: "founder", status: "inactive" }, { role: "HR" as UserRole }, null, undefined] as Parameters<typeof can>[0][]) {
      expect(canSee(who, "payroll")).toBe(false);
      expect(canSee(who, "staff")).toBe(false);
      for (const key of ["staff.manage", "staff.team", "trip.topUp", "pay.manage", "pay.approve"]) expect(can(who, key), key).toBe(false);
    }
  });
});
