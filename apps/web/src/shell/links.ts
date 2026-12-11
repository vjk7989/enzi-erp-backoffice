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
  | "transfers"
  | "orders"
  | "shipments"
  | "customer-returns"
  | "customers"
  | "sales"
  | "till-sessions"
  | "tax-invoices"
  | "credit-notes"
  | "arrivals"
  | "transfer-batches"
  | "manifests";

const withId = (path: string, id: string) => `${path}?id=${encodeURIComponent(id)}`;

const STOCK_KINDS: readonly RecordKind[] = ["styles", "locations", "transfers"];
const SELLING_KINDS: readonly RecordKind[] = ["orders", "shipments", "customer-returns", "customers", "sales", "till-sessions", "tax-invoices", "credit-notes"];
const WAREHOUSE_KINDS: readonly RecordKind[] = ["arrivals", "transfer-batches", "manifests"];
const base = (kind: RecordKind) =>
  STOCK_KINDS.includes(kind) ? "/stock" : SELLING_KINDS.includes(kind) ? "/selling" : WAREHOUSE_KINDS.includes(kind) ? "/warehouse" : "/buying";

export const recordHref = (kind: RecordKind, id: string) => withId(`${base(kind)}/${kind}/view`, id);
export const editHref = (kind: RecordKind, id: string) => withId(`${base(kind)}/${kind}/edit`, id);
export const compareHref = (id: string) => withId("/buying/quotes/compare", id);
export const taxInvoicePrintHref = (id: string) => withId("/selling/tax-invoices/print", id);
export const printHref = (id: string) => withId("/buying/purchase-orders/print", id);

/** A SKU page; the optional place and state narrow its movement history. */
export const skuHref = (id: string, filter: { place?: string; state?: string } = {}) => {
  const q = new URLSearchParams({ id });
  if (filter.place) q.set("place", filter.place);
  if (filter.state) q.set("state", filter.state);
  return `/stock/sku/view?${q.toString()}`;
};
