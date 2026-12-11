import { ValidationError } from "@enzi/domain";
import { beforeEach, describe, expect, it } from "vitest";
import { pickShortRepo, pickShortHooks } from "./data";

const KEY = "enzi:v1:pick-shorts";
const input = {
  at: "2026-01-01T00:00:00.000Z", by: "Rajesh", locationId: "loc-w", binId: "A-01-03", skuId: "s1", qty: 2,
  reason: "Not on shelf", refType: "shipment", refId: "shp-1",
} as const;

describe("pick shorts repo edges (AC5)", () => {
  beforeEach(() => localStorage.clear());

  it("seed is empty and nothing is written until a create", async () => {
    expect(await pickShortRepo.list()).toMatchObject({ items: [], total: 0 });
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("round-trips a record through storage with a psh- id", async () => {
    const created = await pickShortRepo.create(input as never);
    expect(created.id).toMatch(/^psh-/);
    const stored = JSON.parse(localStorage.getItem(KEY)!) as unknown[];
    expect(stored).toHaveLength(1);
    const got = await pickShortRepo.get(created.id);
    expect(got).toEqual(created);
    expect(got).toMatchObject(input);
  });

  it("stores the trimmed reason", async () => {
    const created = await pickShortRepo.create({ ...input, reason: "  Damaged  " } as never);
    expect((await pickShortRepo.get(created.id))!.reason).toBe("Damaged");
  });

  it.each([
    ["whitespace reason", { reason: "   " }],
    ["zero qty", { qty: 0 }],
    ["negative qty", { qty: -1 }],
    ["bad refType", { refType: "order" }],
  ])("refuses %s and saves nothing", async (_n, over) => {
    await expect(pickShortRepo.create({ ...input, ...over } as never)).rejects.toBeInstanceOf(ValidationError);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("refuses a fractional qty and saves nothing", async () => {
    await expect(pickShortRepo.create({ ...input, qty: 0.5 } as never)).rejects.toBeInstanceOf(ValidationError);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("update cannot blank the reason", async () => {
    const created = await pickShortRepo.create(input as never);
    await expect(pickShortRepo.update(created.id, { reason: " " } as never)).rejects.toBeInstanceOf(ValidationError);
    expect((await pickShortRepo.get(created.id))!.reason).toBe("Not on shelf");
  });

  it("corrupt storage falls back to the empty seed", async () => {
    localStorage.setItem(KEY, "{not json");
    expect((await pickShortRepo.list()).total).toBe(0);
  });

  it("exports hooks", () => {
    expect(pickShortHooks).toBeTruthy();
  });
});
