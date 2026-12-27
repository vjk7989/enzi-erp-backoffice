// E39.2 edges: the refusals at their limits, whose team someone is in, and what a staff record can never hold.
import { afterEach, describe, expect, it } from "vitest";
import { setOverrideSource } from "../access";
import { CompanySchema, LocationSchema } from "../masters";
import { StaffSchema, employedOn, inMyTeam, nextStaffNumber, staffHistory, staffProblem, type Staff, type StaffInput } from "./staff";

const stamp = { createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" };
const company = (id: string, name: string, country: string, currency: string) => CompanySchema.parse({ id, name, country, currency, ...stamp });
const companies = [company("co-in", "ENZI India", "India", "INR"), company("co-sg", "ENZI Singapore", "Singapore", "SGD")];
const place = (id: string, kind: string, country: string) => LocationSchema.parse({ id, name: id, kind, country, city: "X", status: "active", ...stamp });
const places = [place("store", "store", "India"), place("sg", "office", "Singapore"), place("mill", "mill", "India")];
const ok: StaffInput = { name: "Asha Test", companyId: "co-in", locationId: "store", job: "Sales", type: "full-time", joinedOn: "2026-02-10", weeklyOff: [0], paidLeaveDays: 18 };
const why = (patch: Partial<StaffInput>) => staffProblem({ ...ok, ...patch }, places, companies);
const saved: Staff = { ...ok, ...stamp, id: "emp-1", number: "EMP-0001", history: [] };

afterEach(() => setOverrideSource(() => []));

describe("staffProblem", () => {
  it("leaving on the joining day is allowed and counts as one day employed; the day before is refused", () => {
    expect(why({ leftOn: "2026-02-10" })).toBeUndefined();
    expect(["2026-02-09", "2026-02-10", "2026-02-11"].map((d) => employedOn({ joinedOn: "2026-02-10", leftOn: "2026-02-10" }, d))).toEqual([false, true, false]);
    expect(why({ leftOn: "2026-02-09" })).toBe("The leaving date cannot be before the joining date.");
  });

  it("the place must be in the company's country, both ways round", () => {
    expect(why({ companyId: "co-sg", locationId: "sg" })).toBeUndefined();
    expect(why({ companyId: "co-sg" })).toBe("store is not in Singapore, where ENZI Singapore is.");
    expect(why({ locationId: "sg" })).toBe("sg is not in India, where ENZI India is.");
  });

  it("empty and unknown values are refused, and paid leave is a whole number from 0 to 365", () => {
    for (const patch of [{ name: "  " }, { job: "" }, { companyId: "" }, { companyId: "co-x" }, { locationId: "" }, { locationId: "gone" }, { joinedOn: "" }]) expect(why(patch), JSON.stringify(patch)).toBeTruthy();
    for (const paidLeaveDays of [-1, 366, 1.5, NaN]) expect(why({ paidLeaveDays }), String(paidLeaveDays)).toBeTruthy();
    for (const paidLeaveDays of [0, 365]) expect(why({ paidLeaveDays }), String(paidLeaveDays)).toBeUndefined();
  });
});

describe("inMyTeam", () => {
  it("a store manager without a store, or switched off, works with nobody", () => {
    expect(inMyTeam({ role: "store" }, { locationId: "store" })).toBe(false);
    expect(inMyTeam({ role: "store", locationId: "store", status: "inactive" }, { locationId: "store" })).toBe(false);
  });

  it("goes by the right to see Staff: taken from HR it closes, given to finance it opens", () => {
    setOverrideSource(() => [
      { role: "hr", kind: "area", key: "staff", allowed: false },
      { role: "finance", kind: "area", key: "staff", allowed: true },
    ]);
    expect(inMyTeam({ role: "hr" }, { locationId: "store" })).toBe(false);
    expect(inMyTeam({ role: "finance" }, { locationId: "store" })).toBe(true);
  });
});

describe("the record", () => {
  it("drops every field section 3 keeps out, and any other unknown one", () => {
    const extra = {
      aadhaar: "1", pan: "1", uan: "1", esiNumber: "1", nric: "1", fin: "1", passport: "1", accountNumber: "1", bankAccount: "1", dateOfBirth: "1", birthDate: "1",
      address: "1", phone: "1", email: "1", health: "1", family: "1", basicMinor: 1,
    };
    expect(StaffSchema.parse({ ...saved, ...extra })).toEqual(saved);
  });

  it("numbers go on after a gap and past 9999", () => {
    expect(nextStaffNumber([])).toBe("EMP-0001");
    expect(nextStaffNumber(["EMP-0001", "EMP-0007"])).toBe("EMP-0008");
    expect(nextStaffNumber(["EMP-9999"])).toBe("EMP-10000");
  });

  it("the history names who did it, keeps the older lines, and an unchanged save adds none", () => {
    const by = (id: string, name: string, role: "hr" | "founder") => ({ user: { id, name, role }, at: "2026-12-01T05:00:00.000Z" }) as Parameters<typeof staffHistory>[2];
    const added = staffHistory(ok, undefined, by("u1", "Devika Shah", "hr"));
    expect(added).toMatchObject([{ by: "Devika Shah", text: "Added to the staff list." }]);
    const left = staffHistory({ ...ok, leftOn: "2026-03-01" }, { ...saved, history: added }, by("u2", "Sujith", "founder"));
    expect(left).toHaveLength(2);
    expect(left[1]).toMatchObject({ by: "Sujith", text: "Leaving date set to 1 Mar 2026." });
    const back = staffHistory(ok, { ...saved, leftOn: "2026-03-01", history: left }, by("u1", "Devika Shah", "hr"));
    expect(back.map((h) => h.text)).toEqual(["Added to the staff list.", "Leaving date set to 1 Mar 2026.", "Leaving date removed."]);
    expect(staffHistory(ok, { ...saved, history: back }, by("u1", "Devika Shah", "hr"))).toEqual(back);
  });
});
