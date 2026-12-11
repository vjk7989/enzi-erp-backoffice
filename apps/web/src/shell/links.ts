// The only place record URLs are built (ADR-029): the demo is a static site, so a record's id travels in the query string.
// No basePath here; next/link and the router add it.

export type RecordKind =
  | "purchase-orders"
  | "receipts"
  | "invoices"
  | "returns"
  | "suppliers"
  | "materials"
  | "contracts"
  | "templates"
  | "price-lists"
  | "requisitions"
  | "quotes"
  | "samples"
  | "locations"
  | "styles"
  | "transfers";

const withId = (path: string, id: string) => `${path}?id=${encodeURIComponent(id)}`;

const base = (kind: RecordKind) => (kind === "styles" || kind === "locations" || kind === "transfers" ? "/stock" : "/buying");

export const recordHref = (kind: RecordKind, id: string) => withId(`${base(kind)}/${kind}/view`, id);
export const editHref = (kind: RecordKind, id: string) => withId(`${base(kind)}/${kind}/edit`, id);
export const compareHref = (id: string) => withId("/buying/quotes/compare", id);
export const printHref = (id: string) => withId("/buying/purchase-orders/print", id);

/** A SKU page; the optional place and state narrow its movement history. */
export const skuHref = (id: string, filter: { place?: string; state?: string } = {}) => {
  const q = new URLSearchParams({ id });
  if (filter.place) q.set("place", filter.place);
  if (filter.state) q.set("state", filter.state);
  return `/stock/sku/view?${q.toString()}`;
};
