import { compareHref, editHref, recordHref, type RecordKind } from "./links";

const kinds: RecordKind[] = [
  "purchase-orders",
  "receipts",
  "invoices",
  "returns",
  "suppliers",
  "materials",
  "contracts",
  "requisitions",
  "quotes",
  "samples",
];

const awkward = [
  ["a space", "ST 22"],
  ["a slash", "ST/22/91"],
  ["a question mark", "what?x"],
  ["an ampersand and equals", "a&b=c"],
  ["a hash", "inv#7"],
  ["a percent sign", "100%"],
  ["an already-encoded looking id", "a%20b"],
  ["a plus sign", "a+b"],
  ["unicode", "बिल-००१ ✓ café"],
  ["a backslash (Windows-style)", "C:\\inv\\001"],
  ["leading and trailing spaces", "  po-1  "],
];

const idOf = (href: string) => new URL(href, "http://x").searchParams.get("id");
const pathOf = (href: string) => new URL(href, "http://x").pathname;

describe("record links edge cases", () => {
  describe.each([
    ["recordHref", (id: string) => recordHref("invoices", id), "/buying/invoices/view"],
    ["editHref", (id: string) => editHref("invoices", id), "/buying/invoices/edit"],
    ["compareHref", (id: string) => compareHref(id), "/buying/quotes/compare"],
  ] as const)("%s", (_name, build, path) => {
    it.each(awkward)("round-trips an id with %s and keeps the path", (_what, id) => {
      const href = build(id);
      expect(href).toBe(`${path}?id=${encodeURIComponent(id)}`);
      expect(pathOf(href)).toBe(path);
      expect(idOf(href)).toBe(id);
      // Nothing in the id can start a fragment or a second parameter.
      expect(href.indexOf("#")).toBe(-1);
      expect(href.split("?")).toHaveLength(2);
      expect(href.slice(href.indexOf("?") + 1).split("&")).toHaveLength(1);
    });

    it("keeps an empty id as an empty id= (no crash, no 'undefined')", () => {
      expect(build("")).toBe(`${path}?id=`);
      expect(idOf(build(""))).toBe("");
    });

    it("has no base path", () => {
      const href = build("x");
      expect(href.startsWith("/buying/")).toBe(true);
      expect(href).not.toContain("enzi-erp-backoffice");
      expect(href).not.toMatch(/\/\?/); // no trailing slash before the query
    });
  });

  it.each(kinds)("%s view and edit links differ only in the last path segment", (kind) => {
    expect(pathOf(recordHref(kind, "id-1"))).toBe(`/buying/${kind}/view`);
    expect(pathOf(editHref(kind, "id-1"))).toBe(`/buying/${kind}/edit`);
    expect(idOf(recordHref(kind, "a/b?c"))).toBe("a/b?c");
    expect(idOf(editHref(kind, "a/b?c"))).toBe("a/b?c");
  });

  it("encodes a percent sign so it is not decoded twice", () => {
    expect(recordHref("quotes", "%41")).toBe("/buying/quotes/view?id=%2541");
    expect(idOf(recordHref("quotes", "%41"))).toBe("%41");
  });
});
