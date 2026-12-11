// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// S4.1.3: the domain package exports ./warehouse/*. src/warehouse has no module yet (S4.1.4 adds putaway.ts).
const pkg = JSON.parse(readFileSync(new URL("../../../../packages/domain/package.json", import.meta.url), "utf8")) as { exports: Record<string, string> };

describe("@enzi/domain/warehouse/* export", () => {
  it("maps to src/warehouse/*.ts like the other area subpaths", () => {
    expect(pkg.exports["./warehouse/*"]).toBe("./src/warehouse/*.ts");
    expect(pkg.exports["./stock/*"]).toBe("./src/stock/*.ts");
  });

  it("a warehouse module that does not exist does not resolve", async () => {
    await expect(import(/* @vite-ignore */ ["@enzi/domain", "warehouse", "no-such-module"].join("/"))).rejects.toThrow();
  });
});
