import { ROLES, can } from "@enzi/domain/access";
import type { SessionUser } from "@/src/data/session";
import { canManageStyles } from "./access";

const who = (role: string, status: "active" | "inactive" = "active") => ({ role, status }) as unknown as SessionUser;
const ALLOWED = ["founder", "sourcing"];

describe("canManageStyles (style.manage: founder + sourcing)", () => {
  it.each(ROLES.map((r) => r.id))("%s: allowed only if founder or sourcing, and agrees with can()", (role) => {
    expect(canManageStyles(who(role))).toBe(ALLOWED.includes(role));
    expect(canManageStyles(who(role))).toBe(can(who(role), "style.manage"));
  });

  it("exactly founder and sourcing are allowed", () => {
    expect(ROLES.map((r) => r.id).filter((role) => canManageStyles(who(role))).sort()).toEqual([...ALLOWED].sort());
  });

  it("denies no user, a null user, an inactive founder and an unknown role", () => {
    expect(canManageStyles(undefined)).toBe(false);
    expect(canManageStyles(null)).toBe(false);
    expect(canManageStyles(who("founder", "inactive"))).toBe(false);
    expect(canManageStyles(who("sourcing", "inactive"))).toBe(false);
    expect(canManageStyles(who("ghost"))).toBe(false);
  });
});
