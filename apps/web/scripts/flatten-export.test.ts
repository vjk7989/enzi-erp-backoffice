// @ts-expect-error the script is plain JavaScript
import { flattenExport } from "./flatten-export.mjs";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const put = (root: string, rel: string, text: string) => {
  const file = join(root, ...rel.split("/"));
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, text);
};

let out: string;
beforeEach(() => {
  out = mkdtempSync(join(tmpdir(), "flatten-"));
});
afterEach(() => rmSync(out, { recursive: true, force: true }));

describe("flattenExport", () => {
  it("copies a nested segment payload to the flat name in the folder the client asks from", () => {
    put(out, "buying/purchase-orders/__next.!KGNvbnNvbGUp/buying/purchase-orders/__PAGE__.txt", "payload");
    expect(flattenExport(out)).toBe(1);
    const flat = join(out, "buying", "purchase-orders", "__next.!KGNvbnNvbGUp.buying.purchase-orders.__PAGE__.txt");
    expect(readFileSync(flat, "utf8")).toBe("payload");
    // the nested original stays
    expect(existsSync(join(out, "buying/purchase-orders/__next.!KGNvbnNvbGUp/buying/purchase-orders/__PAGE__.txt"))).toBe(true);
  });

  it("handles several levels, a root-level folder and every file inside", () => {
    put(out, "__next.!KGNvbnNvbGUp/today/__PAGE__.txt", "a");
    put(out, "__next.!KGNvbnNvbGUp/today/other.txt", "b");
    put(out, "buying/contracts/view/__next.!KGNvbnNvbGUp/buying/contracts/view/__PAGE__.txt", "c");
    expect(flattenExport(out)).toBe(3);
    expect(readFileSync(join(out, "__next.!KGNvbnNvbGUp.today.__PAGE__.txt"), "utf8")).toBe("a");
    expect(existsSync(join(out, "__next.!KGNvbnNvbGUp.today.other.txt"))).toBe(true);
    expect(existsSync(join(out, "buying/contracts/view/__next.!KGNvbnNvbGUp.buying.contracts.view.__PAGE__.txt"))).toBe(true);
  });

  it("is idempotent: running it again writes the same files and adds nothing else", () => {
    put(out, "buying/__next.!KGNvbnNvbGUp/buying/__PAGE__.txt", "x");
    expect(flattenExport(out)).toBe(1);
    const before = readdirSync(join(out, "buying")).sort();
    expect(flattenExport(out)).toBe(1);
    expect(readdirSync(join(out, "buying")).sort()).toEqual(before);
  });

  it("leaves other files and the _next folder alone, and does nothing for an export with no nested folders", () => {
    put(out, "_next/static/chunks/a.js", "js");
    put(out, "index.html", "<html>");
    put(out, "buying/__next._tree.txt", "tree");
    expect(flattenExport(out)).toBe(0);
    expect(readdirSync(out).sort()).toEqual(["_next", "buying", "index.html"]);
    expect(readdirSync(join(out, "buying"))).toEqual(["__next._tree.txt"]);
  });

  it("says so when there is no export folder", () => {
    expect(() => flattenExport(join(out, "missing"))).toThrow(/No export folder/);
  });
});
