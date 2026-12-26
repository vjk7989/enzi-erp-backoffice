import { afterEach, describe, expect, it } from "vitest";
import { POLICIES, policy, policyProblem, setPolicySource, type PolicyKey } from "./policy";

const KEYS = Object.keys(POLICIES) as PolicyKey[];
afterEach(() => setPolicySource(() => ({})));

describe("policy", () => {
  it("has 13 limits, each with an allowed default that applies when nothing is stored", () => {
    expect(KEYS).toHaveLength(13);
    for (const key of KEYS) {
      expect(policyProblem(key, POLICIES[key].default), key).toBeUndefined();
      expect(policy(key), key).toBe(POLICIES[key].default);
    }
  });

  it("uses a stored value, and ignores one that fails its check", () => {
    setPolicySource(() => ({ "selling.returnWindowDays": 20, "selling.deliveryAttempts": 0 }));
    expect(policy("selling.returnWindowDays")).toBe(20);
    expect(policy("selling.deliveryAttempts")).toBe(3);
  });

  it("says why a value is not allowed", () => {
    expect(policyProblem("invoice.tolerancePct", 0.25)).toBeUndefined();
    expect(policyProblem("invoice.tolerancePct", 0.255)).toBe("Enter a number with up to 2 decimals from 0 to 10.");
    for (const value of [0, 1.5, 11, Number.NaN]) {
      expect(policyProblem("selling.deliveryAttempts", value), `${value}`).toBe("Enter a whole number from 1 to 10.");
    }
  });
});
