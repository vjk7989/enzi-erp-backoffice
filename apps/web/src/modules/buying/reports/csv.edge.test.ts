import { afterEach, describe, expect, it, vi } from "vitest";
import { downloadCsv, toCsv } from "./csv";

const lines = (csv: string) => csv.split("\r\n");

describe("edge: toCsv header and empty data", () => {
  it("no rows still gives the header row, and only it", () => {
    expect(toCsv(["Status", "Orders", "Value"], [])).toBe("Status,Orders,Value");
  });

  it("header cells are escaped like data cells", () => {
    expect(toCsv(["Value, ₹", 'Say "x"'], [])).toBe('"Value, ₹","Say ""x"""');
  });

  it("an empty header and no rows gives an empty string, not a stray separator", () => {
    expect(toCsv([], [])).toBe("");
  });
});

describe("edge: toCsv escaping", () => {
  it("quotes a lone carriage return", () => {
    expect(lines(toCsv(["h"], [["a\rb"]]))[1]).toBe('"a\rb"');
  });

  it("quotes a cell that is only a quote", () => {
    expect(lines(toCsv(["h"], [['"']]))[1]).toBe('""""');
  });

  it("keeps an embedded CRLF inside one quoted cell", () => {
    expect(toCsv(["h"], [["a\r\nb"]])).toBe('h\r\n"a\r\nb"');
  });

  // AC: "proper escaping of ... leading/trailing spaces". Unquoted edge spaces are trimmed by many readers.
  it("quotes a cell with a leading space", () => {
    expect(lines(toCsv(["h"], [[" Lining"]]))[1]).toBe('" Lining"');
  });

  it("quotes a cell with a trailing space", () => {
    expect(lines(toCsv(["h"], [["Lining "]]))[1]).toBe('"Lining "');
  });

  it("leaves inner spaces alone", () => {
    expect(lines(toCsv(["h"], [["Tex Mills"]]))[1]).toBe("Tex Mills");
  });
});

describe("edge: toCsv numbers", () => {
  it("writes numbers plain: no rupee sign, no grouping, decimals kept", () => {
    expect(lines(toCsv(["n"], [[12345678], [0], [1234.56], [-500]])).slice(1)).toEqual(["12345678", "0", "1234.56", "-500"]);
  });

  it("a negative number stays a number and is not treated as a formula", () => {
    expect(lines(toCsv(["n"], [[-42]]))[1]).toBe("-42");
  });
});

describe("edge: toCsv unicode", () => {
  it("keeps ₹, U+2212 minus, en dash and non-Latin names unchanged", () => {
    const row = ["₹1,00,000", "−5", "–", "சென்னை Mills", "日本"];
    const out = lines(toCsv(["a", "b", "c", "d", "e"], [row]))[1];
    expect(out).toBe('"₹1,00,000",−5,–,சென்னை Mills,日本');
  });
});

describe("edge: toCsv formula injection (security)", () => {
  // A cell starting with = + - @ (or tab / CR) runs as a formula in Excel and Sheets. Supplier names and notes are
  // user-typed, so a text cell like this should be neutralised, for example with a leading apostrophe.
  const starts = /^"?[=+\-@\t\r]/;
  it.each([["=HYPERLINK(\"http://x\",\"y\")"], ["+1+1"], ["-2+3"], ["@SUM(A1:A2)"], ["=1+1"], ["\t=1"]])(
    "a text cell %j does not start with a formula trigger",
    (cell) => {
      const out = toCsv(["h"], [[cell]]).slice(3);
      expect(out).not.toMatch(starts);
    },
  );

  it("a plain text cell is not altered by any neutralising", () => {
    expect(lines(toCsv(["h"], [["Tex Mills"]]))[1]).toBe("Tex Mills");
  });
});

describe("edge: toCsv large table", () => {
  it("writes 20 000 rows with one line per row plus the header, quickly", () => {
    const rows = Array.from({ length: 20_000 }, (_, i) => [`PO-IN-${String(i).padStart(6, "0")}`, "Tex, Mills", i * 1000, i % 7 === 0 ? "" : 12.5]);
    const t0 = Date.now();
    const out = toCsv(["Order", "Supplier", "Value", "Pct"], rows);
    expect(Date.now() - t0).toBeLessThan(2000);
    const ls = lines(out);
    expect(ls).toHaveLength(20_001);
    expect(ls[0]).toBe("Order,Supplier,Value,Pct");
    expect(ls[19_999]).toBe('PO-IN-019998,"Tex, Mills",19998000,12.5');
    expect(ls[20_000]).toBe('PO-IN-019999,"Tex, Mills",19999000,'); // 19999 is a multiple of 7: empty cell
  });
});

describe("edge: downloadCsv", () => {
  const origCreate = URL.createObjectURL;
  const origRevoke = URL.revokeObjectURL;
  afterEach(() => {
    URL.createObjectURL = origCreate;
    URL.revokeObjectURL = origRevoke;
    vi.restoreAllMocks();
  });

  it("downloads a UTF-8 CSV Blob under the given file name and frees the URL", async () => {
    const create = vi.fn((_b: Blob) => "blob:csv");
    const revoke = vi.fn();
    URL.createObjectURL = create as never;
    URL.revokeObjectURL = revoke;
    let name = "";
    let href = "";
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      name = this.download;
      href = this.getAttribute("href") ?? "";
    });

    const text = toCsv(["Name", "Value"], [["₹ −", 5]]);
    downloadCsv("spend-2026-01-01-to-2026-12-31.csv", text);

    expect(name).toBe("spend-2026-01-01-to-2026-12-31.csv");
    expect(href).toBe("blob:csv");
    const blob = create.mock.calls[0][0];
    expect(blob.type).toMatch(/^text\/csv/);
    expect(blob.type).toMatch(/charset=utf-8/i);
    expect(await blob.text()).toBe(text);
    expect(revoke).toHaveBeenCalledWith("blob:csv");
  });

  it("downloads a header-only file for an empty table", async () => {
    const create = vi.fn((_b: Blob) => "blob:e");
    URL.createObjectURL = create as never;
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    downloadCsv("x.csv", toCsv(["A", "B"], []));
    expect(await create.mock.calls[0][0].text()).toBe("A,B");
  });
});
