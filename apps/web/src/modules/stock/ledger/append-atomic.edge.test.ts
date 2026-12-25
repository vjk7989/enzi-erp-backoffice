// E37.2 edges: the stock ledger's append as one save.
import { ValidationError } from "@enzi/domain";
import type { NewMovement } from "@enzi/domain/stock/ledger";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AUDIT_KEY, type AuditRow } from "@/src/data/local-store";
import { SESSION_KEY } from "@/src/data/session";
import { ledgerRepo } from "./data";

const STORE = "enzi:v1:stock-movements";
const FULL = "This browser's storage is full. Export what you need, then reset the demo data.";
const move = (qty: number, over: Partial<NewMovement> = {}) =>
  ({ at: "2026-12-10T09:00:00.000Z", skuId: "sku-atomic", locationId: "loc-bhiwandi", state: "ready", ownerId: "co-in", qty, kind: qty > 0 ? "opening" : "adjustment", by: "Test", ...over }) as NewMovement;
const mine = async () => (await ledgerRepo.list({ filters: { skuId: "sku-atomic" }, pageSize: 1000 })).items;
const stored = () => [localStorage.getItem(STORE), localStorage.getItem(AUDIT_KEY)];
const trail = () => (localStorage.getItem(AUDIT_KEY) ?? "").split("\n").filter(Boolean).map((l) => JSON.parse(l) as AuditRow);

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe("ledger append edges", () => {
  it("writes the trail and the store once each, with one line per row by the signed-in user", async () => {
    localStorage.setItem(SESSION_KEY, "usr-meera");
    const set = vi.spyOn(Storage.prototype, "setItem");
    const written = await ledgerRepo.append([move(5), move(3, { lotId: "L1" }), move(-2)]);
    expect(set.mock.calls.map(([key]) => key).sort()).toEqual([AUDIT_KEY, STORE].sort());

    const lines = trail();
    expect(lines.map((l) => [l.store, l.recordId, l.action, l.by])).toEqual(written.map((m) => ["stock-movements", m.id, "create", "usr-meera"]));
    expect(lines.map((l) => l.changes.find((c) => c.field === "qty"))).toEqual([5, 3, -2].map((after) => ({ field: "qty", after })));
    expect(new Set(lines.map((l) => l.id)).size).toBe(3);
  });

  it("returns the rows in the order given, as they are read back, after the rows already there", async () => {
    const batch = [move(5), move(3, { lotId: "L1" }), move(-2)];
    const written = await ledgerRepo.append(batch);
    expect(written).toMatchObject(batch);
    expect(new Set(written.map((m) => m.id)).size).toBe(3);
    expect(written.every((m) => /^mv-[0-9a-f-]{36}$/.test(m.id) && m.createdAt === written[0]!.createdAt && m.updatedAt === m.createdAt)).toBe(true);
    const all = (await ledgerRepo.list({ pageSize: 1_000_000 })).items;
    expect(all.length).toBeGreaterThan(3);
    expect(all.slice(-3)).toEqual(written);
  });

  it.each([
    ["an empty batch", []],
    ["a batch that goes below zero", [move(5), move(-6)]],
    ["a batch whose last row is bad", [move(5), move(1, { skuId: "" })]],
  ])("%s writes to neither key", async (_, batch) => {
    const set = vi.spyOn(Storage.prototype, "setItem");
    if (batch.length === 0) expect(await ledgerRepo.append(batch)).toEqual([]);
    else await expect(ledgerRepo.append(batch)).rejects.toThrow(ValidationError);
    expect(set).not.toHaveBeenCalled();
    expect(stored()).toEqual([null, null]);
  });

  it("of two batches at once that take the same pieces, only the first is saved", async () => {
    await ledgerRepo.append([move(5)]);
    const [first, second] = await Promise.allSettled([ledgerRepo.append([move(-3), move(-2)]), ledgerRepo.append([move(-1)])]);
    expect([first.status, second.status]).toEqual(["fulfilled", "rejected"]);
    expect((await mine()).map((m) => m.qty)).toEqual([5, -3, -2]);
    expect(trail()).toHaveLength(3);
  });

  it.each([STORE, AUDIT_KEY])("a batch refused because %s is full does not hold up the one waiting behind it", async (key) => {
    const real = Storage.prototype.setItem;
    let full = true;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, v: string) {
      if (k === key && full) {
        full = false;
        throw new DOMException("full", "QuotaExceededError");
      }
      real.call(this, k, v);
    });
    const [first, second] = await Promise.allSettled([ledgerRepo.append([move(5), move(6)]), ledgerRepo.append([move(7)])]);
    expect(first).toMatchObject({ status: "rejected", reason: { message: FULL } });
    expect(second.status).toBe("fulfilled");
    expect((await mine()).map((m) => m.qty)).toEqual([7]);
    expect(trail().map((l) => l.recordId)).toEqual((await mine()).map((m) => m.id));
  });
});
