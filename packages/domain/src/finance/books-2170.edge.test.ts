import { describe, expect, it } from "vitest";

import accountsSeed from "../../../../apps/web/src/data/seed/money/accounts.json";
import booksSeed from "../../../../apps/web/src/data/seed/money/books.json";
import { account, STARTER_CHART } from "./books";
import { AccountSchema, accountProblem, chartFrom, isSystem, retireBlocker, type Account } from "./chart";

// E20.2: 2170 TDS payable joins the starter chart. The chart before E20.2, in STARTER_CHART order.
const OLD_CODES = [
  "1100", "1110", "1120", "1130", "1140", "1250", "1300", "1310", "1320", "1400", "1410",
  "2000", "2100", "2150", "2160", "2200", "2210", "2220", "2300", "2400", "2410", "2500",
  "3000", "3100", "4000", "4010", "4050", "4100", "4200", "4900",
  "5000", "5010", "5100", "6000", "6100", "6200", "6900", "5300", "1330",
];
const stamp = { createdAt: "2026-01-01", updatedAt: "2026-01-01" };
const seed: Account[] = (accountsSeed as unknown as Omit<Account, "createdAt" | "updatedAt">[]).map((r) =>
  AccountSchema.parse({ ...r, ...stamp }),
);
const codes = () => STARTER_CHART.map((c) => c.code);

describe("E20.2 account 2170 in the starter chart", () => {
  it("AC1: is TDS payable, a credit-normal liability/tax account, the same shape as 2160", () => {
    const tds = account("2170");
    expect(tds).toEqual({ code: "2170", name: "TDS payable", type: "liability", subType: "tax", normal: "credit" });
    const customs = account("2160");
    expect({ ...tds, code: customs.code, name: customs.name }).toEqual(customs);
  });
  it("sits right after 2160 and right before 2200, inside the code-ordered block", () => {
    const c = codes();
    expect(c.indexOf("2170")).toBe(c.indexOf("2160") + 1);
    expect(c[c.indexOf("2170") + 1]).toBe("2200");
  });
  it("appears once, and the chart has no duplicate code", () => {
    expect(codes().filter((c) => c === "2170")).toHaveLength(1);
    expect(new Set(codes()).size).toBe(STARTER_CHART.length);
  });
  it("nothing else moved: the chart is the old 39 codes with 2170 slotted after 2160, then 6010 and 6210 (E35.1) and 1200, 4020 and 6600 (E25.4) appended", () => {
    const want = [...OLD_CODES];
    want.splice(want.indexOf("2160") + 1, 0, "2170");
    want.push("6010", "6210", "1200", "4020", "6600");
    expect(codes()).toEqual(want);
    expect(STARTER_CHART).toHaveLength(45);
  });
  it("is frozen like every starter entry and carries no parentCode or status", () => {
    const tds = account("2170");
    expect(Object.isFrozen(tds)).toBe(true);
    expect(tds.parentCode).toBeUndefined();
    expect(tds.status).toBeUndefined();
  });
  it("neighbouring codes are still refused: 2169 and 2171 are not in the chart", () => {
    expect(() => account("2169")).toThrow("Account 2169 is not in the chart.");
    expect(() => account("2171")).toThrow("Account 2171 is not in the chart.");
  });
});

describe("E20.2 2170 is a system account, locked like 2160", () => {
  const tdsRec = seed.find((r) => r.code === "2170")!;
  it("isSystem holds for 2170 as for 2160", () => {
    expect(isSystem("2170")).toBe(true);
    expect(isSystem("2160")).toBe(true);
  });
  it("cannot be retired, and its sub-type cannot change", () => {
    expect(retireBlocker(tdsRec, seed, [])).toBe("2170 TDS payable is a system account and cannot be retired.");
    expect(accountProblem({ ...tdsRec, subType: "payable" }, tdsRec, seed, new Set())).toBe(
      "2170 TDS payable is a system account; its code, type and sub-type cannot change.",
    );
  });
  it("a founder account cannot take code 2170", () => {
    const next: Account = { ...stamp, id: "f-1", code: "2170", name: "Other", type: "liability", subType: "tax", status: "active" };
    expect(accountProblem(next, undefined, seed, new Set())).toBe("Code 2170 is already in the chart.");
  });
});

describe("E20.2 web seed acc-2170 against the domain chart", () => {
  it("AC3: the seed holds 53 accounts with unique ids and codes", () => {
    expect(seed).toHaveLength(53);
    expect(new Set(seed.map((r) => r.id)).size).toBe(53);
    expect(new Set(seed.map((r) => r.code)).size).toBe(53);
  });
  it("acc-2170 is unique and matches the domain chart: code, name, type, sub-type, active, no parent", () => {
    const hits = seed.filter((r) => r.id === "acc-2170");
    expect(hits).toHaveLength(1);
    const r = hits[0]!;
    const d = account("2170");
    expect({ code: r.code, name: r.name, type: r.type, subType: r.subType }).toEqual({
      code: d.code,
      name: d.name,
      type: d.type,
      subType: d.subType,
    });
    expect(r.status).toBe("active");
    expect(r.parentId).toBeUndefined();
  });
  it("every starter code has a seed record, so the seed and the chart moved together", () => {
    const seeded = new Set(seed.map((r) => r.code));
    for (const c of codes()) expect(seeded.has(c), c).toBe(true);
  });
  it("AC2: both active books (co-sg and co-in) list 2170 in their live chart", () => {
    const companies = (booksSeed as { companyId: string; status: string }[])
      .filter((b) => b.status === "active")
      .map((b) => b.companyId)
      .sort();
    expect(companies).toEqual(["co-in", "co-sg"]);
    const live = chartFrom(seed);
    for (const co of companies) {
      // ADR-055: one chart for every book, so each company resolves 2170 from the same live chart.
      expect(account("2170", live), co).toMatchObject({ name: "TDS payable", type: "liability", subType: "tax", normal: "credit", status: "active" });
    }
    expect(live).toHaveLength(53);
  });
});
