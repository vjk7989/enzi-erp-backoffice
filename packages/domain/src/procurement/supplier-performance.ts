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

/** Share of inspected quantity that passed; awaiting inspection is left out. Null when nothing was inspected. */
export function qcPassPct(lines: readonly { qc: string; qty: number }[]): number | null {
  const inspected = lines.filter((l) => l.qc === "passed" || l.qc === "held" || l.qc === "rejected");
  return pct(
    inspected.filter((l) => l.qc === "passed").reduce((s, l) => s + l.qty, 0),
    inspected.reduce((s, l) => s + l.qty, 0),
  );
}

/** Return-note value as a share of order value; null when the order value is 0. */
export function claimPct(claimsInr: number, orderValueInr: number): number | null {
  return pct(claimsInr, orderValueInr);
}

const DAY = 86_400_000;
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);

/** Average of (last receipt - due date) in days over fully received lines; positive is late. Null when none. */
export function leadTimeVarianceDays(lines: readonly SupplierOrderLine[]): number | null {
  const done = lines.filter((l) => l.receivedAt !== null && l.receivedQty >= l.orderedQty);
  if (done.length === 0) return null;
  const total = done.reduce((s, l) => s + daysBetween(l.dueDate, l.receivedAt as string), 0);
  return Math.round((total / done.length) * 10) / 10;
}

/** "2.5 days late", "0.7 days early" or "On the day". */
export function leadTimeLabel(days: number | null): string {
  if (days === null) return "–";
  if (days === 0) return "On the day";
  const n = Math.abs(days);
  return `${n} ${n === 1 ? "day" : "days"} ${days > 0 ? "late" : "early"}`;
}

export type SupplierStanding = "Good" | "Watch" | "New";

/** Information only: it never blocks or warns on an order. Null measures never cause Watch. */
export function standing(m: {
  orders: number;
  onTimePct: number | null;
  qcPassPct: number | null;
  claimPct: number | null;
}): { standing: SupplierStanding; reason: string } {
  if (m.orders < 3) return { standing: "New", reason: "Fewer than 3 orders so far." };
  if (m.onTimePct !== null && m.onTimePct < 80) return { standing: "Watch", reason: `On time in full is ${m.onTimePct} %, below 80 %.` };
  if (m.qcPassPct !== null && m.qcPassPct < 90) return { standing: "Watch", reason: `QC pass rate is ${m.qcPassPct} %, below 90 %.` };
  if (m.claimPct !== null && m.claimPct > 5) return { standing: "Watch", reason: `Claims are ${m.claimPct} % of order value, above 5 %.` };
  return { standing: "Good", reason: "Meets every target." };
}
