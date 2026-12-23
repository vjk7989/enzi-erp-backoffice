import { describe, expect, it } from "vitest";
import { readCsv } from "./csv";

// A copy of the escaping rule in apps/web/src/modules/buying/reports/csv.ts (domain cannot import web).
const escape = (s: string) => {
  const v = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\r\n]/.test(v) || v !== v.trim() ? `"${v.replace(/"/g, '""')}"` : v;
};
const toCsv = (rows: string[][]) => rows.map((r) => r.map(escape).join(",")).join("\r\n");

const table = (text: string) => {
  const result = readCsv(text);
  if ("error" in result) throw new Error(result.error);
  return result;
};
const error = (text: string) => {
  const result = readCsv(text);
  return "error" in result ? result.error : undefined;
};

describe("readCsv", () => {
  it("reads back what toCsv writes", () => {
    const rows = [
      ["=1+1", "+91", "-x", "@a", "\tt", "\rr"],
      ["a,b", 'say "hi"', "two\r\nlines", " pad ", "", "6\" pipe"],
    ];
    const result = table(toCsv([["a", "b", "c", "d", "e", "f"], ...rows]));
    expect(result.rows.map((r) => r.cells)).toEqual(rows);
  });

  it("counts file lines across endings, blank lines and quoted breaks", () => {
    for (const eol of ["\n", "\r\n", "\r"]) {
      const result = table(`\uFEFFCode,Name${eol}${eol}A,"x${eol}y"${eol},${eol}B,z${eol}`);
      expect(result.headings).toEqual(["Code", "Name"]);
      expect(result.rows).toEqual([
        { line: 3, cells: ["A", `x${eol}y`] },
        { line: 6, cells: ["B", "z"] },
      ]);
    }
  });

  it("fills short rows and marks rows with extra cells", () => {
    const result = table("a,b,,\n1\n1,2,,\n1,2,3");
    expect(result.headings).toEqual(["a", "b"]);
    expect(result.rows).toEqual([
      { line: 2, cells: ["1", ""] },
      { line: 3, cells: ["1", "2"] },
      { line: 4, cells: ["1", "2"], problem: "Line 4 has more cells than there are headings." },
    ]);
  });

  it("refuses each unreadable file with its own sentence", () => {
    const messages = ["", "a,b\n", "a,a\n1,2", 'a\n"1', "a;b\n1;2", "a\n\uFFFD"].map(error);
    expect(messages.every(Boolean)).toBe(true);
    expect(new Set(messages).size).toBe(messages.length);
    expect(messages.at(-1)).toBe("Save the file as CSV UTF-8 and try again.");
  });
});
