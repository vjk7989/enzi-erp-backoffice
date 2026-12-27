// The only place record URLs are built (ADR-029): the demo is a static site, so a record's id travels in the query string.
// No basePath here; next/link and the router add it.

export type RecordKind =
  | "purchase-orders"
  | "budgets"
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
  | "cases"
  | "sales"
  | "till-sessions"
  | "tax-invoices"
  | "credit-notes"
  | "arrivals"
  | "incoming-shipments"
  | "transfer-batches"
  | "manifests"
  | "promotions"
  | "tech-packs"
  | "production-orders"
  | "inspections"
  | "actions"
  | "journals"
  | "payment-runs"
  | "landed-costs"
  | "books"
  | "periods"
  | "adjustments"
  | "counts"
  | "business-customers"
  | "business-orders"
  | "receivables";

const withId = (path: string, id: string) => `${path}?id=${encodeURIComponent(id)}`;

const STOCK_KINDS: readonly RecordKind[] = ["styles", "locations", "transfers", "adjustments", "counts"];
const SELLING_KINDS: readonly RecordKind[] = ["orders", "shipments", "customer-returns", "customers", "cases", "sales", "till-sessions", "tax-invoices", "credit-notes", "promotions", "business-customers", "business-orders"];
const WAREHOUSE_KINDS: readonly RecordKind[] = ["arrivals", "transfer-batches", "manifests"];
const MAKING_KINDS: readonly RecordKind[] = ["tech-packs", "production-orders", "inspections", "actions"];
const MONEY_KINDS: readonly RecordKind[] = ["journals", "payment-runs", "landed-costs", "books", "periods", "receivables"];
const base = (kind: RecordKind) =>
  STOCK_KINDS.includes(kind) ? "/stock" : SELLING_KINDS.includes(kind) ? "/selling" : WAREHOUSE_KINDS.includes(kind) ? "/warehouse" : MAKING_KINDS.includes(kind) ? "/making" : MONEY_KINDS.includes(kind) ? "/money" : "/buying";

export const recordHref = (kind: RecordKind, id: string) => withId(`${base(kind)}/${kind === "incoming-shipments" ? "shipments" : kind}/view`, id);
export const editHref = (kind: RecordKind, id: string) => withId(`${base(kind)}/${kind}/edit`, id);
/** The new corrective action form, filled in from where the problem was found. */
export const newActionHref = (from: { supplier?: string; problem: string; type: "inspection" | "receipt" | "roll"; source: string }) =>
  `/making/actions/new?${new URLSearchParams(Object.entries(from).filter((e): e is [string, string] => !!e[1])).toString()}`;
/** An incoming shipment of a supplier; "shipments" above are customer parcels. */
export const incomingShipmentHref = (id: string) => withId("/buying/shipments/view", id);
export const openingHref = (id: string) => withId("/stock/locations/opening", id);
export const compareHref = (id: string) => withId("/buying/quotes/compare", id);
export const taxInvoicePrintHref = (id: string) => withId("/selling/tax-invoices/print", id);
export const packingSlipHref = (id: string) => withId("/selling/shipments/packing-slip", id);
export const rfqPrintHref = (id: string) => withId("/buying/quotes/print", id);
export const printHref = (id: string) => withId("/buying/purchase-orders/print", id);

/** A SKU page; the optional place and state narrow its movement history. */
export const skuHref = (id: string, filter: { place?: string; state?: string } = {}) => {
  const q = new URLSearchParams({ id });
  if (filter.place) q.set("place", filter.place);
  if (filter.state) q.set("state", filter.state);
  return `/stock/sku/view?${q.toString()}`;
};

/** A page's full address for a message: this site's origin, the configured base path and the in-app path, with the trailing slash the exported site uses. Relative on the server and in tests without a window. */
export function absoluteLink(path: string): string {
  const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
  if (typeof window === "undefined") return `${basePath}${path}`;
  const cut = path.search(/[?#]/);
  const head = cut < 0 ? path : path.slice(0, cut);
  const tail = cut < 0 ? "" : path.slice(cut);
  return `${window.location.origin}${basePath}${head.endsWith("/") ? head : `${head}/`}${tail}`;
}
