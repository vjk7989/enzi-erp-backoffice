// Guards packages/ui/CATALOG.md against drift from the code (E30.1).
// node:fs is imported dynamically so the file type-checks without @types/node.
type Fs = { readFileSync(p: string, enc: string): string; existsSync(p: string): boolean; statSync(p: string): { isFile(): boolean } };
type Path = { join(...p: string[]): string; resolve(...p: string[]): string; dirname(p: string): string };

let fs: Fs;
let path: Path;
let SRC: string;
let ROOT: string;
let catalog: string;

beforeAll(async () => {
  const fsName: string = "node:fs";
  const pathName: string = "node:path";
  fs = await import(/* @vite-ignore */ fsName);
  path = await import(/* @vite-ignore */ pathName);
  SRC = (import.meta as unknown as { dirname: string }).dirname;
  ROOT = path.resolve(SRC, "../../..");
  catalog = fs.readFileSync(path.join(SRC, "../CATALOG.md"), "utf8");
});

const EXTS = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"];
// Relative imports in the catalogue are written from the suppliers module (the recipes' home).
const RECIPE_DIR = "apps/web/src/modules/buying/suppliers";

function resolveFile(base: string): string | null {
  for (const ext of EXTS) {
    const p = base + ext;
    if (fs.existsSync(p) && fs.statSync(p).isFile()) return p;
  }
  return null;
}

/** Resolves a specifier as written in the catalogue to a file or package dir; null if missing. */
function resolveSpecifier(spec: string): string | null {
  if (spec === "@enzi/ui") return resolveFile(path.join(SRC, "index"));
  if (spec.startsWith("@/")) return resolveFile(path.join(ROOT, "apps/web", spec.slice(2)));
  if (spec.startsWith(".")) return resolveFile(path.resolve(ROOT, RECIPE_DIR, spec));
  // bare package: must be installed for the web app
  const pkg = spec.startsWith("@") ? spec.split("/").slice(0, 2).join("/") : spec.split("/")[0];
  const dir = path.join(ROOT, "apps/web/node_modules", pkg);
  return fs.existsSync(dir) ? dir : null;
}

function namesIn(braces: string): string[] {
  return braces
    .split(",")
    .map((s) => s.trim().replace(/^type\s+/, ""))
    .filter(Boolean)
    .map((s) => (s.includes(" as ") ? s.split(" as ")[1] : s).trim());
}

/** Every exported name of a module, following `export *` and `export { } from`. */
function exportsOf(file: string, seen = new Set<string>()): Set<string> {
  const out = new Set<string>();
  if (seen.has(file)) return out;
  seen.add(file);
  const src = fs.readFileSync(file, "utf8");
  const dir = path.dirname(file);
  for (const m of src.matchAll(/export\s*\{([^}]*)\}/g)) namesIn(m[1]).forEach((n) => out.add(n));
  for (const m of src.matchAll(/export\s+\*\s+from\s+["']([^"']+)["']/g)) {
    const target = resolveFile(path.resolve(dir, m[1]));
    if (!target) throw new Error(`export * target missing: ${m[1]} in ${file}`);
    exportsOf(target, seen).forEach((n) => out.add(n));
  }
  for (const m of src.matchAll(
    /export\s+(?:declare\s+)?(?:default\s+)?(?:async\s+)?(?:function\*?|const|let|var|class|type|interface|enum)\s+([A-Za-z_$][\w$]*)/g,
  ))
    out.add(m[1]);
  return out;
}

function section(heading: string): string {
  const lines = catalog.split(/\r?\n/);
  const start = lines.findIndex((l) => l.trim() === heading);
  if (start < 0) return "";
  const level = heading.match(/^#+/)![0].length;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    const h = lines[i].match(/^(#+)\s/);
    if (h && h[1].length <= level) {
      end = i;
      break;
    }
  }
  return lines.slice(start + 1, end).join("\n");
}

function codeBlocks(text: string): string[] {
  return [...text.matchAll(/```tsx\r?\n([\s\S]*?)```/g)].map((m) => m[1]);
}

function importsIn(text: string): { names: string[]; spec: string }[] {
  const out: { names: string[]; spec: string }[] = [];
  for (const m of text.matchAll(/import\s+([^;"']*?)\s+from\s+["']([^"']+)["']/g)) {
    const clause = m[1];
    const names: string[] = [];
    const braces = clause.match(/\{([^}]*)\}/);
    if (braces) names.push(...namesIn(braces[1]));
    const def = clause.replace(/\{[^}]*\}/, "").replace(/,/g, "").replace(/^type\s+/, "").trim();
    if (def) names.push(def);
    out.push({ names, spec: m[2] });
  }
  return out;
}

const SHELL_BLOCKS = ["PageHeader", "ReadOnlyNotice", "recordHref", "useSession().can"];
const KIT = ["RecordGate", "ListScreen", "SelectFilter", "useZodForm", "FormScreen", "SimpleTable"];

describe("CATALOG.md stays in sync with @enzi/ui (E30.1)", () => {
  it("AC1: every name exported from src/index.ts (following re-exports) is mentioned in backticks", () => {
    const names = exportsOf(path.join(SRC, "index.ts"));
    // guard against a parser that silently finds nothing
    expect(names.size).toBeGreaterThan(50);
    expect(names).toContain("DataTable");
    expect(names).toContain("StatusTone");
    const missing = [...names].filter((n) => !catalog.includes("`" + n + "`"));
    expect(missing).toEqual([]);
  });

  it("every import specifier in the catalogue resolves to a real file or installed package", () => {
    const specs = new Set(importsIn(catalog).map((i) => i.spec));
    expect(specs.size).toBeGreaterThan(5);
    const broken = [...specs].filter((s) => resolveSpecifier(s) === null);
    expect(broken).toEqual([]);
  });

  it("every named import from a repo path is really exported by that file", () => {
    const wrong: string[] = [];
    for (const { names, spec } of importsIn(catalog)) {
      if (!(spec === "@enzi/ui" || spec.startsWith("@/") || spec.startsWith("."))) continue;
      const file = resolveSpecifier(spec);
      if (!file) continue; // reported by the resolve test
      const exported = exportsOf(file);
      for (const n of names) if (!exported.has(n)) wrong.push(`${n} from ${spec}`);
    }
    expect(wrong).toEqual([]);
  });

  it("every repo path written in backticks exists (Windows and POSIX separators alike)", () => {
    const paths = [...catalog.matchAll(/`((?:packages|apps)[\\/][^`\s]+)`/g)].map((m) => m[1]);
    expect(paths.length).toBeGreaterThan(0);
    const missing = paths.filter((p) => !fs.existsSync(path.join(ROOT, ...p.split(/[\\/]/).filter(Boolean))));
    expect(missing).toEqual([]);
  });

  it("AC2: App shell blocks names the four blocks, each with an import that resolves", () => {
    const shell = section("## App shell blocks");
    expect(shell).not.toBe("");
    for (const b of SHELL_BLOCKS) expect(shell).toContain("`" + b + "`");
    const imported = new Set(importsIn(shell).flatMap((i) => i.names));
    for (const n of ["PageHeader", "ReadOnlyNotice", "recordHref", "useSession"]) expect(imported).toContain(n);
    for (const { spec } of importsIn(shell)) expect(resolveSpecifier(spec), spec).not.toBeNull();
    // the shell blocks live in apps/web, not in @enzi/ui
    const ui = exportsOf(path.join(SRC, "index.ts"));
    for (const n of ["PageHeader", "ReadOnlyNotice", "recordHref", "useSession"]) expect(ui.has(n)).toBe(false);
  });

  it("AC3: three recipes (list, form, detail), each with one tsx block", () => {
    const recipes = section("## Recipes");
    for (const kind of ["List", "Form", "Detail"]) {
      const heading = catalog.split(/\r?\n/).find((l) => new RegExp(`^### ${kind} screen`).test(l));
      expect(heading, `${kind} recipe heading`).toBeDefined();
      const body = section(heading!.trim());
      expect(codeBlocks(body)).toHaveLength(1);
      expect(recipes).toContain(heading!.trim());
    }
  });

  it("every <Component in a recipe is a @enzi/ui export, an app shell block, or imported/declared in that recipe", () => {
    const ui = exportsOf(path.join(SRC, "index.ts"));
    const shell = new Set(SHELL_BLOCKS.map((b) => b.replace(/\(\)\.can$/, "")));
    const unknown: string[] = [];
    for (const block of codeBlocks(section("## Recipes"))) {
      const local = new Set<string>();
      for (const { names, spec } of importsIn(block)) if (spec !== "@enzi/ui") names.forEach((n) => local.add(n));
      for (const m of block.matchAll(/function\s+([A-Z]\w*)/g)) local.add(m[1]);
      for (const m of block.matchAll(/(?<![\w$])<([A-Z][\w.]*)/g)) {
        const name = m[1].split(".")[0];
        if (!ui.has(name) && !shell.has(name) && !local.has(name)) unknown.push(name);
      }
      // a ui component used in a recipe must also be imported from @enzi/ui in it
      const fromUi = new Set(importsIn(block).filter((i) => i.spec === "@enzi/ui").flatMap((i) => i.names));
      for (const m of block.matchAll(/(?<![\w$])<([A-Z]\w*)/g))
        if (ui.has(m[1]) && !fromUi.has(m[1])) unknown.push(`${m[1]} (not imported)`);
    }
    expect(unknown).toEqual([]);
  });

  it("AC4: Page kit (E30) lists all six blocks, none of them exported yet", () => {
    const kit = section("## Page kit (E30)");
    expect(kit).not.toBe("");
    for (const k of KIT) expect(kit).toMatch(new RegExp("^- `" + k.replace(/[()]/g, "\\$&") + "`", "m"));
    // placeholders only: if one ships, the catalogue must move it out of the kit section
    const ui = exportsOf(path.join(SRC, "index.ts"));
    expect(KIT.filter((k) => ui.has(k))).toEqual([]);
  });

  it("AC5: has a non-empty Rules section and stays under 450 lines", () => {
    const rules = section("## Rules");
    expect(rules.trim()).not.toBe("");
    expect(rules).toMatch(/^1\. /m);
    const lines = catalog.replace(/\r?\n$/, "").split(/\r?\n/).length;
    expect(lines).toBeLessThan(450);
    expect(lines).toBeGreaterThan(0);
  });
});
