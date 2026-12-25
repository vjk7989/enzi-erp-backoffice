import { policy } from "../policy";
import {
  ContractInputSchema,
  ContractSchema,
  contractAttention,
  contractStatus,
  daysLeft,
  renewalDraft,
  type Contract,
} from "./contract";

const TODAY = "2026-12-10";

/** YYYY-MM-DD that is `n` days after `from` (UTC calendar). */
const plus = (from: string, n: number) => new Date(Date.parse(`${from}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

const make = (over: Partial<Contract> = {}): Contract => ({
  id: "ct-1",
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
  title: "Jersey rate agreement",
  supplierId: "sup-1",
  ownerId: "usr-1",
  startDate: "2026-01-01",
  endDate: "2026-12-31",
  ...over,
});

describe("contractStatus boundaries (expiring = end ≤ 60 days)", () => {
  it("uses 60 as the threshold", () => {
    expect(policy("buying.contractExpiringDays")).toBe(60);
  });

  it.each([
    [61, "active"],
    [60, "expiring"],
    [59, "expiring"],
    [1, "expiring"],
    [0, "expiring"],
    [-1, "expired"],
    [-400, "expired"],
  ] as const)("end date %i days from today is %s", (n, want) => {
    const c = make({ endDate: plus(TODAY, n) });
    expect(daysLeft(c, TODAY)).toBe(n);
    expect(contractStatus(c, TODAY)).toBe(want);
  });

  it("an end date equal to today still runs today, so it is expiring with 0 days left", () => {
    const c = make({ endDate: TODAY });
    expect(daysLeft(c, TODAY)).toBe(0);
    expect(contractStatus(c, TODAY)).toBe("expiring");
  });

  it("renewed wins over expired and expiring", () => {
    expect(contractStatus(make({ endDate: plus(TODAY, -30), renewedToId: "ct-2" }), TODAY)).toBe("renewed");
    expect(contractStatus(make({ endDate: plus(TODAY, 10), renewedToId: "ct-2" }), TODAY)).toBe("renewed");
    expect(contractStatus(make({ endDate: plus(TODAY, 300), renewedToId: "ct-2" }), TODAY)).toBe("renewed");
  });

  it("an empty renewedToId does not count as renewed", () => {
    expect(contractStatus(make({ endDate: plus(TODAY, -1), renewedToId: "" }), TODAY)).toBe("expired");
  });
});

describe("contract dates and time zones", () => {
  it("counts whole calendar days across a month and a year boundary", () => {
    expect(daysLeft(make({ endDate: "2027-01-01" }), "2026-12-31")).toBe(1);
    expect(daysLeft(make({ endDate: "2026-03-01" }), "2026-02-28")).toBe(1);
    expect(daysLeft(make({ endDate: "2028-03-01" }), "2028-02-28")).toBe(2);
  });

  it("does not depend on the process time zone (dates are calendar days)", () => {
    // 60 days spans the Indian and European DST-free/DST periods; the answer must stay integral.
    expect(daysLeft(make({ endDate: "2026-05-01" }), "2026-03-02")).toBe(60);
    expect(contractStatus(make({ endDate: "2026-05-01" }), "2026-03-02")).toBe("expiring");
    expect(Number.isInteger(daysLeft(make({ endDate: "2026-10-31" }), "2026-03-01"))).toBe(true);
  });
});

describe("ContractSchema and ContractInputSchema", () => {
  it("accepts a one-day contract (start equals end)", () => {
    expect(ContractSchema.safeParse(make({ startDate: TODAY, endDate: TODAY })).success).toBe(true);
  });

  it("refuses a start after the end, on endDate, with the sentence", () => {
    const r = ContractSchema.safeParse(make({ startDate: "2026-06-02", endDate: "2026-06-01" }));
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]).toMatchObject({ path: ["endDate"], message: "The end date cannot be before the start date" });
  });

  it("the input schema applies the same rule and does not need id or timestamps", () => {
    const { id: _id, createdAt: _c, updatedAt: _u, ...input } = make();
    expect(ContractInputSchema.safeParse(input).success).toBe(true);
    expect(ContractInputSchema.safeParse({ ...input, startDate: "2027-01-01" }).success).toBe(false);
  });

  it("refuses a date that is not YYYY-MM-DD", () => {
    expect(ContractSchema.safeParse(make({ endDate: "31/12/2026" })).success).toBe(false);
    expect(ContractSchema.safeParse(make({ startDate: "" })).success).toBe(false);
  });

  it("refuses a negative value and accepts zero", () => {
    expect(ContractSchema.safeParse(make({ valueInr: -1 })).success).toBe(false);
    expect(ContractSchema.safeParse(make({ valueInr: 0 })).success).toBe(true);
  });
});

describe("renewalDraft", () => {
  it("starts the day after the end and links back to the old contract", () => {
    const d = renewalDraft(make({ id: "ct-old", valueInr: 100, terms: "Net 45" }));
    expect(d).toMatchObject({ startDate: "2027-01-01", renewedFromId: "ct-old", valueInr: 100, terms: "Net 45", supplierId: "sup-1", ownerId: "usr-1" });
    expect(d).not.toHaveProperty("renewedToId");
    expect(d).not.toHaveProperty("id");
  });

  it("a one-day contract renews into the next single day", () => {
    const d = renewalDraft(make({ startDate: "2026-12-10", endDate: "2026-12-10" }));
    expect(d.startDate).toBe("2026-12-11");
    expect(d.endDate).toBe("2026-12-11");
  });

  it("crosses a month end", () => {
    const d = renewalDraft(make({ startDate: "2026-01-01", endDate: "2026-01-31" }));
    expect(d.startDate).toBe("2026-02-01");
    expect(ContractInputSchema.safeParse(d).success).toBe(true);
  });

  it("the draft is itself a valid contract input", () => {
    expect(ContractInputSchema.safeParse(renewalDraft(make())).success).toBe(true);
  });

  it("a calendar-year contract in a leap year renews into the next calendar year", () => {
    // 2028 has 366 days; the next period should be 2029, not run into 1 Jan 2030.
    const d = renewalDraft(make({ startDate: "2028-01-01", endDate: "2028-12-31" }));
    expect(d.startDate).toBe("2029-01-01");
    expect(d.endDate).toBe("2029-12-31");
  });

  it("the renewed next period of an expiring contract is active today", () => {
    const old = make({ endDate: plus(TODAY, 20), startDate: plus(TODAY, -344) });
    const next = { ...renewalDraft(old), id: "ct-2", createdAt: "", updatedAt: "" };
    expect(contractStatus(next, TODAY)).toBe("active");
  });
});

describe("contractAttention", () => {
  it("raises nothing for an active or a renewed contract", () => {
    expect(contractAttention(make({ endDate: plus(TODAY, 61) }), "Shree", TODAY)).toBeUndefined();
    expect(contractAttention(make({ endDate: plus(TODAY, 5), renewedToId: "ct-2" }), "Shree", TODAY)).toBeUndefined();
    expect(contractAttention(make({ endDate: plus(TODAY, -5), renewedToId: "ct-2" }), "Shree", TODAY)).toBeUndefined();
  });

  it("raises a warning at exactly 60 days, pointing at the record and its owner", () => {
    const a = contractAttention(make({ id: "ct-9", endDate: plus(TODAY, 60) }), "Shree", TODAY);
    expect(a).toEqual({
      id: "contract-ct-9",
      kind: "contract-expiring",
      title: "Shree contract ends in 60 days",
      detail: "Jersey rate agreement",
      recordHref: "/buying/contracts/view?id=ct-9",
      ownerId: "usr-1",
      dueAt: plus(TODAY, 60),
      severity: "warning",
    });
  });

  it("is critical at 14 days and a warning at 15", () => {
    expect(contractAttention(make({ endDate: plus(TODAY, 14) }), "S", TODAY)?.severity).toBe("critical");
    expect(contractAttention(make({ endDate: plus(TODAY, 15) }), "S", TODAY)?.severity).toBe("warning");
  });

  it("is critical once ended, with a sentence that says so", () => {
    const a = contractAttention(make({ endDate: plus(TODAY, -1) }), "Shree", TODAY);
    expect(a?.severity).toBe("critical");
    expect(a?.title).toBe("Shree contract has ended");
  });

  it("does not say '1 days' the day before the end (voice: numbers with their unit)", () => {
    const a = contractAttention(make({ endDate: plus(TODAY, 1) }), "Shree", TODAY);
    expect(a?.title).not.toMatch(/\b1 days\b/);
  });

  it("does not say 'ends in 0 days' on the last day", () => {
    const a = contractAttention(make({ endDate: TODAY }), "Shree", TODAY);
    expect(a).toBeDefined();
    expect(a?.title).not.toMatch(/\b0 days\b/);
  });
});
