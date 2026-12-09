/** The slice of a purchase order line plus its receipts that performance needs. */
export interface SupplierOrderLine {
  /** YYYY-MM-DD */
  dueDate: string;
  /** YYYY-MM-DD of the last receipt, or null while nothing has arrived. */
  receivedAt: string | null;
  orderedQty: number;
  receivedQty: number;
  valueInr: number;
}

export interface SupplierPerformance {
  orders: number;
  /** Share of orders fully received on or before the due date; null with no orders. */
  onTimePct: number | null;
  /** Share of ordered quantity not received; null with no ordered quantity. */
  shortPct: number | null;
  spendInr: number;
}

const pct = (part: number, whole: number) => (whole === 0 ? null : Math.round((part / whole) * 1000) / 10);

/** A line is on time when it is fully received and the last receipt is not after the due date. */
export function supplierPerformance(lines: readonly SupplierOrderLine[]): SupplierPerformance {
  const onTime = lines.filter((l) => l.receivedAt !== null && l.receivedAt <= l.dueDate && l.receivedQty >= l.orderedQty).length;
  const ordered = lines.reduce((s, l) => s + l.orderedQty, 0);
  const short = lines.reduce((s, l) => s + Math.max(0, l.orderedQty - l.receivedQty), 0);
  return {
    orders: lines.length,
    onTimePct: pct(onTime, lines.length),
    shortPct: pct(short, ordered),
    spendInr: lines.reduce((s, l) => s + l.valueInr, 0),
  };
}
