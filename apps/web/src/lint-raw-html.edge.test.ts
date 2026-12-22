// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

// E30.5: apps/web/eslint.config.mjs bans raw table/button/input/select/textarea in src/modules/**/*.tsx.
const WEB = fileURLToPath(new URL("..", import.meta.url));
const MESSAGE = "Use the @enzi/ui component (see packages/ui/CATALOG.md).";
const RULE = "no-restricted-syntax";

const eslint = new ESLint({ cwd: WEB });

async function rawHtmlErrors(code: string, rel: string) {
  const [result] = await eslint.lintText(code, { filePath: path.join(WEB, rel) });
  return result.messages.filter((m) => m.ruleId === RULE).map((m) => ({ message: m.message, severity: m.severity }));
}

const ui = (body: string) => `import { Button } from "@enzi/ui";\n\nexport function X() {\n  return ${body};\n}\n`;
const plain = (body: string) => `export function X() {\n  return ${body};\n}\n`;

const configText = readFileSync(path.join(WEB, "eslint.config.mjs"), "utf8");
const ignoresList = (() => {
  const block = /const RAW_HTML_TODAY = \[([\s\S]*?)\];/.exec(configText);
  return block ? Array.from(block[1].matchAll(/"([^"]+)"/g), (m) => m[1]) : [];
})();

describe("raw HTML lint rule in src/modules (E30.5)", { timeout: 60_000 }, () => {
  it("AC2: a raw <button> in a modules .tsx file errors with the exact message", async () => {
    expect(await rawHtmlErrors(plain(`<button type="button">Go</button>`), "src/modules/buying/x-new.tsx")).toEqual([
      { message: MESSAGE, severity: 2 },
    ]);
  });

  it("AC2: each of the five tags errors, self-closing too, and nested deep under modules", async () => {
    const code = plain(
      `<div><table><tbody><tr><td /></tr></tbody></table><button /><input /><select /><textarea /></div>`,
    );
    const errs = await rawHtmlErrors(code, "src/modules/a/b/c/deep.tsx");
    expect(errs).toHaveLength(5);
    expect(errs.every((e) => e.message === MESSAGE && e.severity === 2)).toBe(true);
  });

  it("AC2: <Button> from @enzi/ui passes", async () => {
    expect(await rawHtmlErrors(ui(`<Button>Go</Button>`), "src/modules/buying/x-new.tsx")).toEqual([]);
  });

  it("AC2: lookalikes pass: other lowercase tags (tbody, tr, td, form, label) and member names like <ui.button>", async () => {
    const code = plain(`<form><label>a</label><tbody><tr><td>1</td></tr></tbody><ui.button /><Table /></form>`);
    expect(await rawHtmlErrors(code, "src/modules/buying/x-new.tsx")).toEqual([]);
  });

  it("AC2: test files under modules are excluded (*.test.tsx)", async () => {
    expect(await rawHtmlErrors(plain(`<button>Go</button>`), "src/modules/buying/x-new.test.tsx")).toEqual([]);
  });

  it("AC2: files outside src/modules pass (src/shell)", async () => {
    expect(await rawHtmlErrors(plain(`<button>Go</button>`), "src/shell/x-new.tsx")).toEqual([]);
  });

  it("AC2: the rule is scoped to .tsx: a modules .ts file is not checked", async () => {
    // .ts cannot hold JSX; this pins that the glob is *.tsx only (plain code, no rule hit).
    expect(await rawHtmlErrors(`export const button = "button";\n`, "src/modules/buying/x-new.ts")).toEqual([]);
  });

  it("AC2: a file on the ignores list may still use raw tags", async () => {
    expect(ignoresList.length).toBeGreaterThan(0);
    expect(await rawHtmlErrors(plain(`<button>Go</button>`), ignoresList[0])).toEqual([]);
  });

  it("AC2: the ignores list has the 42 existing files (E20.6 migrated payment-runs/make-dialog.tsx), no duplicates, all under src/modules and .tsx", () => {
    expect(ignoresList).toHaveLength(42);
    expect(new Set(ignoresList).size).toBe(ignoresList.length);
    expect(ignoresList.filter((f) => !/^src\/modules\/.+\.tsx$/.test(f))).toEqual([]);
  });

  it("AC2: every file on the ignores list exists on disk (the list must not rot)", () => {
    expect(ignoresList.filter((f) => !existsSync(path.join(WEB, ...f.split("/"))))).toEqual([]);
  });

  it("AC2: every file on the ignores list still has a raw tag (migrated files leave the list)", () => {
    const raw = /<(?:table|button|input|select|textarea)[\s/>]/;
    const clean = ignoresList.filter((f) => existsSync(path.join(WEB, f)) && !raw.test(readFileSync(path.join(WEB, f), "utf8")));
    expect(clean).toEqual([]);
  });
});
