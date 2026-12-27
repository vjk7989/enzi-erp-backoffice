import { describe, expect, it } from "vitest";
import { overLimitMinor } from "./business-order";

describe("overLimitMinor", () => {
  it("is exact: 25,600 owed and 84,000 more is 9,600 over a limit of 1,00,000; 74,400 is allowed", () => {
    expect(overLimitMinor(100_000, 2_560_000, 8_400_000)).toBe(960_000);
    expect(overLimitMinor(100_000, 2_560_000, 7_440_000)).toBeUndefined();
    expect(overLimitMinor(0, -8_400_000, 8_400_000)).toBeUndefined();
  });
});
