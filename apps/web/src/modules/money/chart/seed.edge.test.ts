import { STARTER_CHART } from "@enzi/domain/finance/books";
import { AccountSchema, accountProblem, chartFrom, isSystem, type Account } from "@enzi/domain/finance/chart";
import type { Location } from "@enzi/domain";
import { QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it } from "vitest";

import { resetAll } from "@/src/data/local-store";
import { makeQueryClient } from "@/src/data/providers";
import accountsSeed from "@/src/data/seed/money/accounts.json";

import { accountRepo, storeIdsOf, useChart } from "./data";

const KEY = "enzi:v1:money-accounts";
const stamp = { createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" };
type Raw = Omit<Account, "createdAt" | "updatedAt">;
const raw = accountsSeed as unknown as Raw[];
const seed = raw.map((r) => AccountSchema.parse({ ...r, ...stamp }));
const SYSTEM_CODES = new Set(STARTER_CHART.map((c) => c.code));
const d3 = seed.filter((r) => !SYSTEM_CODES.has(r.code));
const HEADINGS = ["6300", "6400"];
const byId = new Map(seed.map((r) => [r.id, r]));

const wrapper = ({ children }: { children: ReactNode }) =>
  createElement(QueryClientProvider, { client: makeQueryClient() }, children);

beforeEach(() => {
  localStorage.clear();
  resetAll();
});

describe("money-accounts repo (AC1)", () => {
  it("hydrates from the seed when storage is empty, stamped with the seed time", async () => {
    expect(localStorage.getItem(KEY)).toBeNull();
    const page = await accountRepo.list({ pageSize: 10_000 });
    expect(page.total).toBe(53);
    expect(page.items.map((r) => r.id).sort()).toEqual(raw.map((r) => r.id).sort());
    for (const r of page.items) expect(r.createdAt, r.code).toBe(stamp.createdAt);
  });

  it("saves under exactly enzi:v1:money-accounts", async () => {
    await accountRepo.update(raw[0].id, {});
    expect(localStorage.getItem(KEY)).not.toBeNull();
    expect(Object.keys(localStorage).filter((k) => k.includes("money-accounts"))).toEqual([KEY]);
  });

  it("falls back to the seed when storage is corrupt or not an array", async () => {
    for (const bad of ["{not json", JSON.stringify({ a: 1 }), JSON.stringify([{ id: "x" }])]) {
      localStorage.setItem(KEY, bad);
      expect((await accountRepo.list({ pageSize: 10_000 })).total, bad).toBe(53);
    }
  });

  it("new accounts get the acc- prefix", async () => {
    const r = await accountRepo.create({
      code: "6340",
      name: "Store security",
      type: "expense",
      subType: "operating-expense",
      status: "active",
    });
    expect(r.id.startsWith("acc-")).toBe(true);
    expect(r.id.length).toBeGreaterThan("acc-".length);
  });

  it("seed ids are unique and use the acc- prefix", () => {
    expect(new Set(raw.map((r) => r.id)).size).toBe(raw.length);
    for (const r of raw) expect(r.id.startsWith("acc-"), r.id).toBe(true);
  });
});

describe("useChart (AC1)", () => {
  it("is pending first, then returns the 53-account chart and the seed records", async () => {
    const { result } = renderHook(() => useChart(), { wrapper });
    expect(result.current.isPending).toBe(true);
    expect(result.current.records).toEqual([]);
    await waitFor(() => expect(result.current.isPending).toBe(false));
    expect(Object.keys(result.current).sort()).toEqual(["chart", "isError", "isPending", "records"]);
    expect(result.current.isError).toBe(false);
    expect(result.current.chart).toHaveLength(53);
    const sortById = (xs: readonly Account[]) => [...xs].sort((a, b) => a.id.localeCompare(b.id));
    expect(sortById(result.current.records)).toEqual(sortById(seed));
    expect(result.current.chart).toEqual(chartFrom(result.current.records));
  });

  it("with a stored [] the chart still holds the 45 system accounts", async () => {
    localStorage.setItem(KEY, "[]");
    const { result } = renderHook(() => useChart(), { wrapper });
    await waitFor(() => expect(result.current.isPending).toBe(false));
    expect(result.current.records).toEqual([]);
    expect(result.current.chart).toHaveLength(45);
    expect(result.current.chart.map((c) => c.code).sort()).toEqual([...SYSTEM_CODES].sort());
  });

  it("a chart stored before E25.4 gets 1200, 4020 and 6600 as active system accounts and keeps its own names", async () => {
    const added = ["1200", "4020", "6600"];
    const old = seed.filter((r) => !added.includes(r.code)).map((r) => (r.code === "6500" ? { ...r, name: "Bank fees" } : r));
    expect(old).toHaveLength(50);
    localStorage.setItem(KEY, JSON.stringify(old));
    const { result } = renderHook(() => useChart(), { wrapper });
    await waitFor(() => expect(result.current.isPending).toBe(false));
    expect(result.current.records).toHaveLength(50);
    expect(result.current.chart).toHaveLength(53);
    expect(result.current.chart.filter((c) => added.includes(c.code)).map((c) => [c.code, c.name, c.type, c.subType, c.normal, c.status])).toEqual([
      ["1200", "Trade receivables", "asset", "receivable", "debit", "active"],
      ["4020", "Sales business", "income", "sales", "credit", "active"],
      ["6600", "Bad debts", "expense", "operating-expense", "debit", "active"],
    ]);
    expect(result.current.chart.find((c) => c.code === "6500")?.name).toBe("Bank fees");
  });

  it("renaming a system account in storage keeps its code, type and sub-type", async () => {
    const tampered = seed.map((r) =>
      r.code === "1100" ? { ...r, name: "Main bank", subType: "receivable" } : r,
    );
    localStorage.setItem(KEY, JSON.stringify(tampered));
    const { result } = renderHook(() => useChart(), { wrapper });
    await waitFor(() => expect(result.current.isPending).toBe(false));
    const starter = STARTER_CHART.find((c) => c.code === "1100")!;
    const acc = result.current.chart.find((c) => c.code === "1100")!;
    expect(acc).toMatchObject({ code: "1100", name: "Main bank", type: starter.type, subType: starter.subType });
    expect(result.current.chart.filter((c) => c.code === "1100")).toHaveLength(1);
    expect(result.current.chart).toHaveLength(53);
  });
});

describe("seed system and D3 rows (AC2, D3)", () => {
  it("isSystem holds for all 45 system rows and not for the 8 D3 rows", () => {
    const sys = seed.filter((r) => isSystem(r.code));
    expect(sys).toHaveLength(45);
    expect(d3).toHaveLength(8);
    for (const r of d3) expect(isSystem(r.code), r.code).toBe(false);
  });

  it("D3 codes are exactly the founder accounts, all start with 6 and none clash", () => {
    expect(d3.map((r) => r.code).sort()).toEqual(["6300", "6310", "6320", "6330", "6400", "6410", "6420", "6500"]);
    for (const r of d3) {
      expect(r.code.startsWith("6"), r.code).toBe(true);
      expect(SYSTEM_CODES.has(r.code), r.code).toBe(false);
      expect([r.type, r.subType, r.status], r.code).toEqual(["expense", "operating-expense", "active"]);
    }
    expect(new Set(seed.map((r) => r.code)).size).toBe(53);
  });

  it("system rows carry no heading and are all active", () => {
    for (const r of seed.filter((x) => isSystem(x.code))) {
      expect(r.parentId, r.code).toBeUndefined();
      expect(r.status, r.code).toBe("active");
    }
  });
});

describe("headings (AC3, D3)", () => {
  it("headings have no parent", () => {
    for (const code of HEADINGS) expect(seed.find((r) => r.code === code)!.parentId, code).toBeUndefined();
    const chart = chartFrom(seed);
    for (const code of HEADINGS) expect(chart.find((c) => c.code === code)!.parentCode, code).toBeUndefined();
  });

  it("a heading with postings is refused by accountProblem", () => {
    for (const code of HEADINGS) {
      const h = seed.find((r) => r.code === code)!;
      expect(accountProblem(h, h, seed, new Set([code])), code).toBe(`${code} ${h.name} has postings, so it cannot be a heading.`);
    }
  });

  it("a child posting does not block the heading", () => {
    const h = seed.find((r) => r.code === "6300")!;
    expect(accountProblem(h, h, seed, new Set(["6310"]))).toBeNull();
  });

  it("each child's parent is a heading with the same type and sub-type", () => {
    const children = seed.filter((r) => r.parentId);
    expect(children.map((r) => r.code).sort()).toEqual(["6310", "6320", "6330", "6410", "6420"]);
    for (const c of children) {
      const p = byId.get(c.parentId!)!;
      expect(p, c.code).toBeDefined();
      expect(HEADINGS, c.code).toContain(p.code);
      expect([c.type, c.subType], c.code).toEqual([p.type, p.subType]);
    }
  });

  it("6500 Bank charges stands alone", () => {
    const r = seed.find((x) => x.code === "6500")!;
    expect(r.parentId).toBeUndefined();
    expect(seed.some((x) => x.parentId === r.id)).toBe(false);
  });
});

describe("storeIdsOf (AC4)", () => {
  const loc = (id: string, name: string, kind: string, status = "active") =>
    ({ id, name, kind, status, country: "India", createdAt: "t", updatedAt: "t" }) as unknown as Location;

  it("includes a store with no status", () => {
    const { status: _omit, ...noStatus } = loc("loc-n", "No-status store", "store") as unknown as Record<string, unknown>;
    expect("status" in noStatus).toBe(false);
    expect(storeIdsOf([noStatus as unknown as Location, loc("loc-i", "Inactive store", "store", "inactive")])).toEqual(["loc-n"]);
  });

  it("excludes inactive stores and non-store locations", () => {
    const ids = storeIdsOf([
      loc("loc-a", "A store", "store"),
      loc("loc-b", "B store", "store", "inactive"),
      loc("loc-c", "C warehouse", "warehouse"),
      loc("loc-d", "D office", "office"),
      loc("loc-e", "E factory", "factory"),
    ]);
    expect(ids).toEqual(["loc-a"]);
  });

  it("sorts by name, not id", () => {
    const ids = storeIdsOf([
      loc("loc-1", "Zeta store", "store"),
      loc("loc-3", "Alpha store", "store"),
      loc("loc-2", "Mid store", "store"),
    ]);
    expect(ids).toEqual(["loc-3", "loc-2", "loc-1"]);
  });

  it("returns [] for no locations and does not mutate the input", () => {
    expect(storeIdsOf([])).toEqual([]);
    const input = Object.freeze([loc("loc-2", "B", "store"), loc("loc-1", "A", "store")]);
    expect(storeIdsOf(input)).toEqual(["loc-1", "loc-2"]);
    expect(input.map((l) => l.id)).toEqual(["loc-2", "loc-1"]);
  });
});
