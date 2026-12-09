// S1.17.1 guards that are checked against the source tree: one repository per collection, no shims, local "today".
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

// Vitest runs from apps/web (jsdom gives import.meta.url a non-file scheme).
const WEB = process.cwd();
const BUYING = join(WEB, "src", "modules", "buying");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (name === "node_modules" || name.startsWith(".")) return [];
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}
const isSource = (p: string) => /\.(ts|tsx)$/.test(p) && !/\.test\.(ts|tsx)$/.test(p) && !p.endsWith("test-utils.tsx");
const rel = (p: string) => relative(WEB, p).split(sep).join("/");
const sources = [...walk(join(WEB, "src")), ...walk(join(WEB, "app"))].filter(isSource);
const read = (p: string) => readFileSync(p, "utf8");

describe("S1.17.1: calendar today", () => {
  it("no toISOString() sliced to a calendar date anywhere in src or app", () => {
    const hits = sources.filter((p) => /toISOString\(\)\s*\.\s*(slice|substring|substr)\(\s*0\s*,\s*10\s*\)|toISOString\(\)\s*\.\s*split\(\s*["']T["']\s*\)/.test(read(p)));
    expect(hits.map(rel)).toEqual([]);
  });

  it("no module keeps its own todayIso helper", () => {
    expect(sources.filter((p) => /\btodayIso\b/.test(read(p))).map(rel)).toEqual([]);
  });
});

describe("S1.17.1: one repository per collection", () => {
  const repos = sources.flatMap((p) =>
    [...read(p).matchAll(/createLocalRepository(?:<[^>]*>)?\(\s*\{[^}]*?name:\s*["']([^"']+)["']/gs)].map((m) => ({ name: m[1], file: rel(p) })),
  );

  it("finds the repositories", () => {
    expect(repos.map((r) => r.name)).toEqual(expect.arrayContaining(["suppliers", "materials", "purchase-orders", "supplier-invoices"]));
  });

  it("no collection name is created twice", () => {
    const seen = new Map<string, string[]>();
    for (const r of repos) seen.set(r.name, [...(seen.get(r.name) ?? []), r.file]);
    expect([...seen].filter(([, files]) => files.length > 1)).toEqual([]);
  });

  it("suppliers are owned by suppliers/data.ts and materials by materials/data.ts", () => {
    expect(repos.filter((r) => r.name === "suppliers").map((r) => r.file)).toEqual(["src/modules/buying/suppliers/data.ts"]);
    expect(repos.filter((r) => r.name === "materials").map((r) => r.file)).toEqual(["src/modules/buying/materials/data.ts"]);
  });
});

describe("S1.17.1: domain imports, no shims", () => {
  it("the old per-module domain and masters files are gone", () => {
    for (const f of [
      "purchase-orders/domain.ts",
      "purchase-orders/masters.ts",
      "receipts/domain.ts",
      "requisitions/domain.ts",
      "requisitions/masters.ts",
    ]) {
      expect(existsSync(join(BUYING, f)), f).toBe(false);
    }
  });

  it("no buying file only re-exports another module", () => {
    const shims = walk(BUYING)
      .filter(isSource)
      .filter((p) => {
        const code = read(p)
          .replace(/\/\/.*$/gm, "")
          .replace(/\/\*[\s\S]*?\*\//g, "")
          .trim();
        return code.length > 0 && code.split(/;\s*|\n+/).filter(Boolean).every((s) => /^\s*(export\s+(\*|\{[^}]*\}|type\s+\{[^}]*\})\s+from\s+["'][^"']+["']|["']use client["'])\s*$/.test(s));
      });
    expect(shims.map(rel)).toEqual([]);
  });

  it("no buying file imports a local domain module", () => {
    const hits = walk(BUYING)
      .filter((p) => /\.(ts|tsx)$/.test(p))
      .filter((p) => /from\s+["'](\.\.?\/)+([\w-]+\/)*domain["']/.test(read(p)));
    expect(hits.map(rel)).toEqual([]);
  });
});
