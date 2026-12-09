import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ATTENTION_KINDS, ATTENTION_SEVERITIES, ActivitySchema, newestFirst } from "./activity";

describe("newestFirst edges", () => {
  it("an empty list gives an empty list", () => {
    expect(newestFirst([])).toEqual([]);
  });

  it("keeps the original order for equal timestamps (stable)", () => {
    const at = "2026-03-01T10:00:00Z";
    const rows = ["a", "b", "c", "d"].map((id) => ({ id, at }));
    expect(newestFirst(rows).map((r) => r.id)).toEqual(["a", "b", "c", "d"]);
  });

  it("compares instants, not strings, across time-zone offsets", () => {
    const rows = [
      { id: "ist", at: "2026-03-01T10:00:00+05:30" }, // 04:30Z
      { id: "utc", at: "2026-03-01T05:00:00Z" },
    ];
    expect(newestFirst(rows).map((r) => r.id)).toEqual(["utc", "ist"]);
  });

  it("does not mutate the input", () => {
    const rows = Object.freeze([
      { id: "old", at: "2026-01-01T00:00:00Z" },
      { id: "new", at: "2026-02-01T00:00:00Z" },
    ]);
    expect(newestFirst(rows).map((r) => r.id)).toEqual(["new", "old"]);
    expect(rows.map((r) => r.id)).toEqual(["old", "new"]);
  });

  it("an invalid date does not scramble the valid ones and sorts last", () => {
    const rows = [
      { id: "old", at: "2026-01-01T00:00:00Z" },
      { id: "bad", at: "not a date" },
      { id: "new", at: "2026-02-01T00:00:00Z" },
    ];
    expect(newestFirst(rows).map((r) => r.id)).toEqual(["new", "old", "bad"]);
  });
});

describe("ActivitySchema", () => {
  const ok = { id: "a1", recordType: "supplier", recordId: "sup-1", at: "2026-03-01T10:00:00Z", by: "Aditi", text: "Put on hold", createdAt: "", updatedAt: "" };

  it("carries id, recordType, recordId, at, by, text", () => {
    expect(ActivitySchema.parse(ok)).toMatchObject({ id: "a1", recordType: "supplier", recordId: "sup-1", by: "Aditi", text: "Put on hold" });
  });

  it.each(["id", "recordType", "recordId", "at", "by", "text"])("refuses an empty %s", (k) => {
    expect(ActivitySchema.safeParse({ ...ok, [k]: "" }).success).toBe(false);
  });

  it("refuses an `at` that is not a date", () => {
    expect(ActivitySchema.safeParse({ ...ok, at: "yesterday-ish" }).success).toBe(false);
  });
});

describe("attention model", () => {
  it("includes contract-expiring and three severities", () => {
    expect(ATTENTION_KINDS).toContain("contract-expiring");
    expect(ATTENTION_SEVERITIES).toEqual(["info", "warning", "critical"]);
  });
});

describe("subpath exports (S1.4.2)", () => {
  const pkgUrl = new URL("../package.json", import.meta.url);
  const pkg = JSON.parse(readFileSync(pkgUrl, "utf8")) as { exports: Record<string, string> };

  it("maps ./procurement/* and ./activity, keeping the root export", () => {
    expect(pkg.exports["."]).toBe("./src/index.ts");
    expect(pkg.exports["./procurement/*"]).toBe("./src/procurement/*.ts");
    expect(pkg.exports["./activity"]).toBe("./src/activity.ts");
  });

  it.each(["contract", "supplier-performance"])("procurement/%s points at a file that exists", (name) => {
    const target = pkg.exports["./procurement/*"].replace("*", name);
    expect(existsSync(fileURLToPath(new URL(`../${target}`, import.meta.url)))).toBe(true);
  });

  it("./activity points at a file that exists", () => {
    expect(existsSync(fileURLToPath(new URL(`../${pkg.exports["./activity"]}`, import.meta.url)))).toBe(true);
  });
});
