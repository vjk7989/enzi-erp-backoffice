// E38.8 edges: the founding multiplier and the founding member limit are policies, read when a sale or an enrolment happens.
import { afterEach, describe, expect, it } from "vitest";
import { policy, policyProblem, setPolicySource, type PolicyKey } from "../policy";
import { DEMO_OTP, enrol, type Customer, type Member } from "./customer";
import { balance, earn, forReturn, type PointEntry } from "./loyalty";

const TIMES = "selling.foundingPointsTimes";
const MEMBERS = "selling.foundingMembers";
const change = (values: Partial<Record<PolicyKey, number>>) => setPolicySource(() => values);
afterEach(() => change({}));

const DAY = "2026-12-11";
const sale = (paid: number, tier: Member["tier"] = "founding", ref = "OLD", at = DAY) => earn("c1", paid, tier, ref, at);
const points = (paid: number, tier: Member["tier"] = "founding") => sale(paid, tier)?.points ?? 0;

describe("points a founding member earns", () => {
  it("the defaults change no amount: ₹2,500 is 50 points for a founding member and 25 for another", () => {
    expect([points(2500), points(2500, "member")]).toEqual([50, 25]);
    expect([points(99.99), points(100), points(199.99)]).toEqual([0, 2, 2]);
  });

  it("the multiplier applies to whole points, only for the founding tier, at 1, 3 and 10", () => {
    for (const [times, founding] of [[1, 25], [3, 75], [10, 250]]) {
      change({ [TIMES]: times });
      expect([points(2500), points(2599.99), points(2500, "member")], `${times}`).toEqual([founding, founding, 25]);
      expect(sale(99.99), `${times}`).toBeNull();
    }
    change({ [TIMES]: 3, "selling.rupeesPerPoint": 1000 });
    expect(points(2500)).toBe(6); // 2 whole points × 3, not 2.5 × 3
  });

  it("after a change to 3, the old sale gives back its 50 in full and in parts, and the new sale its 75", () => {
    const old = sale(2500)!;
    change({ [TIMES]: 3 });
    const all: PointEntry[] = [old, sale(2500, "founding", "NEW", "2026-12-12")!];
    expect(balance(all, "c1", "2026-12-12")).toBe(125);
    const back = (entries: PointEntry[], orderRef: string, returnedValue: number, previouslyReturnedValue = 0) =>
      forReturn(entries, { customerId: "c1", orderRef, orderValue: 2500, returnedValue, previouslyReturnedValue, at: "2026-12-13" });
    expect(back(all, "OLD", 2500)).toMatchObject([{ kind: "reverse", points: 50, ref: "OLD" }]);
    expect(back(all, "NEW", 2500)).toMatchObject([{ kind: "reverse", points: 75, ref: "NEW" }]);

    const part = back(all, "OLD", 1000);
    expect(part).toMatchObject([{ points: 20 }]);
    change({ [TIMES]: 1 }); // changed again between the two returns
    const rest = back([...all, ...part], "OLD", 1500, 1000);
    expect(rest).toMatchObject([{ points: 30 }]);
    expect(balance([...all, ...part, ...rest], "c1", "2026-12-13")).toBe(75);
  });
});

describe("the founding member limit", () => {
  const join = (memberCount: number, customer: Customer = { id: "c1", phone: "+919820012345", addresses: [] }) =>
    enrol(customer, DEMO_OTP, { via: "store", consent: { whatsapp: true, email: false }, preferredChannel: "whatsapp", memberCount, now: new Date(2026, 11, 11, 10) });
  const tier = (memberCount: number) => {
    const r = join(memberCount);
    return r.ok ? r.customer.member?.tier : r.error;
  };

  it("the member who fills the limit is founding and the next is not, at 500, 1 and 501; 0 gives none", () => {
    expect([tier(499), tier(500)]).toEqual(["founding", "member"]); // the 500th and the 501st
    change({ [MEMBERS]: 1 });
    expect([tier(0), tier(1)]).toEqual(["founding", "member"]);
    change({ [MEMBERS]: 501 });
    expect([tier(500), tier(501)]).toEqual(["founding", "member"]);
    change({ [MEMBERS]: 0 });
    expect([tier(0), tier(1)]).toEqual(["member", "member"]);
  });

  it("lowered below the current number: a founding member stays one, still earns double and cannot join again", () => {
    const joined = join(10);
    if (!joined.ok) throw new Error(joined.error);
    const before = structuredClone(joined.customer);
    change({ [MEMBERS]: 5 });
    expect(tier(11)).toBe("member");
    expect(join(11, joined.customer)).toEqual({ ok: false, error: "Already a member" });
    expect(joined.customer).toEqual(before);
    expect(points(2500, joined.customer.member!.tier)).toBe(50);
  });
});

describe("values that are not allowed", () => {
  it.each([
    [TIMES, [1.5, 2.01, 0, -1, 11, Number.NaN], [1, 10], "Enter a whole number from 1 to 10.", 2],
    [MEMBERS, [0.5, -1, 100001, Number.NaN], [0, 100000], "Enter a whole number from 0 to 100000.", 500],
  ] as const)("%s: refused with a sentence, and the default applies when one is stored", (key, wrong, right, error, normal) => {
    for (const value of right) expect(policyProblem(key, value), `${value}`).toBeUndefined();
    for (const value of wrong) {
      expect(policyProblem(key, value), `${value}`).toBe(error);
      change({ [key]: value });
      expect(policy(key), `${value}`).toBe(normal);
      expect(points(2500), `${value}`).toBe(50);
    }
  });
});
