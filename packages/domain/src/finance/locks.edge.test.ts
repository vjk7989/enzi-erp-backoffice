import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { bookPeriods, type Period } from "./calendar";
import { lockProblem, lockRefusal, MODULE_BY_SOURCE, moduleOf, movesForward, type LockChange, type LockModule, type ModuleLock } from "./locks";

// E24.1 edges: rules R1 (modules) and R2 (lock) of docs/bmad/epics/e24-controls.md.
const finance = { id: "u-fin", name: "Fin", role: "finance" as const };
const founder = { id: "u-fou", name: "Fou", role: "founder" as const };
const designer = { id: "u-des", name: "Des", role: "designer" as const };
const lock = (module: LockModule, through: string | undefined, companyId = "co-sg"): ModuleLock => ({ companyId, module, through, history: [] });
const src = (type: string) => ({ type, id: "x-1", key: `${type}:x-1` });
const entry = (type: string, date: string, companyId = "co-sg") => ({ companyId, date, source: type === "manual" ? ("manual" as const) : src(type) });
const NAME = "ENZI Singapore";

describe("R1 modules", () => {
  // The lists of R1, with the stock types spelled out as the posting run names them.
  const R1: Record<Exclude<LockModule, "money">, string[]> = {
    buying: ["receipt", "supplier-invoice", "jobber-bill", "debit-note", "landed-cost", "expense"],
    selling: ["pos-invoice", "business-invoice", "web-payment", "web-invoice", "credit-note", "credit-issue", "points", "till-close"],
    stock: ["stock-adjustment", "stock-count", "cogs", "cogs-return", "capitalisation", "stock-conversion", "wip-clearance", "wip-write-off", "customs-transfer", "customs-transfer-in"],
  };
  const inTable = (m: LockModule) => Object.keys(MODULE_BY_SOURCE).filter((t) => MODULE_BY_SOURCE[t] === m).sort();

  it("buying, selling and stock hold exactly the source types R1 names", () => {
    for (const [module, types] of Object.entries(R1)) expect(inTable(module as LockModule), module).toEqual([...types].sort());
  });

  it("money holds its named types, and also manual journals, reversals and any unlisted type", () => {
    for (const t of ["opening-balance", "payment", "supplier-advance", "credit-settlement", "vendor-refund", "deposit", "settlement", "fx-revaluation", "customer-receipt", "customer-receipt-cancel", "customer-write-off"]) expect(MODULE_BY_SOURCE[t], t).toBe("money");
    for (const t of ["manual", "", "something-new"]) expect(moduleOf(t), t).toBe("money");
  });

  it("every source type a posting builder in finance/ writes has an explicit module", () => {
    const dir = new URL(".", import.meta.url);
    const text = readdirSync(dir)
      .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && f !== "locks.ts")
      .map((f) => readFileSync(new URL(f, dir), "utf8"))
      .join("\n");
    const patterns = [/sourceKey\("([a-z-]+)"/g, /\{ type: "([a-z-]+)", id\b/g, /\bdraft\([^,()]+, [^,()]+, "([a-z-]+)"/g, /OPENING_SOURCE = "([a-z-]+)"/g, /\bpost\([^,()]+, "([a-z-]+)"/g];
    const found = new Set(patterns.flatMap((p) => [...text.matchAll(p)].map((m) => m[1]!)));
    // One per pattern, so a pattern that stops matching fails here instead of passing on nothing.
    for (const t of ["expense", "customs-transfer-in", "supplier-invoice", "opening-balance", "business-invoice"]) expect([...found]).toContain(t);
    expect([...found].filter((t) => !Object.hasOwn(MODULE_BY_SOURCE, t))).toEqual([]);
  });
});

describe("R2 lockRefusal", () => {
  it("refuses before and on the date with the R2 sentence, and allows the day after", () => {
    const locks = [lock("selling", "2026-11-30")];
    expect(lockRefusal(locks, entry("pos-invoice", "2026-11-12"), NAME)).toBe("Selling is locked to 2026-11-30 for ENZI Singapore; nothing can be posted on 2026-11-12.");
    expect(lockRefusal(locks, entry("pos-invoice", "2026-11-30"), NAME)).toBe("Selling is locked to 2026-11-30 for ENZI Singapore; nothing can be posted on 2026-11-30.");
    expect(lockRefusal(locks, entry("pos-invoice", "2026-12-01"), NAME)).toBeUndefined();
  });

  it("leaves other modules and the other company alone", () => {
    const locks = [lock("buying", "2026-11-30")];
    for (const t of ["pos-invoice", "cogs", "payment", "manual"]) expect(lockRefusal(locks, entry(t, "2026-11-12"), NAME), t).toBeUndefined();
    expect(lockRefusal(locks, entry("receipt", "2026-11-12", "co-in"), "ENZI India")).toBeUndefined();
    expect(lockRefusal(locks, entry("receipt", "2026-11-12"), NAME)).toMatch(/^Buying is locked/);
  });

  it("a manual journal follows the money lock; no lock or a removed lock refuses nothing", () => {
    expect(lockRefusal([lock("money", "2026-11-30")], entry("manual", "2026-11-30"), NAME)).toMatch(/^Money is locked to 2026-11-30/);
    expect(lockRefusal([], entry("manual", "2026-11-30"), NAME)).toBeUndefined();
    expect(lockRefusal([lock("money", undefined)], entry("manual", "2026-11-30"), NAME)).toBeUndefined();
  });
});

describe("R2 lockProblem", () => {
  const periods: Period[] = bookPeriods("co-sg", 4, 2026);
  const change = (over: Partial<LockChange>): LockChange => ({ reason: "", periods, today: "2026-12-14", ...over });

  it("forward needs period.close, back and remove need period.reopen and a reason that is not blank", () => {
    const forward = change({ through: "2026-11-30" });
    expect(lockProblem(forward, designer)).toBe("Only finance or the founder can lock a module.");
    expect(lockProblem(forward, finance)).toBeUndefined();
    for (const through of ["2026-10-31", undefined]) {
      const back = change({ current: "2026-11-30", through, reason: "late bill" });
      expect(movesForward(back)).toBe(false);
      expect(lockProblem(back, finance)).toBe("Only the founder can move a lock back or remove it.");
      expect(lockProblem({ ...back, reason: " \t" }, founder)).toBe("Say why the lock is being moved back.");
      expect(lockProblem(back, founder)).toBeUndefined();
    }
  });

  it("takes only the last day of a month that has ended: refused on that day, allowed the day after", () => {
    const MONTH = "Lock to the last day of a month that has ended.";
    expect(lockProblem(change({ through: "2026-11-30", today: "2026-11-30" }), finance)).toBe(MONTH);
    expect(lockProblem(change({ through: "2026-11-30", today: "2026-12-01" }), finance)).toBeUndefined();
    for (const through of ["2026-11-29", "2026-12-31", "2026-03-31", "2026-11-31", ""]) expect(lockProblem(change({ through }), finance), through).toBe(MONTH);
    expect(lockProblem(change({ current: "2026-11-30", through: "2026-10-15", reason: "r" }), founder)).toBe(MONTH);
  });
});
