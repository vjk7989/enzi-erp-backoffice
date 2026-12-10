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
  | "requisitions"
  | "quotes"
  | "samples";

const withId = (path: string, id: string) => `${path}?id=${encodeURIComponent(id)}`;

export const recordHref = (kind: RecordKind, id: string) => withId(`/buying/${kind}/view`, id);
export const editHref = (kind: RecordKind, id: string) => withId(`/buying/${kind}/edit`, id);
export const compareHref = (id: string) => withId("/buying/quotes/compare", id);
