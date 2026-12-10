// @ts-expect-error the script is plain JavaScript
import { flattenExport } from "./flatten-export.mjs";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";

// Edge cases for S1.19.5 / ADR-031: flatten nested `__next.*` segment payloads to dot-joined flat names.

const put = (root: string, rel: string, text: string) => {
  const file = join(root, ...rel.split("/"));
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, text);
};
const read = (root: string, rel: string) => readFileSync(join(root, ...rel.split("/")), "utf8");
const has = (root: string, rel: string) => existsSync(join(root, ...rel.split("/")));

/** Every file under root as "rel/path" => content. */
const snapshot = (root: string) => {
  const files: Record<string, string> = {};
  const walk = (dir: string) => {
    for (const n of readdirSync(dir)) {
      const f = join(dir, n);
      if (statSync(f).isDirectory()) walk(f);
      else files[relative(root, f).split(sep).join("/")] = readFileSync(f, "utf8");
    }
  };
  walk(root);
  return files;
};

let out: string;
beforeEach(() => {
  out = mkdtempSync(join(tmpdir(), "flatten-edge-"));
});
afterEach(() => rmSync(out, { recursive: true, force: true }));

describe("flattenExport: copying", () => {
  it("copies a direct child file of the __next.* folder (no extra segments)", () => {
    put(out, "a/__next.G/__PAGE__.txt", "p");
    expect(flattenExport(out)).toBe(1);
    expect(read(out, "a/__next.G.__PAGE__.txt")).toBe("p");
  });

  it("handles deep nesting (6 segment levels)", () => {
    put(out, "x/__next.G/s1/s2/s3/s4/s5/s6/__PAGE__.txt", "deep");
    expect(flattenExport(out)).toBe(1);
    expect(read(out, "x/__next.G.s1.s2.s3.s4.s5.s6.__PAGE__.txt")).toBe("deep");
  });

  it("writes the flat file next to the __next.* folder, never in the root or the nested folder", () => {
    put(out, "a/b/c/__next.G/a/b/c/__PAGE__.txt", "p");
    flattenExport(out);
    expect(readdirSync(join(out, "a", "b", "c")).sort()).toEqual(["__next.G", "__next.G.a.b.c.__PAGE__.txt"]);
    expect(readdirSync(out)).toEqual(["a"]);
  });

  it("a root-level __next.* folder flattens into the root", () => {
    put(out, "__next.G/__PAGE__.txt", "root");
    put(out, "__next.G/today/__PAGE__.txt", "today");
    expect(flattenExport(out)).toBe(2);
    expect(read(out, "__next.G.__PAGE__.txt")).toBe("root");
    expect(read(out, "__next.G.today.__PAGE__.txt")).toBe("today");
  });

  it("several __next.* groups in the same folder are each flattened with their own prefix", () => {
    put(out, "buying/__next.!KGNvbnNvbGUp/buying/__PAGE__.txt", "console");
    put(out, "buying/__next.!KGF1dGgp/buying/__PAGE__.txt", "auth");
    put(out, "buying/__next._head/x.txt", "head");
    expect(flattenExport(out)).toBe(3);
    expect(read(out, "buying/__next.!KGNvbnNvbGUp.buying.__PAGE__.txt")).toBe("console");
    expect(read(out, "buying/__next.!KGF1dGgp.buying.__PAGE__.txt")).toBe("auth");
    expect(read(out, "buying/__next._head.x.txt")).toBe("head");
  });

  it("__next.* groups in many different folders at different depths", () => {
    put(out, "__next.G/r.txt", "1");
    put(out, "a/__next.G/a/r.txt", "2");
    put(out, "a/b/__next.G/a/b/r.txt", "3");
    put(out, "c/__next.H/c/r.txt", "4");
    expect(flattenExport(out)).toBe(4);
    expect(read(out, "__next.G.r.txt")).toBe("1");
    expect(read(out, "a/__next.G.a.r.txt")).toBe("2");
    expect(read(out, "a/b/__next.G.a.b.r.txt")).toBe("3");
    expect(read(out, "c/__next.H.c.r.txt")).toBe("4");
  });

  it("keeps !, (, ) and percent-encoding in names byte-for-byte (no decoding)", () => {
    put(out, "s/__next.!KGNvbnNvbGUp/(console)/%5Bid%5D/caf%C3%A9!/__PAGE__.txt", "enc");
    expect(flattenExport(out)).toBe(1);
    const names = readdirSync(join(out, "s"));
    expect(names).toContain("__next.!KGNvbnNvbGUp.(console).%5Bid%5D.caf%C3%A9!.__PAGE__.txt");
    expect(read(out, "s/__next.!KGNvbnNvbGUp.(console).%5Bid%5D.caf%C3%A9!.__PAGE__.txt")).toBe("enc");
  });

  it("segment names that already contain dots are joined verbatim", () => {
    put(out, "s/__next.G/v1.2/a.b/__PAGE__.txt", "dots");
    flattenExport(out);
    expect(read(out, "s/__next.G.v1.2.a.b.__PAGE__.txt")).toBe("dots");
  });

  it("an inner folder also named __next.* is treated as a plain segment of the outer group", () => {
    put(out, "s/__next.G/__next.H/x.txt", "inner");
    expect(flattenExport(out)).toBe(1);
    expect(read(out, "s/__next.G.__next.H.x.txt")).toBe("inner");
    expect(has(out, "s/__next.G/__next.H.x.txt")).toBe(false);
  });

  it("an empty __next.* folder writes nothing", () => {
    mkdirSync(join(out, "s", "__next.G", "empty"), { recursive: true });
    expect(flattenExport(out)).toBe(0);
    expect(readdirSync(join(out, "s"))).toEqual(["__next.G"]);
  });

  it("an empty export folder returns 0", () => {
    expect(flattenExport(out)).toBe(0);
  });

  it("copies binary content unchanged", () => {
    const bytes = Buffer.from([0, 255, 10, 13, 0x80, 0x7f]);
    mkdirSync(join(out, "s", "__next.G"), { recursive: true });
    writeFileSync(join(out, "s", "__next.G", "b.bin"), bytes);
    flattenExport(out);
    expect(readFileSync(join(out, "s", "__next.G.b.bin")).equals(bytes)).toBe(true);
  });
});

describe("flattenExport: leaves other files alone", () => {
  it("_next static assets, html, and non-__next folders are byte-identical after the run", () => {
    put(out, "_next/static/chunks/app/page-abc.js", "js");
    put(out, "_next/static/media/font.woff2", "font");
    put(out, "_next/static/css/x.css", "css");
    put(out, "index.html", "<html>");
    put(out, "404.html", "nf");
    put(out, "buying/index.html", "<b>");
    put(out, "buying/index.txt", "rsc");
    put(out, "buying/__next._tree.txt", "tree"); // already flat file: not a folder, ignored
    put(out, "next.G/a.txt", "not-a-group"); // no leading underscores
    put(out, "_next.G/a.txt", "single-underscore");
    put(out, "__nextG/a.txt", "no-dot");
    const before = snapshot(out);
    expect(flattenExport(out)).toBe(0);
    expect(snapshot(out)).toEqual(before);
  });

  it("the nested originals stay in place with the same content", () => {
    put(out, "s/__next.G/s/__PAGE__.txt", "orig");
    flattenExport(out);
    expect(read(out, "s/__next.G/s/__PAGE__.txt")).toBe("orig");
  });
});

describe("flattenExport: idempotent", () => {
  it("a second and third run produce the exact same tree and the same count", () => {
    put(out, "__next.G/a/__PAGE__.txt", "a");
    put(out, "x/y/__next.G/x/y/__PAGE__.txt", "b");
    put(out, "_next/static/c.js", "c");
    const n1 = flattenExport(out);
    const s1 = snapshot(out);
    const n2 = flattenExport(out);
    const n3 = flattenExport(out);
    expect([n1, n2, n3]).toEqual([2, 2, 2]);
    expect(snapshot(out)).toEqual(s1);
  });

  it("a re-run after the nested source changed refreshes the flat copy", () => {
    put(out, "s/__next.G/p.txt", "v1");
    flattenExport(out);
    put(out, "s/__next.G/p.txt", "v2");
    flattenExport(out);
    expect(read(out, "s/__next.G.p.txt")).toBe("v2");
  });
});

describe("flattenExport: collisions (current behaviour; LOSSY, flagged)", () => {
  // The code uses copyFileSync with no check, so a different existing flat file is overwritten without warning.
  it("a pre-existing different flat file is overwritten silently by the nested copy", () => {
    put(out, "s/__next.G.p.txt", "flat-original");
    put(out, "s/__next.G/p.txt", "nested");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => flattenExport(out)).not.toThrow();
    expect(read(out, "s/__next.G.p.txt")).toBe("nested"); // "flat-original" is lost
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    warn.mockRestore();
    error.mockRestore();
  });

  it("two nested files that map to the same flat name: one is lost, yet both are counted", () => {
    put(out, "s/__next.G/a.b/c.txt", "first");
    put(out, "s/__next.G/a/b.c.txt", "second");
    const n = flattenExport(out);
    const flats = readdirSync(join(out, "s")).filter((f) => f === "__next.G.a.b.c.txt");
    expect(flats).toHaveLength(1);
    expect(n).toBe(2); // the count reports 2 writes for 1 resulting file
    expect(["first", "second"]).toContain(read(out, "s/__next.G.a.b.c.txt"));
  });
});

describe("flattenExport: rejection paths", () => {
  it("throws on a missing folder and names the path", () => {
    const missing = join(out, "nope");
    expect(() => flattenExport(missing)).toThrow(new Error(`No export folder at ${missing}`));
  });

  it("throws on an empty-string outDir", () => {
    expect(() => flattenExport("")).toThrow(/No export folder/);
  });

  it("throws when outDir is a file, not a folder", () => {
    put(out, "file.txt", "x");
    expect(() => flattenExport(join(out, "file.txt"))).toThrow();
  });

  it("writes nothing when it throws on a missing folder", () => {
    expect(() => flattenExport(join(out, "missing"))).toThrow();
    expect(readdirSync(out)).toEqual([]);
  });
});

describe.runIf(process.platform === "win32")("flattenExport: Windows paths", () => {
  it("accepts a backslash outDir", () => {
    put(out, "s/__next.G/s/__PAGE__.txt", "w");
    const back = out.replace(/\//g, "\\");
    expect(flattenExport(back)).toBe(1);
    expect(read(out, "s/__next.G.s.__PAGE__.txt")).toBe("w");
  });

  it("accepts a forward-slash outDir", () => {
    put(out, "s/__next.G/p.txt", "f");
    expect(flattenExport(out.replace(/\\/g, "/"))).toBe(1);
    expect(read(out, "s/__next.G.p.txt")).toBe("f");
  });

  it("accepts a trailing backslash and mixed separators", () => {
    put(out, "a/b/__next.G/a/b/p.txt", "m");
    expect(flattenExport(`${out}\\`)).toBe(1);
    expect(flattenExport(`${out.replace(/\\/g, "/")}\\a/b\\..\\..`)).toBe(1);
    expect(read(out, "a/b/__next.G.a.b.p.txt")).toBe("m");
    expect(readdirSync(join(out, "a", "b")).sort()).toEqual(["__next.G", "__next.G.a.b.p.txt"]);
  });

  it("the flat name never contains a backslash", () => {
    put(out, "s/__next.G/x/y/p.txt", "n");
    flattenExport(out.replace(/\//g, "\\"));
    for (const n of readdirSync(join(out, "s"))) expect(n).not.toContain("\\");
  });

  it("a missing backslash outDir still throws", () => {
    expect(() => flattenExport(`${out}\\missing\\deeper`)).toThrow(/No export folder/);
  });
});
