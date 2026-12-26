import { STARTER_CHART } from "@enzi/domain/finance/books";
import { AccountSchema, accountProblem, chartFrom, type Account } from "@enzi/domain/finance/chart";
import type { Location } from "@enzi/domain";
import { describe, expect, it } from "vitest";

import locations from "@/src/data/seed/locations.json";
import accounts from "@/src/data/seed/money/accounts.json";

import { storeIdsOf } from "./data";

const stamp = { createdAt: "2026-12-10T00:00:00.000Z", updatedAt: "2026-12-10T00:00:00.000Z" };
const records = (accounts as unknown as Omit<Account, "createdAt" | "updatedAt">[]).map((r) => AccountSchema.parse({ ...r, ...stamp }));

describe("money-accounts seed", () => {
  it("has 42 system rows equal to the starter chart plus 8 founder rows", () => {
    expect(records).toHaveLength(50);
    for (const c of STARTER_CHART) {
      const r = records.find((x) => x.code === c.code);
      expect(r, c.code).toMatchObject({ name: c.name, type: c.type, subType: c.subType });
    }
  });

  it("passes accountProblem with no posted codes", () => {
    for (const r of records) expect(accountProblem(r, r, records, new Set()), r.code).toBeNull();
  });

  it("builds a 50-account chart with the founder headings", () => {
    const chart = chartFrom(records);
    expect(chart).toHaveLength(50);
    const parent = (code: string) => chart.find((c) => c.code === code)?.parentCode;
    for (const c of ["6310", "6320", "6330"]) expect(parent(c)).toBe("6300");
    for (const c of ["6410", "6420"]) expect(parent(c)).toBe("6400");
  });

  it("lists the active store ids by name", () => {
    const ids = storeIdsOf(locations as unknown as Location[]);
    expect(ids).toHaveLength(4);
    const names = ids.map((id) => (locations as { id: string; name: string }[]).find((l) => l.id === id)!.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
  });
});
