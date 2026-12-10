import { ROLES } from "@enzi/domain/access";
import type { SessionUser } from "@/src/data/session";
import { canManageStyles } from "./access";

const who = (role: string, status: "active" | "inactive" = "active") => ({ role, status }) as unknown as SessionUser;

describe("canManageStyles (style.manage not yet in the catalogue)", () => {
  it.each(ROLES.map((r) => r.id))("denies %s for now", (role) => {
    expect(canManageStyles(who(role))).toBe(false);
  });

  it("denies no user, a null user and a switched-off founder", () => {
    expect(canManageStyles(undefined)).toBe(false);
    expect(canManageStyles(null)).toBe(false);
    expect(canManageStyles(who("founder", "inactive"))).toBe(false);
  });
});
