const MINUS = "−";
const INVALID = "—";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const inr = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});
const western = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const westernMoney = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** Rounds first, then signs: a value that rounds to 0 (incl. -0) has no sign. NaN/Infinity give an em dash. */
function signed(n: number, digits: number, fmt: (abs: number) => string): string {
  if (!Number.isFinite(n)) return INVALID;
  const f = 10 ** digits;
  const abs = Math.round(Math.abs(n) * f) / f;
  return n < 0 && abs !== 0 ? `${MINUS}${fmt(abs)}` : fmt(abs);
}

/** Full rupee figure, Indian grouping, no decimals: `₹11,12,460`. */
export function formatINR(amount: number): string {
  return signed(amount, 0, (n) => inr.format(n));
}

/** KPI figure: from 1 lakh `₹38.6 L` (max one decimal), from 1 crore `₹1.84 Cr` (two decimals). The unit is chosen after rounding. */
export function formatINRCompact(amount: number): string {
  if (!Number.isFinite(amount)) return INVALID;
  const n = Math.abs(amount);
  const lakh = Math.round((n / 1e5) * 10) / 10;
  let out: string;
  if (n >= 1e7 || lakh >= 100) out = `₹${(n / 1e7).toFixed(2)} Cr`;
  else if (Math.round(n) >= 1e5) out = `₹${lakh} L`;
  else out = inr.format(Math.round(n));
  return amount < 0 && out !== "₹0" ? `${MINUS}${out}` : out;
}

/** Foreign currency: ISO code, Western grouping: `SGD 186,400`. INR uses `formatINR`. */
export function formatMoney(amount: number, currency: string): string {
  if (currency === "INR") return formatINR(amount);
  return signed(amount, 0, (n) => `${currency} ${westernMoney.format(n)}`);
}

/** Quantity with its unit after one space: `1,080 m`. */
export function formatQty(qty: number, unit: string): string {
  return signed(qty, 2, (n) => `${western.format(n)} ${unit}`);
}

/** A date-only "YYYY-MM-DD" is a calendar date, parsed as local so it never shifts. */
function toDate(value: Date | string | number): Date {
  if (typeof value === "string") {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }
  return new Date(value);
}

/** `13 Apr` */
export function formatDate(value: Date | string | number): string {
  const d = toDate(value);
  if (Number.isNaN(d.getTime())) return INVALID;
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

/** `13 Apr 09:30` (24-hour) */
export function formatDateTime(value: Date | string | number): string {
  const d = toDate(value);
  if (Number.isNaN(d.getTime())) return INVALID;
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${formatDate(d)} ${hh}:${mm}`;
}
