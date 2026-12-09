import type { UserRole } from "@enzi/domain";
import { USER_ROLES } from "@enzi/domain";
import { describe, expect, it } from "vitest";
import { can, type Action } from "./permissions";

const allowed: Record<Action, UserRole[]> = {
  "po.raise": ["sourcing", "founder"],
  "po.changePrice": ["founder"],
  "sample.approve": ["designer", "founder"],
  "stock.adjust": ["founder", "sourcing", "finance"],
};

describe("can: full role x action matrix", () => {
  for (const [action, roles] of Object.entries(allowed) as Array<[Action, UserRole[]]>) {
    for (const role of USER_ROLES) {
      const expected = roles.includes(role);
      it(`${role} ${expected ? "may" : "may not"} ${action}`, () => {
        expect(can({ role }, action)).toBe(expected);
      });
    }
  }
});

describe("can: rejection paths", () => {
  it("undefined user returns false for every action", () => {
    for (const action of Object.keys(allowed) as Action[]) expect(can(undefined, action)).toBe(false);
  });
  it("null user returns false", () => {
    expect(can(null as never, "po.raise")).toBe(false);
  });
  it("unknown role returns false", () => {
    expect(can({ role: "admin" as UserRole }, "po.raise")).toBe(false);
  });
  it("role with different case returns false", () => {
    expect(can({ role: "Founder" as UserRole }, "po.raise")).toBe(false);
  });
  it("unknown action returns false (founder)", () => {
    expect(can({ role: "founder" }, "po.delete" as Action)).toBe(false);
  });
  it("empty-string action returns false", () => {
    expect(can({ role: "founder" }, "" as Action)).toBe(false);
  });
  it("prototype-key action returns false", () => {
    expect(can({ role: "founder" }, "toString" as Action)).toBe(false);
  });
  it("unknown action with undefined user returns false", () => {
    expect(can(undefined, "nope" as Action)).toBe(false);
  });
});
