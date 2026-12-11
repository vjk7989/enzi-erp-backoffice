// S3.1.1 edges: Selling record links and the tax invoice print link (plan S3.1.1 AC 5).
import { editHref, printHref, recordHref, taxInvoicePrintHref, type RecordKind } from "./links";
import { areaForPath } from "./nav";

const SELLING: RecordKind[] = ["orders", "shipments", "customer-returns", "customers", "sales", "till-sessions", "tax-invoices", "credit-notes"];

const awkward = [
  ["a space", "ENZ 100245"],
  ["a slash", "INV/2627/0001"],
  ["a question mark", "what?x"],
  ["an ampersand and equals", "a&b=c"],
  ["a hash", "inv#7"],
  ["a percent sign", "100%"],
  ["an already-encoded looking id", "a%20b"],
  ["a plus sign", "a+b"],
  ["unicode", "बिल-००१ ✓ café"],
  ["a backslash (Windows-style)", "C:\\inv\\001"],
  ["leading and trailing spaces", "  ENZ-1  "],
  ["dots that look like a parent path", "../../buying"],
];

const idOf = (href: string) => new URL(href, "http://x").searchParams.get("id");
const pathOf = (href: string) => new URL(href, "http://x").pathname;

const onlyOneId = (href: string) => {
  expect(href.indexOf("#")).toBe(-1);
  expect(href.split("?")).toHaveLength(2);
  expect(href.slice(href.indexOf("?") + 1).split("&")).toHaveLength(1);
};

describe("Selling record kinds live under /selling", () => {
  it.each(SELLING)("%s view and edit go to /selling/<kind>/view|edit", (kind) => {
    expect(recordHref(kind, "x1")).toBe(`/selling/${kind}/view?id=x1`);
    expect(editHref(kind, "x1")).toBe(`/selling/${kind}/edit?id=x1`);
  });

  it.each(SELLING)("%s links land in the Selling area", (kind) => {
    expect(areaForPath(recordHref(kind, "a/b#c"))?.area).toBe("selling");
    expect(areaForPath(editHref(kind, "a?b"))?.area).toBe("selling");
  });

  it.each(SELLING.flatMap((k) => awkward.map(([what, id]) => [k, what, id] as const)))("%s round-trips an id with %s", (kind, _what, id) => {
    for (const href of [recordHref(kind, id), editHref(kind, id)]) {
      expect(idOf(href)).toBe(id);
      expect(pathOf(href).startsWith(`/selling/${kind}/`)).toBe(true);
      onlyOneId(href);
    }
  });

  it.each(SELLING)("%s keeps an empty id as an empty id=", (kind) => {
    expect(recordHref(kind, "")).toBe(`/selling/${kind}/view?id=`);
    expect(idOf(editHref(kind, ""))).toBe("");
  });
});

describe("the Buying kinds that share a word stay in Buying", () => {
  it("returns and invoices are Buying records, unlike customer-returns and tax-invoices", () => {
    expect(recordHref("returns", "r1")).toBe("/buying/returns/view?id=r1");
    expect(editHref("invoices", "i1")).toBe("/buying/invoices/edit?id=i1");
    expect(recordHref("customer-returns", "r1")).toBe("/selling/customer-returns/view?id=r1");
    expect(recordHref("tax-invoices", "i1")).toBe("/selling/tax-invoices/view?id=i1");
  });

  it.each(["purchase-orders", "receipts", "suppliers", "materials", "contracts", "requisitions", "quotes", "samples"] as RecordKind[])(
    "%s stays under /buying",
    (kind) => expect(pathOf(recordHref(kind, "x"))).toBe(`/buying/${kind}/view`),
  );

  it.each(["styles", "locations", "transfers"] as RecordKind[])("%s stays under /stock", (kind) =>
    expect(pathOf(recordHref(kind, "x"))).toBe(`/stock/${kind}/view`),
  );
});

describe("taxInvoicePrintHref", () => {
  it("points at /selling/tax-invoices/print with the id", () => {
    expect(taxInvoicePrintHref("INV-MH-2627-0001")).toBe("/selling/tax-invoices/print?id=INV-MH-2627-0001");
    expect(areaForPath(taxInvoicePrintHref("x"))?.area).toBe("selling");
  });

  it.each(awkward)("round-trips an id with %s", (_what, id) => {
    const href = taxInvoicePrintHref(id);
    expect(href).toBe(`/selling/tax-invoices/print?id=${encodeURIComponent(id)}`);
    expect(pathOf(href)).toBe("/selling/tax-invoices/print");
    expect(idOf(href)).toBe(id);
    onlyOneId(href);
  });

  it("keeps an empty id and does not double-decode a percent", () => {
    expect(taxInvoicePrintHref("")).toBe("/selling/tax-invoices/print?id=");
    expect(idOf(taxInvoicePrintHref("%41"))).toBe("%41");
  });

  it("differs from the purchase order print link", () => {
    expect(taxInvoicePrintHref("x")).not.toBe(printHref("x"));
    expect(pathOf(printHref("x"))).toBe("/buying/purchase-orders/print");
  });
});
