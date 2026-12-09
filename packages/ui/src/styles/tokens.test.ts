// Reads tokens.css from disk. node:fs is imported dynamically so the file
// type-checks without @types/node (not a dependency of @enzi/ui).
const REQUIRED = [
  "background",
  "foreground",
  "primary",
  "primary-foreground",
  "secondary",
  "muted",
  "accent",
  "destructive",
  "border",
  "input",
  "ring",
  "success",
  "warning",
  "primary-hover",
  "primary-text",
  "info",
  "border-strong",
  "track",
  "attention",
  "highlight",
  "highlight-row",
  "ink",
  "ink-foreground",
  "status-amber",
  "status-green",
  "status-blue",
  "status-red",
  "status-neutral",
  "swatch-ember",
  "font-display",
  "radius-pill",
  "shadow-card",
] as const;

async function readTokens(): Promise<string> {
  const fsName: string = "node:fs";
  const pathName: string = "node:path";
  const fs = await import(/* @vite-ignore */ fsName);
  const path = await import(/* @vite-ignore */ pathName);
  // vitest exposes import.meta.dirname (not in the ES lib typings).
  const dir = (import.meta as unknown as { dirname: string }).dirname;
  return fs.readFileSync(path.join(dir, "tokens.css"), "utf8");
}

function block(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(css);
  if (!m) throw new Error(`selector ${selector} not found in tokens.css`);
  return m[1];
}

function vars(body: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of body.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) out.set(m[1], m[2].trim());
  return out;
}

describe("tokens.css", () => {
  let css = "";
  beforeAll(async () => {
    css = await readTokens();
  });

  it("is non-empty", () => {
    expect(css.trim().length).toBeGreaterThan(0);
  });

  it(":root defines every required semantic variable", () => {
    const v = vars(block(css, ":root"));
    const missing = REQUIRED.filter((name) => !v.has(name));
    expect(missing).toEqual([]);
  });

  it(":root has non-empty values for required variables", () => {
    const v = vars(block(css, ":root"));
    for (const name of REQUIRED) expect(v.get(name) ?? "").not.toBe("");
  });

  it(":root defines --radius", () => {
    const v = vars(block(css, ":root"));
    expect(v.get("radius")).toMatch(/^\d*\.?\d+(rem|px|em)$/);
  });

  it("is light only: no .dark block", () => {
    expect(css).not.toMatch(/\.dark\s*\{/);
  });
});
