// @vitest-environment node
import { describe, expect, it } from "vitest";

const AT = "2026-12-10T09:00:00.000Z";

describe("ledger repository without window (SSR)", () => {
  it("runs with no window or localStorage", () => {
    expect(typeof window).toBe("undefined");
  });

  it("imports, lists the seed, appends and validates in memory", async () => {
    const { ledgerRepo } = await import("./data");
    const before = (await ledgerRepo.list({ pageSize: 1_000_000 })).total;
    expect(before).toBeGreaterThan(0);
    const [m] = await ledgerRepo.append([
      { at: AT, skuId: "sku-ssr", locationId: "loc-bhiwandi", state: "ready", ownerId: "co-in", qty: 2, kind: "receipt", by: "t" },
    ]);
    expect((await ledgerRepo.list({ pageSize: 1_000_000 })).total).toBe(before + 1);
    expect((await ledgerRepo.get(m.id))?.qty).toBe(2);
    await expect(
      ledgerRepo.append([{ at: AT, skuId: "sku-ssr", locationId: "loc-bhiwandi", state: "ready", ownerId: "co-in", qty: -3, kind: "adjustment", by: "t" }]),
    ).rejects.toThrow();
    expect((await ledgerRepo.list({ pageSize: 1_000_000 })).total).toBe(before + 1);
  });
});
