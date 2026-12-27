// E36.1 edges: defaults, ranges, decimals and the fixed right for the policy register (ADR-240).
import { afterEach, describe, expect, it } from "vitest";
import { ROLES, can, rightProblem, setOverrideSource, type Right } from "./access";
import { POLICIES, policy, policyProblem, setPolicySource, type PolicyKey } from "./policy";

// Written out from section 2 of docs/bmad/epics/e36-policies.md, section E38.8 of e38-leftovers.md, section E35.3 of e35-store-sales-topup.md and story E33.9 of e33-incoming-shipments.md, not read back from policy.ts.
const SPEC: Record<PolicyKey, [label: string, value: number]> = {
  "invoice.tolerancePct": ["Invoice difference allowed (%)", 0.5],
  "invoice.toleranceInr": ["Invoice difference allowed on rupee orders (₹)", 500],
  "buying.overIssuePct": ["Extra material a factory may get (%)", 5],
  "buying.contractExpiringDays": ["Warn before a contract ends (days)", 60],
  "buying.claimWithinDays": ["Claim on a delivery within (days)", 3],
  "stock.countDecideDays": ["Decide on a stock count within (days)", 2],
  "selling.onlineBuffer": ["Pieces kept back from the website", 2],
  "selling.returnWindowDays": ["Customer returns accepted for (days)", 15],
  "selling.deliveryAttempts": ["Delivery attempts before return", 3],
  "selling.lostAfterDays": ["Parcel may be lost after (days without news)", 10],
  "selling.shipWithinDays": ["Ship a paid order within (days)", 2],
  "selling.rupeesPerPoint": ["Rupees spent for one loyalty point", 100],
  "selling.foundingPointsTimes": ["Founding members earn points times", 2],
  "selling.foundingMembers": ["Founding members at launch", 500],
  "selling.goodwillCap": ["Goodwill credit per customer in 30 days (₹)", 1000],
  "money.overdueCriticalDays": ["Overdue bill turns critical after (days)", 30],
  "quality.fabricPointsLimit": ["Fabric points allowed per 100 m²", 40],
};
const KEYS = Object.keys(SPEC) as PolicyKey[];
const PCT: PolicyKey = "invoice.tolerancePct";

afterEach(() => {
  setPolicySource(() => ({}));
  setOverrideSource(() => []);
});

describe("policy register, edges", () => {
  it("has exactly the spec's keys, names and defaults", () => {
    expect(Object.fromEntries(Object.entries(POLICIES).map(([key, p]) => [key, [p.label, p.default]]))).toEqual(SPEC);
    for (const key of KEYS) expect(policy(key), key).toBe(SPEC[key][1]);
  });

  it("allows both ends of every range and refuses one step past either end", () => {
    for (const key of KEYS) {
      const { min, max } = POLICIES[key];
      const step = key === PCT ? 0.01 : 1;
      for (const value of [min, max]) {
        expect(policyProblem(key, value), `${key} ${value}`).toBeUndefined();
        setPolicySource(() => ({ [key]: value }));
        expect(policy(key), `${key} ${value}`).toBe(value);
      }
      for (const value of [min - step, max + step]) {
        expect(policyProblem(key, value), `${key} ${value}`).toMatch(new RegExp(`from ${min} to ${max}\\.$`));
        setPolicySource(() => ({ [key]: value }));
        expect(policy(key), `${key} ${value}`).toBe(SPEC[key][1]);
      }
    }
  });

  it("days without news before a parcel may be lost: 1 and 60 are allowed, 0 and 61 are not", () => {
    for (const value of [1, 60]) expect(policyProblem("selling.lostAfterDays", value), `${value}`).toBeUndefined();
    for (const value of [0, 61]) expect(policyProblem("selling.lostAfterDays", value), `${value}`).toBe("Enter a whole number from 1 to 60.");
  });

  it("takes two decimals on the invoice percent, whatever their binary form, and no more", () => {
    for (const value of [0.29, 0.57, 1.1, 8.2, 9.99]) expect(policyProblem(PCT, value), `${value}`).toBeUndefined();
    for (const value of [1.005, 0.1 + 0.2, 0.001, 1e-7]) expect(policyProblem(PCT, value), `${value}`).toBe("Enter a number with up to 2 decimals from 0 to 10.");
  });

  it("refuses a fraction on every other policy", () => {
    for (const key of KEYS.filter((k) => k !== PCT)) expect(policyProblem(key, SPEC[key][1] + 0.5), key).toMatch(/^Enter a whole number/);
  });

  it("refuses NaN and both infinities, and a source that holds them gives the default", () => {
    for (const key of KEYS) {
      for (const value of [Number.NaN, Infinity, -Infinity]) {
        expect(policyProblem(key, value), `${key} ${value}`).toBeTruthy();
        setPolicySource(() => ({ [key]: value }));
        expect(policy(key), `${key} ${value}`).toBe(SPEC[key][1]);
      }
    }
  });

  it("asks the source on every call, and one bad value does not spoil the others", () => {
    let days = 20;
    setPolicySource(() => ({ "selling.returnWindowDays": days, "selling.shipWithinDays": 0 }));
    expect(policy("selling.returnWindowDays")).toBe(20);
    days = 0;
    expect(policy("selling.returnWindowDays")).toBe(0);
    expect(policy("selling.shipWithinDays")).toBe(2);
  });
});

describe("policy.manage", () => {
  it("stays with the founder: no other role can be given it, and a stored row that grants it is ignored", () => {
    const others = ROLES.map((r) => r.id).filter((r) => r !== "founder");
    const grants: Right[] = others.map((role) => ({ role, kind: "action", key: "policy.manage", allowed: true }));
    setOverrideSource(() => [...grants, { role: "founder", kind: "action", key: "policy.manage", allowed: false }]);
    for (const grant of grants) {
      expect(rightProblem([], grant, []), grant.role).toBeTruthy();
      expect(can({ role: grant.role }, "policy.manage"), grant.role).toBe(false);
    }
    expect(rightProblem([], grants.find((g) => g.role === "finance")!, [])).toBe("Only the founder can change policies.");
    expect(can({ role: "founder" }, "policy.manage")).toBe(true);
    expect(can({ role: "founder", status: "inactive" }, "policy.manage")).toBe(false);
  });
});
