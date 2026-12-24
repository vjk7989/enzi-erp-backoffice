import { afterEach, describe, expect, it } from "vitest";
import { ACTIONS, AREAS, ROLES, applyRight, can, canSee, rightProblem, setOverrideSource, type Right } from "./access";

const off = (role: Right["role"], kind: Right["kind"], key: string): Right => ({ role, kind, key, allowed: false });
const on = (role: Right["role"], kind: Right["kind"], key: string): Right => ({ ...off(role, kind, key), allowed: true });
const use = (rows: Right[]) => setOverrideSource(() => rows);
afterEach(() => use([]));

describe("editable rights", () => {
  it("with nothing stored, can and canSee are the default matrix, and every action's holder sees its area", () => {
    for (const { id: role } of ROLES) {
      for (const a of ACTIONS) {
        const held = (a.roles as readonly string[]).includes(role);
        expect(can({ role }, a.key), `${role} ${a.key}`).toBe(held);
        if (held) expect(canSee({ role }, a.area), `${role} sees ${a.area}`).toBe(true);
      }
      for (const a of AREAS) expect(canSee({ role }, a.id)).toBe((a.roles as readonly string[]).includes(role));
    }
  });

  it("refuses fixed rights and ignores a stored row for one", () => {
    const fixed = [
      off("founder", "action", "po.raise"),
      on("auditor", "action", "po.raise"),
      on("finance", "action", "users.manage"),
      off("designer", "action", "sample.approveDesigner"),
      off("designer", "action", "sample.approve"),
      on("finance", "action", "sample.approveFounder"),
      off("qc", "area", "today"),
      off("qc", "area", "attention"),
      off("qc", "area", "settings"),
    ];
    for (const change of fixed) expect(rightProblem([], change, []), change.key).toBeTruthy();
    use(fixed);
    expect(can({ role: "founder" }, "po.raise")).toBe(true);
    expect(can({ role: "auditor" }, "po.raise")).toBe(false);
    expect(can({ role: "finance" }, "users.manage")).toBe(false);
    expect(can({ role: "designer" }, "sample.approveDesigner")).toBe(true);
    expect(canSee({ role: "qc" }, "settings")).toBe(true);
  });

  it("turns an area's actions off with it, and needs the area for an action", () => {
    const rows = applyRight([], off("warehouse", "area", "buying"));
    use(rows);
    expect(canSee({ role: "warehouse" }, "buying")).toBe(false);
    expect(can({ role: "warehouse" }, "receipt.post")).toBe(false);
    expect(can({ role: "warehouse" }, "order.fulfil")).toBe(true);
    expect(rightProblem(rows, on("warehouse", "action", "receipt.post"), [])).toBe("Warehouse does not see Buying; turn that on first.");
  });

  it("refuses the last holder, and a role named in an active approval rule", () => {
    expect(rightProblem([], off("qc", "action", "inspection.reinspect"), [])).toContain("only role");
    expect(rightProblem([], off("qc", "area", "making"), [])).toContain("only role");
    const rule = { name: "Orders from ₹10,00,000", document: "po" as const, levels: ["finance" as const], active: true };
    const sentence = "Finance approves in rule Orders from ₹10,00,000; change the rule first.";
    expect(rightProblem([], off("finance", "action", "po.approve"), [rule])).toBe(sentence);
    expect(rightProblem([], off("finance", "area", "buying"), [rule])).toBe(sentence);
    expect(rightProblem([], off("finance", "action", "po.approve"), [{ ...rule, active: false }])).toBeUndefined();
  });

  it("removes the row when a right returns to its default", () => {
    const rows = applyRight([], on("sourcing", "action", "money.post"));
    expect(rows).toEqual([on("sourcing", "action", "money.post")]);
    expect(applyRight(rows, off("sourcing", "action", "money.post"))).toEqual([]);
  });

  it("still says no to switched-off accounts, unknown roles and unknown actions", () => {
    use([on("finance", "action", "po.raise"), on("finance", "action", "nope"), on("ghost" as never, "action", "po.raise")]);
    expect(can({ role: "finance", status: "inactive" }, "po.raise")).toBe(false);
    expect(can({ role: "ghost" as never }, "po.raise")).toBe(false);
    expect(can({ role: "finance" }, "nope")).toBe(false);
    expect(can(null, "po.raise")).toBe(false);
  });
});
