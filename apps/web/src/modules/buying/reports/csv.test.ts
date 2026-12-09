import { toCsv } from "./csv";

describe("toCsv", () => {
  it("writes a header and rows with CRLF and no thousands separators", () => {
    expect(toCsv(["A", "B"], [["x", 1234567.5]])).toBe("A,B\r\nx,1234567.5");
  });
  it("quotes commas, quotes and line breaks, doubling inner quotes", () => {
    expect(toCsv(["h"], [["a,b"], ['say "hi"'], ["l1\nl2"]])).toBe('h\r\n"a,b"\r\n"say ""hi"""\r\n"l1\nl2"');
  });
  it("handles no rows and empty cells", () => {
    expect(toCsv(["A"], [])).toBe("A");
    expect(toCsv(["A", "B"], [["", 0]])).toBe("A,B\r\n,0");
  });
});
