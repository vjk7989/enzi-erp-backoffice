import { describe, expect, it } from "vitest";
import { progress, SalesTargetSchema } from "./target";

describe("progress", () => {
  it("gives percent and what is left, never below zero", () => {
    expect(progress(500_000, 310_000)).toEqual({ pct: 62, left: 190_000 });
    expect(progress(500_000, 520_000)).toEqual({ pct: 104, left: 0 });
  });
  it("lets returns take the figure below zero", () => expect(progress(1000, -50)).toEqual({ pct: -5, left: 1050 }));
  it("is null without a target", () => expect(progress(undefined, 10)).toBeNull());
});

describe("SalesTargetSchema", () => {
  const row = { id: "2026-12:BD", createdAt: "x", updatedAt: "x", place: "BD", month: "2026-12", amount: 1 };
  it("wants a known place, a real month and an amount above zero", () => {
    expect(SalesTargetSchema.safeParse(row).success).toBe(true);
    for (const bad of [{ amount: 0 }, { amount: NaN }, { month: "2026-13" }, { place: "XX" }]) expect(SalesTargetSchema.safeParse({ ...row, ...bad }).success).toBe(false);
  });
});
