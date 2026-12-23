import { describe, expect, it } from "vitest";
import { readCsv, type CsvTable, type PlanLine } from "./csv";

const table = (text: string): CsvTable => {
  const result = readCsv(text);
  if ("error" in result) throw new Error(result.error);
  return result;
};
const error = (text: string) => {
  const result = readCsv(text);
  return "error" in result ? result.error : undefined;
};
const lines = (text: string) => table(text).rows.map((r) => r.line);

describe("readCsv edges: line numbers and endings (AC1, AC2)", () => {
  it("counts the lines inside a quoted multi-line cell", () => {
    const t = table('code,note\n"A","one\ntwo\nthree"\nB,x');
    expect(t.rows.map((r) => [r.line, r.cells])).toEqual([
      [2, ["A", "one\ntwo\nthree"]],
      [5, ["B", "x"]],
    ]);
  });

  it("reads a file that ends lines with CR only", () => {
    const t = table("code,name\r1,Alpha\r2,Bravo");
    expect(t.headings).toEqual(["code", "name"]);
    expect(t.rows.map((r) => [r.line, r.cells])).toEqual([
      [2, ["1", "Alpha"]],
      [3, ["2", "Bravo"]],
    ]);
  });

  it("drops a byte-order mark before CRLF headings, and a trailing newline adds no row", () => {
    const t = table("\uFEFFcode,name\r\nA,Alpha\r\n");
    expect(t.headings).toEqual(["code", "name"]);
    expect(t.rows).toEqual([{ line: 2, cells: ["A", "Alpha"] }]);
  });

  it("skips blank and comma-only lines but keeps counting them", () => {
    expect(lines("a,b\n\n1,2\r\n,\r\n   \n3,4")).toEqual([3, 6]);
  });

  it("reads a quoted heading with a comma in it", () => {
    expect(table('"Code","Name, full"\nA,B').headings).toEqual(["Code", "Name, full"]);
  });

  it("drops empty headings at the end of the heading line", () => {
    const t = table("a,b,,\n1,2,,");
    expect(t.headings).toEqual(["a", "b"]);
    expect(t.rows[0]).toEqual({ line: 2, cells: ["1", "2"] });
  });
});

describe("readCsv edges: short and long rows (AC4)", () => {
  it("treats an empty quoted cell and a missing cell both as blank", () => {
    expect(table('a,b,c\n"",x').rows[0]).toEqual({ line: 2, cells: ["", "x", ""] });
  });

  it("allows extra blank cells but marks extra non-blank cells with the line number", () => {
    const t = table('a,b\n1,2,, \n3,4,"5"\n6,7');
    expect(t.rows[0]).toEqual({ line: 2, cells: ["1", "2"] });
    expect(t.rows[1].cells).toEqual(["3", "4"]);
    expect(t.rows[1].problem).toContain("Line 3");
    expect(t.rows[2].problem).toBeUndefined();
  });
});

describe("readCsv edges: the formula apostrophe (AC3)", () => {
  it("takes the apostrophe off before each formula start, even inside quotes", () => {
    const t = table("a,b,c,d,e\n'=SUM(A1),'+91,'-5,'@x,\"'=a,b\"");
    expect(t.rows[0].cells).toEqual(["=SUM(A1)", "+91", "-5", "@x", "=a,b"]);
  });

  it("keeps an apostrophe that is not before a formula start", () => {
    expect(table("a,b,c\n'abc,',it's").rows[0].cells).toEqual(["'abc", "'", "it's"]);
  });
});

describe("readCsv edges: refusals (AC5)", () => {
  it.each([
    ["nothing", ""],
    ["only spaces and line breaks", "  \r\n \n"],
    ["only a byte-order mark", "\uFEFF"],
  ])("refuses an empty file (%s)", (_, text) => {
    expect(error(text)).toBe("This file is empty.");
  });

  it("refuses headings with no rows, even with a trailing newline and blank lines", () => {
    expect(error("a,b\r\n")).toBe("This file has headings but no rows.");
    expect(error("a,b\n\n,\n")).toBe("This file has headings but no rows.");
  });

  it("refuses headings that repeat after trimming", () => {
    expect(error("code, code ,name\n1,2,3")).toBe('The heading "code" appears more than once.');
  });

  it("refuses headings that differ only in case (ruling: MRP and mrp repeat)", () => {
    expect(error("code,MRP,mrp\n1,2,3")).toMatch(/appears more than once/);
  });

  it("does not count two blank headings as a repeat", () => {
    expect(table("a,,,b\n1,2,3,4").headings).toEqual(["a", "", "", "b"]);
  });

  it("refuses an open quote and names the line it opened on", () => {
    expect(error('a,b\n1,2\n"x,3\n4,5')).toBe("A quote opened on line 3 or later is never closed.");
  });

  it("refuses a semicolon-separated file even when values contain commas", () => {
    expect(error("code;price\nA;1,50")).toBe(
      "This file is separated by semicolons. Save it as a comma-separated CSV and try again.",
    );
  });

  it("refuses text that is not UTF-8 before any other check", () => {
    expect(error("a,b\n1,\uFFFD")).toBe("Save the file as CSV UTF-8 and try again.");
    expect(error('\uFFFD"open')).toBe("Save the file as CSV UTF-8 and try again.");
  });
});

describe("PlanLine (AC6)", () => {
  it("has line, code, action and text", () => {
    const plan: PlanLine[] = (["create", "update", "unchanged", "error"] as const).map((action, i) => ({
      line: i + 2,
      code: `C${i}`,
      action,
      text: "",
    }));
    // @ts-expect-error an action outside the four is not a plan line
    const bad: PlanLine = { line: 1, code: "x", action: "delete", text: "" };
    expect(plan.map((p) => p.action)).toEqual(["create", "update", "unchanged", "error"]);
    expect(bad.line).toBe(1);
  });
});
