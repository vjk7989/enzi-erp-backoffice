import { describe, expect, it } from "vitest";
import { holdSentence } from "./format";

describe("holdSentence", () => {
  it("names the supplier and the reason", () => {
    expect(holdSentence("Padma", "Late twice")).toBe("Padma is on hold: Late twice. Release the hold before raising a new order.");
  });
  it("does not double the full stop when the reason already ends in one", () => {
    expect(holdSentence("Padma", "Late twice.")).toBe("Padma is on hold: Late twice. Release the hold before raising a new order.");
    expect(holdSentence("Padma", "Quality dispute!  ")).toBe("Padma is on hold: Quality dispute. Release the hold before raising a new order.");
  });
  it("works without a reason", () => {
    expect(holdSentence("Padma")).toBe("Padma is on hold. Release the hold before raising a new order.");
    expect(holdSentence("Padma", "  ")).toBe("Padma is on hold. Release the hold before raising a new order.");
  });
});
