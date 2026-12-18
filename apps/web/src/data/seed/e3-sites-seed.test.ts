// E3.2: the company and site seeds hold the fictional demo values of the E3 spec (section 3.3).
import { CompanySchema, LocationSchema, companyProblem } from "@enzi/domain";
import { describe, expect, it } from "vitest";

import companies from "./companies.json";
import locations from "./locations.json";

const OWN = ["loc-hq", "loc-bhiwandi", "loc-store-bandra", "loc-store-khan", "loc-store-indira", "loc-store-jubilee"];
const WANT: Record<string, [string, string]> = {
  "loc-hq": ["MH", "400051"],
  "loc-bhiwandi": ["MH", "421302"],
  "loc-store-bandra": ["MH", "400050"],
  "loc-store-khan": ["DL", "110003"],
  "loc-store-indira": ["KA", "560038"],
  "loc-store-jubilee": ["TG", "500033"],
};

describe("E3.2 seeds", () => {
  it("every location row parses", () => {
    for (const l of locations) expect(LocationSchema.safeParse({ createdAt: "", updatedAt: "", ...l }).success, l.id).toBe(true);
  });

  it("the 6 India own sites have the state and PIN from the spec", () => {
    for (const id of OWN) {
      const l = locations.find((x) => x.id === id) as { state?: string; pin?: string };
      expect([l.state, l.pin], id).toEqual(WANT[id]);
    }
  });

  it("loc-sg, mills and factories have neither state nor PIN", () => {
    for (const l of locations.filter((x) => !OWN.includes(x.id)) as { id: string; state?: string; pin?: string }[]) {
      expect(l.state, l.id).toBeUndefined();
      expect(l.pin, l.id).toBeUndefined();
    }
  });

  it("both companies parse, pass companyProblem and are marked demo", () => {
    for (const c of companies) {
      expect(CompanySchema.safeParse({ createdAt: "", updatedAt: "", ...c }).success, c.id).toBe(true);
      expect(companyProblem(c, c.country), c.id).toBeNull();
      expect(c.legalName).toContain("(demo)");
      expect(c.address).toContain("(demo)");
    }
  });

  it("companyProblem gives the R9 sentences", () => {
    expect(companyProblem({ name: " " }, "India")).toBe("Enter the company name.");
    expect(companyProblem({ name: "A", taxId: "aaezd1234a" }, "India")).toBe("Enter a 10-character PAN, like AAEZD1234A.");
    expect(companyProblem({ name: "A", taxId: "AAEZD1234A" }, "Singapore")).toBe("Enter a UEN, like 201912345K.");
    expect(companyProblem({ name: "A", taxId: "T09LL0001B" }, "Singapore")).toBeNull();
    expect(companyProblem({ name: "A" }, "India")).toBeNull();
  });
});
