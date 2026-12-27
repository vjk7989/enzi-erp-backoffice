/** Integer minor-unit money and FX helpers for the ledger (ported from the V1 finance package, as plain numbers). */

const MINOR_DIGITS: Readonly<Record<string, number>> = { INR: 2, SGD: 2, USD: 2, EUR: 2, CNY: 2 };

function digits(ccy: string): number {
  const d = MINOR_DIGITS[ccy];
  if (d === undefined) throw new Error(`Unknown currency: ${ccy}`);
  return d;
}

function safe(n: number, what: string): number {
  if (!Number.isSafeInteger(n)) throw new Error(`${what} is not a safe whole number: ${n}`);
  return n;
}

const pow10 = (n: number): bigint => 10n ** BigInt(n);

/** |a| / d rounded half up (d > 0), i.e. half away from zero for the magnitude. */
const divHalfUp = (a: bigint, d: bigint): bigint => (a + d / 2n) / d;

/** The exact decimal of the shortest text of |n|: digits / 10^scale (handles exponent form). */
function decimal(n: number): { digits: bigint; scale: number } {
  const m = /^(\d+)(?:\.(\d+))?(?:e([+-]\d+))?$/.exec(String(Math.abs(n)));
  if (!m) throw new Error(`Not a plain number: ${n}`);
  const frac = m[2] ?? "";
  let digits = BigInt(m[1]! + frac);
  const scale = frac.length - Number(m[3] ?? 0);
  if (scale < 0) {
    digits *= pow10(-scale);
    return { digits, scale: 0 };
  }
  return { digits, scale };
}

const toSafe = (v: bigint, neg: boolean, what: string): number => {
  const n = Number(neg ? -v : v);
  safe(n, what);
  return n === 0 ? 0 : n;
};

/** An amount in major units as whole minor units (rounded half away from zero). */
export function toMinor(amount: number, ccy: string): number {
  const d = digits(ccy);
  if (!Number.isFinite(amount)) throw new Error(`Amount is not a finite number: ${amount}`);
  const { digits: g, scale } = decimal(amount);
  return toSafe(divHalfUp(g * pow10(d), pow10(scale)), amount < 0, "Amount");
}

/** Whole minor units as an amount in major units. */
export function fromMinor(units: number, ccy: string): number {
  const d = digits(ccy);
  safe(units, "Units");
  return Number(`${units}e-${d}`);
}

/** Minor units as text with the currency's decimals, e.g. "-1234.50". */
export function formatMinor(units: number, ccy: string): string {
  const d = digits(ccy);
  safe(units, "Units");
  const neg = units < 0;
  const s = String(Math.abs(units)).padStart(d + 1, "0");
  return `${neg ? "-" : ""}${s.slice(0, s.length - d)}.${s.slice(s.length - d)}`;
}

/** Units at a rate, rounded half away from zero; the product is exact (rate kept to 12 decimals). */
export function convertUnits(units: number, rate: number): number {
  safe(units, "Units");
  if (!Number.isFinite(rate) || rate <= 0) throw new Error(`Rate must be above zero: ${rate}`);
  let { digits: r, scale } = decimal(rate);
  if (scale > 12) {
    r = divHalfUp(r, pow10(scale - 12));
    scale = 12;
  }
  const abs = BigInt(Math.abs(units)) * r;
  return toSafe(divHalfUp(abs, pow10(scale)), units < 0, "Converted value");
}

/** Split `total` over `parts` by weight, largest remainder (ties to the earlier part); the sum is exactly `total`. */
export function allocateUnits(parts: readonly number[], total: number): number[] {
  safe(total, "Total");
  parts.forEach((p) => {
    if (!Number.isSafeInteger(p) || p < 0) throw new Error(`Weight must be a whole number, zero or more: ${p}`);
  });
  const w = parts.map((p) => BigInt(p));
  const sum = w.reduce((x, y) => x + y, 0n);
  if (sum === 0n) throw new Error("Weights are all zero; nothing to split by");
  const abs = BigInt(Math.abs(total));
  const base = w.map((p) => (abs * p) / sum);
  const rem = w.map((p, i) => abs * p - base[i]! * sum);
  let left = abs - base.reduce((x, y) => x + y, 0n);
  const order = rem.map((r, i) => ({ r, i })).sort((x, y) => (x.r === y.r ? x.i - y.i : x.r > y.r ? -1 : 1));
  for (const { i } of order) {
    if (left <= 0n) break;
    base[i] = base[i]! + 1n;
    left -= 1n;
  }
  return base.map((b) => toSafe(b, total < 0, "Share"));
}

/** Foreign units paid at `payRate` less the same booked at `bookedRate`, in book-currency minor units (signed). */
export function fxDifference(foreignUnits: number, bookedRate: number, payRate: number): number {
  return convertUnits(foreignUnits, payRate) - convertUnits(foreignUnits, bookedRate);
}

export interface RateRow {
  readonly from: string;
  readonly to: string;
  readonly date: string;
  readonly rate: number;
}

/** Rate from `from` to `to` on `date`: same currency 1; latest direct rate on or before; else inverse of latest reverse; else undefined. */
export function rateOn(rates: readonly RateRow[], from: string, to: string, date: string): number | undefined {
  if (from === to) return 1;
  const latest = (a: string, b: string) =>
    rates.filter((r) => r.from === a && r.to === b && r.date <= date).sort((x, y) => y.date.localeCompare(x.date))[0];
  const direct = latest(from, to);
  if (direct) return direct.rate;
  const inverse = latest(to, from);
  return inverse ? 1 / inverse.rate : undefined;
}

/** True for an amount of at least 0.01 with at most 2 decimals, however large. Float noise (0.1 + 0.2) passes: the slack grows with the amount. */
export const isMoney = (n: number): boolean => {
  const cents = n * 100;
  const whole = Math.round(cents);
  return Number.isFinite(n) && whole >= 1 && Math.abs(cents - whole) <= Math.max(1e-7, cents * Number.EPSILON * 4);
};
