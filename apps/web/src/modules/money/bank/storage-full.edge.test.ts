// E37.2 edges: bank import and bank matching when the browser's storage is full.
import { DEFAULT_MAPPING } from "@enzi/domain/finance/bank-statement";
import { sourceKey } from "@enzi/domain/finance/journal";
import type { Ctx } from "@enzi/domain/procurement/requisition";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AUDIT_KEY, type AuditRow } from "@/src/data/local-store";
import { postJournals } from "../data";
import { importStatement, lineRepo } from "./lines";
import { runAutoMatch } from "./match";

const ID = "bank-in-main";
const LINES = "enzi:v1:bank-lines";
const FULL = "This browser's storage is full. Export what you need, then reset the demo data.";
const AT = "2026-12-22T04:30:00.000Z";
const FARAH: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: AT };
const STATEMENT = "Date,Description,Reference,Amount\n12/12/2026,CASH DEPOSIT DEP-0001,,5000.00\n12/12/2026,Fee,,-250.00\n";

const load = () => importStatement(ID, STATEMENT, DEFAULT_MAPPING, FARAH);
const lines = async () => (await lineRepo.list({ pageSize: 1000 })).items;
const lineTrail = () => (localStorage.getItem(AUDIT_KEY) ?? "").split("\n").filter(Boolean).map((l) => JSON.parse(l) as AuditRow).filter((l) => l.store === "bank-lines");
const real = Storage.prototype.setItem;
const fill = (key: string) =>
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, v: string) {
    if (k === key) throw new DOMException("full", "QuotaExceededError");
    real.call(this, k, v);
  });

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-12-22T10:00:00+05:30"));
  localStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe.each([LINES, AUDIT_KEY])("%s is full", (key) => {
  it("an import adds no line and no trail for one, and the same file imports in full once there is room", async () => {
    fill(key);
    await expect(load()).rejects.toThrow(FULL);
    vi.restoreAllMocks();
    expect(await lines()).toEqual([]);
    expect(lineTrail()).toEqual([]);
    expect(await load()).toEqual({ ok: true, added: 2, alreadyImported: 0 });
    expect(lineTrail()).toHaveLength(2);
  });

  it("auto-match leaves every line open, and matches on the next try", async () => {
    await load();
    const posted = await postJournals(
      [
        {
          companyId: "co-in",
          date: "2026-12-12",
          source: { type: "deposit", id: "DEP-0001", key: sourceKey("deposit", "DEP-0001") },
          memo: "deposit DEP-0001",
          lines: [
            { account: "1100", debit: 500000, credit: 0 },
            { account: "3000", debit: 0, credit: 500000 },
          ],
          by: "usr-farah",
          at: AT,
        },
      ],
      FARAH,
    );
    expect(posted.ok).toBe(true);
    const open = await lines();
    fill(key);
    await expect(runAutoMatch(ID, FARAH)).rejects.toThrow(FULL);
    vi.restoreAllMocks();
    expect(await lines()).toEqual(open);
    expect(lineTrail()).toHaveLength(2);
    expect(await runAutoMatch(ID, FARAH)).toEqual({ ok: true, matched: 1 });
  });
});
