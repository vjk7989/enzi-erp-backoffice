// node:fs is imported dynamically so the file type-checks without @types/node.
async function readStyle(name: string): Promise<string> {
  const fsName: string = "node:fs";
  const pathName: string = "node:path";
  const fs = await import(/* @vite-ignore */ fsName);
  const path = await import(/* @vite-ignore */ pathName);
  const dir = (import.meta as unknown as { dirname: string }).dirname;
  return fs.readFileSync(path.join(dir, name), "utf8");
}

function rootVars(css: string): Map<string, string> {
  const m = /(?:^|\n)\s*:root\s*\{([^}]*)\}/.exec(css);
  if (!m) throw new Error(":root not found");
  const out = new Map<string, string>();
  for (const v of m[1].matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) out.set(v[1], v[2].trim());
  return out;
}

const TONES = ["amber", "green", "blue", "red", "neutral"] as const;

describe("tokens.css and globals.css edges (spec 1, ADR-022)", () => {
  let tokens = "";
  let globals = "";
  beforeAll(async () => {
    tokens = await readStyle("tokens.css");
    globals = await readStyle("globals.css");
  });

  it("light only: no .dark selector anywhere", () => {
    expect(tokens).not.toMatch(/\.dark\b/);
    expect(globals).not.toMatch(/\.dark\b/);
  });

  it("light only: no @custom-variant dark", () => {
    expect(tokens).not.toMatch(/@custom-variant\s+dark/);
    expect(globals).not.toMatch(/@custom-variant\s+dark/);
  });

  it("no prefers-color-scheme: dark media query", () => {
    expect(tokens + globals).not.toMatch(/prefers-color-scheme\s*:\s*dark/);
  });

  it.each(TONES)("status tone %s has fill and foreground vars", (tone) => {
    const v = rootVars(tokens);
    expect(v.get(`status-${tone}`) ?? "").not.toBe("");
    expect(v.get(`status-${tone}-foreground`) ?? "").not.toBe("");
    expect(v.get(`status-${tone}`)).not.toBe(v.get(`status-${tone}-foreground`));
  });

  it.each(TONES)("status tone %s is exposed in @theme inline", (tone) => {
    expect(globals).toMatch(new RegExp(`--color-status-${tone}:\\s*var\\(--status-${tone}\\)`));
    expect(globals).toMatch(
      new RegExp(`--color-status-${tone}-foreground:\\s*var\\(--status-${tone}-foreground\\)`),
    );
  });

  it("ink tone has fill and foreground", () => {
    const v = rootVars(tokens);
    expect(v.get("ink") ?? "").not.toBe("");
    expect(v.get("ink-foreground") ?? "").not.toBe("");
  });

  it("--primary-foreground is ink, not white (AA rule, spec 8)", () => {
    const v = rootVars(tokens);
    const pf = v.get("primary-foreground") ?? "";
    expect(pf).toBe(v.get("foreground"));
    expect(pf).toMatch(/oklch\(0\.187 0\.004 85\)|#141311/i);
    expect(pf).not.toMatch(/#fff\b|#ffffff|white|oklch\(1 0 0\)|oklch\(0\.98/i);
  });

  it("fonts reference next/font vars --font-manrope, --font-bricolage, --font-plex-mono", () => {
    const v = rootVars(tokens);
    expect(v.get("font-sans")).toMatch(/^var\(--font-manrope\)/);
    expect(v.get("font-display")).toMatch(/^var\(--font-bricolage\)/);
    expect(v.get("font-mono")).toMatch(/^var\(--font-plex-mono\)/);
  });

  it("numeric text is tabular with slashed zero", () => {
    expect(globals).toMatch(/\[data-numeric\]/);
    expect(globals).toMatch(/font-variant-numeric:\s*tabular-nums slashed-zero/);
  });

  it("swatches: all six seed colours defined", () => {
    const v = rootVars(tokens);
    for (const s of ["ember", "bone", "charcoal", "sage", "navy", "stone"]) {
      expect(v.get(`swatch-${s}`) ?? "").not.toBe("");
    }
  });
});
