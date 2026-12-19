import { skusOf, type Style } from "./style";

/** GS1 check digit of the first 12 digits: weights 3, 1, 3, 1… from the right. */
export function gtinCheckDigit(body12: string): number {
  let sum = 0;
  for (let i = 0; i < body12.length; i++) {
    const fromRight = body12.length - 1 - i;
    sum += Number(body12[i]) * (fromRight % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10;
}

/** True only for exactly 13 digits whose last digit is the check of the first 12. */
export function isGtin13(s: string): boolean {
  const t = s.trim();
  return /^\d{13}$/.test(t) && gtinCheckDigit(t.slice(0, 12)) === Number(t[12]);
}

/** The first sentence a GS1 prefix fails on, or null. Blank means no prefix. */
export function gs1PrefixProblem(prefix: string): string | null {
  const p = prefix.trim();
  if (!p) return null;
  if (!/^\d+$/.test(p)) return "Use digits only for the GS1 prefix.";
  if (p.length < 7 || p.length > 10) return "Use 7 to 10 digits for the GS1 prefix.";
  return null;
}

/** GS1 range 20-29: numbers that work only inside the company's own stores. */
export function isInStorePrefix(prefix: string): boolean {
  return prefix.trim().startsWith("2");
}

export type AssignGtinsResult = { ok: true; styles: Style[]; count: number } | { ok: false; error: string };

const n = (v: number) => v.toLocaleString("en-IN");

/** Gives a GTIN to every SKU of an active style that has none. Returns only the styles that changed. */
export function assignGtins(styles: readonly Style[], prefix: string | undefined): AssignGtinsResult {
  const p = (prefix ?? "").trim();
  if (!p || gs1PrefixProblem(p)) return { ok: false, error: "Set a GS1 prefix on the ENZI India company first." };
  const todo = [...styles]
    .filter((s) => s.status === "active")
    .sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0))
    .map((s) => ({ style: s, skus: skusOf(s).filter((k) => !s.gtins?.[k.id]) }))
    .filter((x) => x.skus.length > 0);
  const need = todo.reduce((sum, x) => sum + x.skus.length, 0);
  if (need === 0) return { ok: false, error: "Every SKU of an active style has a barcode." };

  const len = 12 - p.length;
  let used = 0;
  let highest = 0;
  for (const s of styles) {
    for (const g of Object.values(s.gtins ?? {})) {
      if (!g.startsWith(p)) continue;
      used++;
      highest = Math.max(highest, Number(g.slice(p.length, 12)));
    }
  }
  const cap = 10 ** len - 1;
  if (highest + need > cap) {
    return {
      ok: false,
      error: `The GS1 prefix ${p} has room for ${n(cap)} barcodes: ${n(used)} are used and ${n(need)} SKUs need one. Use a shorter prefix.`,
    };
  }

  let next = highest + 1;
  const out: Style[] = [];
  for (const { style, skus } of todo) {
    const gtins = { ...style.gtins };
    for (const k of skus) {
      const body = p + String(next++).padStart(len, "0");
      gtins[k.id] = body + gtinCheckDigit(body);
    }
    out.push({ ...style, gtins });
  }
  return { ok: true, styles: out, count: need };
}

const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
const flip = (s: string) => [...s].map((c) => (c === "1" ? "0" : "1")).join("");
const R = L.map(flip);
const G = R.map((s) => [...s].reverse().join(""));
const PARITY = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];

/** The 95 modules ("1" bar, "0" space) of an EAN-13, or null when the GTIN is not valid. */
export function ean13Modules(gtin: string): string | null {
  const t = gtin.trim();
  if (!isGtin13(t)) return null;
  const parity = PARITY[Number(t[0])]!;
  let out = "101";
  for (let i = 0; i < 6; i++) out += (parity[i] === "L" ? L : G)[Number(t[i + 1])]!;
  out += "01010";
  for (let i = 7; i < 13; i++) out += R[Number(t[i])]!;
  return out + "101";
}
