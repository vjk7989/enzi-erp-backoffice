import { ACTIONS, AREAS, can, canSee, rightProblem } from "./access";
import { USER_ROLES, type UserRole } from "./masters";

const sees = (role: UserRole) => AREAS.filter((a) => canSee({ role }, a.id)).map((a) => a.id);
const who = (action: string) => USER_ROLES.filter((role) => can({ role }, action));

describe("HR and salaries (E39.1)", () => {
  it("HR sees its five areas; only founder and HR see Payroll; a store manager also sees Staff", () => {
    expect(sees("hr")).toEqual(["today", "attention", "staff", "payroll", "settings"]);
    expect(USER_ROLES.filter((r) => canSee({ role: r }, "staff"))).toEqual(["founder", "store", "hr"]);
    expect(USER_ROLES.filter((r) => canSee({ role: r }, "payroll"))).toEqual(["founder", "hr"]);
  });

  it("gives each new right to the people in the table, and HR nothing else but the demo reset", () => {
    expect(who("staff.manage")).toEqual(["founder", "hr"]);
    expect(who("staff.team")).toEqual(["founder", "store", "hr"]);
    expect(who("trip.topUp")).toEqual(["founder"]);
    expect(who("pay.manage")).toEqual(["founder", "hr"]);
    expect(who("pay.approve")).toEqual(["founder"]);
    expect(ACTIONS.filter((a) => can({ role: "hr" }, a.key)).map((a) => a.key)).toEqual(["staff.manage", "staff.team", "pay.manage", "demo.reset"]);
  });

  it.each([
    ["area", "payroll", "Only the founder and HR see salaries."],
    ["action", "pay.manage", "Only the founder and HR see salaries."],
    ["action", "pay.approve", "Only the founder can do this."],
    ["action", "trip.topUp", "Only the founder can do this."],
  ] as const)("the roles page cannot give %s %s to finance, and a stored row is ignored", (kind, key, message) => {
    expect(rightProblem([], { role: "finance", kind, key, allowed: true }, [])).toBe(message);
  });
});
