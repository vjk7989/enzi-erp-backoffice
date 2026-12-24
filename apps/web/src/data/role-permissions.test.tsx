import { applyRight, can } from "@enzi/domain/access";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it } from "vitest";
import { AUDIT_KEY, resetAll } from "./local-store";
import { ROLE_PERMISSIONS_KEY, readRights, saveRights } from "./role-permissions";
import { SessionProvider, useSession } from "./session";
import { notifySessionChange } from "./users";

const grant = { role: "sourcing", kind: "action", key: "money.post", allowed: true } as const;
const sourcing = { role: "sourcing" } as const;
const wrapper = ({ children }: { children: ReactNode }) => <SessionProvider>{children}</SessionProvider>;

beforeEach(() => window.localStorage.clear());

describe("stored rights", () => {
  it("apply at once, re-render the session, are audited and go with a demo reset", async () => {
    let renders = 0;
    renderHook(() => (renders++, useSession()), { wrapper });
    const before = renders;
    await act(() => saveRights(applyRight(readRights(), grant)));
    expect(renders).toBeGreaterThan(before);
    expect(can(sourcing, "money.post")).toBe(true);
    expect(window.localStorage.getItem(AUDIT_KEY)).toContain('"store":"role-permissions"');

    act(() => {
      resetAll();
      notifySessionChange();
    });
    expect(can(sourcing, "money.post")).toBe(false);
  });

  it("removes the stored row when the right goes back to its default", async () => {
    await saveRights([grant]);
    await saveRights(applyRight(readRights(), { ...grant, allowed: false }));
    expect(window.localStorage.getItem(ROLE_PERMISSIONS_KEY)).toBe("[]");
  });

  it("falls back to the defaults on corrupt data", () => {
    for (const raw of ["{", "{}", '[{"role":"sourcing"}]']) {
      window.localStorage.setItem(ROLE_PERMISSIONS_KEY, raw);
      expect(readRights()).toEqual([]);
      expect(can(sourcing, "po.raise")).toBe(true);
    }
  });
});
