import { beforeEach, describe, expect, it } from "vitest";
import { pickShortRepo } from "./data";

describe("pick shorts repo", () => {
  beforeEach(() => localStorage.clear());
  it("starts empty and stores a short", async () => {
    expect((await pickShortRepo.list()).total).toBe(0);
    await pickShortRepo.create({ at: "2026-01-01T00:00:00.000Z", by: "Rajesh", locationId: "loc-w", skuId: "s1", qty: 1, reason: "Not on shelf", refType: "transfer-batch", refId: "tb-1" } as never);
    expect((await pickShortRepo.list()).total).toBe(1);
    expect(localStorage.getItem("enzi:v1:pick-shorts")).not.toBeNull();
  });
});
