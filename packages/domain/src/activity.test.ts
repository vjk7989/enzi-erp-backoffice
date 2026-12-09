import { describe, expect, it } from "vitest";
import { ActivitySchema, newestFirst } from "./activity";

describe("newestFirst", () => {
  it("orders by time descending without mutating input", () => {
    const input = [{ at: "2026-03-01T10:00:00Z" }, { at: "2026-03-03T09:00:00Z" }, { at: "2026-03-02T00:00:00Z" }];
    expect(newestFirst(input).map((x) => x.at)).toEqual([
      "2026-03-03T09:00:00Z",
      "2026-03-02T00:00:00Z",
      "2026-03-01T10:00:00Z",
    ]);
    expect(input[0].at).toBe("2026-03-01T10:00:00Z");
  });
  it("handles empty input", () => expect(newestFirst([])).toEqual([]));
});

describe("ActivitySchema", () => {
  it("rejects an empty sentence", () => {
    const r = ActivitySchema.safeParse({
      id: "a", recordType: "supplier", recordId: "s", at: "2026-01-01", by: "Asha", text: "", createdAt: "x", updatedAt: "x",
    });
    expect(r.success).toBe(false);
  });
});
