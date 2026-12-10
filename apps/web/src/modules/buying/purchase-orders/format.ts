import { formatINR, formatMoney } from "@enzi/ui";
import type { Material, Supplier } from "@enzi/domain";
import type { PurchaseOrder } from "@enzi/domain/procurement/purchase-order";

export const UNIT_WORD = { m: "metre", kg: "kilo", roll: "roll", pcs: "piece" } as const;

/** "Single jersey 180 gsm in Ember" for a material. */
export const materialLabel = (m: Pick<Material, "name" | "colour"> | undefined) =>
  m ? (m.colour ? `${m.name} in ${m.colour}` : m.name) : "Unknown material";

/** One sentence naming the order: "Single jersey 180 gsm in Ember from Shree Textiles Surat". */
export function poTitle(
  po: Pick<PurchaseOrder, "lines">,
  material: (id: string) => Material | undefined,
  supplier: Supplier | undefined,
): string {
  const first = materialLabel(material(po.lines[0].materialId));
  const more = po.lines.length > 1 ? ` and ${po.lines.length - 1} more` : "";
  return `${first}${more}${supplier ? ` from ${supplier.name}` : ""}`;
}

/** "SGD 1,200 (₹1,00,320)" in the order's currency, with rupees alongside when it is not rupees. */
export function moneyText(amount: number, po: Pick<PurchaseOrder, "currency" | "fxRate">): string {
  const base = formatMoney(amount, po.currency);
  return po.currency === "INR" ? base : `${base} (${formatINR(amount * po.fxRate)})`;
}

/** A unit rate keeps its paise (₹1.10, USD 3.90); whole rates stay whole (₹312). */
export function formatRate(rate: number, currency: string): string {
  const text = Number.isInteger(rate) ? formatMoney(rate, currency) : `${currency === "INR" ? "₹" : `${currency} `}${rate.toLocaleString(currency === "INR" ? "en-IN" : "en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return text;
}

/** Why a supplier cannot get a new order, as one sentence; a reason that already ends in punctuation is not given a second full stop. */
export function holdSentence(name: string, reason?: string): string {
  const why = reason?.trim().replace(/[.!?\s]+$/, "");
  return `${name} is on hold${why ? `: ${why}` : ""}. Release the hold before raising a new order.`;
}
