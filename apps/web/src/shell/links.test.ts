import { compareHref, editHref, recordHref, type RecordKind } from "./links";

describe("record links", () => {
  it("puts the id in the query string for view, edit and compare", () => {
    expect(recordHref("purchase-orders", "po-in-000212")).toBe("/buying/purchase-orders/view?id=po-in-000212");
    expect(editHref("suppliers", "sup-shree")).toBe("/buying/suppliers/edit?id=sup-shree");
    expect(compareHref("rfq-001")).toBe("/buying/quotes/compare?id=rfq-001");
  });

  it("locations live under Stock", () => {
    expect(recordHref("locations", "loc-bhiwandi")).toBe("/stock/locations/view?id=loc-bhiwandi");
    expect(editHref("locations", "loc-bhiwandi")).toBe("/stock/locations/edit?id=loc-bhiwandi");
  });

  it("encodes ids that are not URL safe, such as a supplier invoice number", () => {
    expect(recordHref("invoices", "ST 22/91&x=1")).toBe("/buying/invoices/view?id=ST%2022%2F91%26x%3D1");
    expect(new URL(recordHref("invoices", "a&b=c"), "http://x").searchParams.get("id")).toBe("a&b=c");
  });

  it.each<RecordKind>(["purchase-orders", "receipts", "invoices", "returns", "suppliers", "materials", "contracts", "requisitions", "quotes", "samples"])(
    "%s has a view and an edit page and no base path",
    (kind) => {
      expect(recordHref(kind, "x")).toBe(`/buying/${kind}/view?id=x`);
      expect(editHref(kind, "x")).toBe(`/buying/${kind}/edit?id=x`);
    },
  );

  it("styles live under /stock", () => {
    expect(recordHref("styles", "sty-a")).toBe("/stock/styles/view?id=sty-a");
    expect(editHref("styles", "sty a")).toBe("/stock/styles/edit?id=sty%20a");
  });
});

describe("warehouse record kinds", () => {
  it.each<RecordKind>(["arrivals", "transfer-batches", "manifests"])("%s lives under /warehouse", (kind) => {
    expect(recordHref(kind, "x")).toBe(`/warehouse/${kind}/view?id=x`);
  });
});

describe("skuHref", () => {
  it("builds the SKU page link with optional place and state", async () => {
    const { skuHref } = await import("./links");
    expect(skuHref("sku-a")).toBe("/stock/sku/view?id=sku-a");
    expect(skuHref("sku-a", { place: "loc-x", state: "held" })).toBe("/stock/sku/view?id=sku-a&place=loc-x&state=held");
  });
});
