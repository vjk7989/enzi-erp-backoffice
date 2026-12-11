// S4.1.1 edges: Warehouse record links (plan S4.1.1 AC 3, ADR-035 d1: existing /stock and /selling records stay put).
import { editHref, recordHref, type RecordKind } from "./links";
import { areaForPath } from "./nav";

const WAREHOUSE: RecordKind[] = ["arrivals", "transfer-batches", "manifests"];
const STOCK: RecordKind[] = ["styles", "locations", "transfers"];
const SELLING: RecordKind[] = ["orders", "shipments", "customer-returns", "customers", "sales", "till-sessions", "tax-invoices", "credit-notes"];
const BUYING: RecordKind[] = ["purchase-orders", "receipts", "invoices", "returns", "suppliers", "materials", "contracts", "templates", "price-lists", "requisitions", "quotes", "samples"];

const awkward = [
  ["a space", "ARR 0001"],
  ["a slash", "TB/2627/0001"],
  ["a question mark", "what?x"],
  ["an ampersand and equals", "a&b=c"],
  ["a hash", "man#7"],
  ["a percent sign", "100%"],
  ["an already-encoded looking id", "a%20b"],
  ["a plus sign", "a+b"],
  ["unicode", "मैनिफेस्ट-००१ ✓"],
  ["a backslash (Windows-style)", "C:\\wh\\arr\\001"],
  ["leading and trailing spaces", "  ARR-1  "],
  ["dots that look like a parent path", "../../stock"],
  ["a carton code", "TR-000123-C2"],
];

const idOf = (href: string) => new URL(href, "http://x").searchParams.get("id");
const pathOf = (href: string) => new URL(href, "http://x").pathname;
const onlyOneId = (href: string) => {
  expect(href.indexOf("#")).toBe(-1);
  expect(href.split("?")).toHaveLength(2);
  expect(href.slice(href.indexOf("?") + 1).split("&")).toHaveLength(1);
};

describe("Warehouse record kinds live under /warehouse (AC 3)", () => {
  it.each(WAREHOUSE)("%s view and edit go to /warehouse/<kind>/view|edit", (kind) => {
    expect(recordHref(kind, "x1")).toBe(`/warehouse/${kind}/view?id=x1`);
    expect(editHref(kind, "x1")).toBe(`/warehouse/${kind}/edit?id=x1`);
  });

  it.each(WAREHOUSE)("%s links land in the Warehouse area", (kind) => {
    expect(areaForPath(recordHref(kind, "a/b#c"))?.area).toBe("warehouse");
    expect(areaForPath(editHref(kind, "a?b"))?.area).toBe("warehouse");
  });

  it.each(WAREHOUSE.flatMap((k) => awkward.map(([what, id]) => [k, what, id] as const)))("%s round-trips an id with %s", (kind, _what, id) => {
    for (const href of [recordHref(kind, id), editHref(kind, id)]) {
      expect(idOf(href)).toBe(id);
      expect(pathOf(href).startsWith(`/warehouse/${kind}/`)).toBe(true);
      onlyOneId(href);
    }
  });

  it.each(WAREHOUSE)("%s keeps an empty id as an empty id=", (kind) => {
    expect(recordHref(kind, "")).toBe(`/warehouse/${kind}/view?id=`);
    expect(idOf(editHref(kind, ""))).toBe("");
  });

  it("does not double-decode a percent", () => {
    expect(idOf(recordHref("manifests", "%41"))).toBe("%41");
    expect(recordHref("manifests", "%41")).toBe("/warehouse/manifests/view?id=%2541");
  });
});

describe("transfer-batches is not transfers", () => {
  it("a stock transfer stays under /stock; a transfer batch goes under /warehouse", () => {
    expect(recordHref("transfers", "TR-000123")).toBe("/stock/transfers/view?id=TR-000123");
    expect(recordHref("transfer-batches", "TR-000123")).toBe("/warehouse/transfer-batches/view?id=TR-000123");
    expect(areaForPath(recordHref("transfers", "x"))?.area).toBe("stock");
  });
});

describe("existing kinds are unchanged (AC 3)", () => {
  it.each(STOCK)("%s stays under /stock", (kind) => {
    expect(recordHref(kind, "x")).toBe(`/stock/${kind}/view?id=x`);
    expect(editHref(kind, "x")).toBe(`/stock/${kind}/edit?id=x`);
  });

  it.each(SELLING)("%s stays under /selling", (kind) => {
    expect(recordHref(kind, "x")).toBe(`/selling/${kind}/view?id=x`);
    expect(editHref(kind, "x")).toBe(`/selling/${kind}/edit?id=x`);
  });

  it.each(BUYING)("%s stays under /buying", (kind) => {
    expect(recordHref(kind, "x")).toBe(`/buying/${kind}/view?id=x`);
  });

  it("no non-Warehouse kind lands in /warehouse", () => {
    for (const kind of [...STOCK, ...SELLING, ...BUYING]) expect(pathOf(recordHref(kind, "x")).startsWith("/warehouse/"), kind).toBe(false);
  });
});

describe("an unknown kind (outside the type) keeps the old fallback", () => {
  it.each(["arrival", "Arrivals", "manifest", "transfer-batch", "putaway", "warehouse", ""])("%j falls back to /buying, never /warehouse", (kind) => {
    const href = recordHref(kind as RecordKind, "x");
    expect(href).toBe(`/buying/${kind}/view?id=x`);
    expect(pathOf(href).startsWith("/warehouse")).toBe(false);
  });
});
