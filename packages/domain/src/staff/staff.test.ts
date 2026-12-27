import { CompanySchema, LocationSchema } from "../masters";
import { StaffSchema, employedOn, inMyTeam, nextStaffNumber, staffProblem, type StaffInput } from "./staff";

const stamp = { createdAt: "x", updatedAt: "x" };
const companies = [CompanySchema.parse({ id: "co-in", name: "ENZI India", country: "India", currency: "INR", ...stamp })];
const place = (id: string, kind: string, country: string) => LocationSchema.parse({ id, name: id, kind, country, city: "X", status: "active", ...stamp });
const places = [place("store", "store", "India"), place("mill", "mill", "India"), place("factory", "factory", "India"), place("sg", "office", "Singapore")];
const ok: StaffInput = { name: "A", companyId: "co-in", locationId: "store", job: "Sales", type: "full-time", joinedOn: "2026-02-10", weeklyOff: [0], paidLeaveDays: 18 };

it("refuses leaving before joining, a mill or factory, and a place in another country", () => {
  expect(staffProblem(ok, places, companies)).toBeUndefined();
  expect(staffProblem({ ...ok, leftOn: "2026-02-10" }, places, companies)).toBeUndefined();
  expect(staffProblem({ ...ok, leftOn: "2026-02-09" }, places, companies)).toBe("The leaving date cannot be before the joining date.");
  for (const locationId of ["mill", "factory"]) expect(staffProblem({ ...ok, locationId }, places, companies)).toMatch(/mill or factory/);
  expect(staffProblem({ ...ok, locationId: "sg" }, places, companies)).toBe("sg is not in India, where ENZI India is.");
});

it("limits a store manager to their store, and counts both ends of employment", () => {
  const s = { locationId: "store" };
  expect(inMyTeam({ role: "founder" }, s)).toBe(true);
  expect(inMyTeam({ role: "hr" }, s)).toBe(true);
  expect(inMyTeam({ role: "store", locationId: "store" }, s)).toBe(true);
  expect(inMyTeam({ role: "store", locationId: "other" }, s)).toBe(false);
  expect(inMyTeam({ role: "finance" }, s)).toBe(false);
  const worked = { joinedOn: "2026-02-10", leftOn: "2026-03-01" };
  expect(["2026-02-09", "2026-02-10", "2026-03-01", "2026-03-02"].map((d) => employedOn(worked, d))).toEqual([false, true, true, false]);
  expect(nextStaffNumber(["EMP-0009", "EMP-0002"])).toBe("EMP-0010");
});

it("has no field for anything section 3 keeps out", () => {
  expect(Object.keys(StaffSchema.shape).sort()).toEqual(["companyId", "createdAt", "history", "id", "job", "joinedOn", "leftOn", "locationId", "name", "number", "paidLeaveDays", "type", "updatedAt", "weeklyOff"]);
});
