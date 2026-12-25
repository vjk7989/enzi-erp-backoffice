import { beforeEach, describe, expect, it, vi } from "vitest";

import { AUDIT_KEY } from "@/src/data/local-store";
import { ledgerRepo } from "./data";

const STORE = "enzi:v1:stock-movements";
const FULL = "This browser's storage is full. Export what you need, then reset the demo data.";

const stored = () => [localStorage.getItem(STORE), localStorage.getItem(AUDIT_KEY)];
/** A batch the ledger accepts: two more of a row that is already there. */
const batch = async () => {
  const { id: _id, createdAt: _c, updatedAt: _u, ...m } = (await ledgerRepo.list({ pageSize: 1 })).items[0]!;
  return [m, m];
};
/** Storage that refuses every write to `key`. */
const fail = (key: string, error: Error) => {
  const real = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, v: string) {
    if (k === key) throw error;
    real.call(this, k, v);
  });
};

beforeEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("ledger append", () => {
  it("writes the stock store once, with one trail line per row", async () => {
    const rows = await batch();
    const set = vi.spyOn(Storage.prototype, "setItem");
    const written = await ledgerRepo.append(rows);
    expect(set.mock.calls.filter(([key]) => key === STORE)).toHaveLength(1);
    expect(written.every((m) => m.id.startsWith("mv-"))).toBe(true);
    const trail = localStorage.getItem(AUDIT_KEY)!.split("\n").map((l) => JSON.parse(l).recordId);
    expect(trail).toEqual(written.map((m) => m.id));
  });

  it.each([STORE, AUDIT_KEY])("saves no row and no trail line when %s does not fit", async (key) => {
    await ledgerRepo.append(await batch());
    const before = stored();
    const rows = await batch();
    fail(key, new DOMException("full", "NS_ERROR_DOM_QUOTA_REACHED"));
    await expect(ledgerRepo.append(rows)).rejects.toThrow(FULL);
    expect(stored()).toEqual(before);
  });

  it("passes any other storage error through unchanged", async () => {
    const rows = await batch();
    const other = new DOMException("blocked", "SecurityError");
    fail(STORE, other);
    await expect(ledgerRepo.append(rows)).rejects.toBe(other);
  });
});
