import { policy } from "@enzi/domain/policy";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { AUDIT_KEY, resetAll } from "./local-store";
import { POLICIES_KEY, savePolicy, usePolicies } from "./policies";
import { notifySessionChange } from "./users";

const founder = { role: "founder" } as const;
const KEY = "selling.returnWindowDays";

beforeEach(() => window.localStorage.clear());

describe("stored policies", () => {
  it("apply at once, re-render, are audited and go with a demo reset", async () => {
    const { result } = renderHook(() => usePolicies());
    await act(() => savePolicy(KEY, 20, founder));
    expect(result.current[KEY]).toBe(20);
    expect(policy(KEY)).toBe(20);
    await act(() => savePolicy(KEY, 25, founder));
    expect(policy(KEY)).toBe(25);
    expect(window.localStorage.getItem(AUDIT_KEY)).toContain('"store":"policies"');

    act(() => {
      resetAll();
      notifySessionChange();
    });
    expect(policy(KEY)).toBe(15);
    expect(result.current).toEqual({});
  });

  it("removes the row when the value goes back to the default", async () => {
    await savePolicy(KEY, 20, founder);
    await savePolicy(KEY, 15, founder);
    expect(window.localStorage.getItem(POLICIES_KEY)).toBe("[]");
  });

  it("refuses other roles and wrong values without changing anything", async () => {
    expect(await savePolicy(KEY, 20, { role: "finance" })).toBe("Only the founder can change policies.");
    expect(await savePolicy(KEY, -1, founder)).toBe("Enter a whole number from 0 to 365.");
    expect(window.localStorage.getItem(POLICIES_KEY)).toBeNull();
  });

  it("falls back to the default on corrupt data", () => {
    for (const raw of ["{", "{}", '[{"id":"selling.returnWindowDays","value":"20"}]']) {
      window.localStorage.setItem(POLICIES_KEY, raw);
      expect(policy(KEY)).toBe(15);
    }
  });
});
