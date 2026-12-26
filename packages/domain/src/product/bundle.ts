import { z } from "zod";
import { allocateUnits, fromMinor, toMinor } from "../finance/money";
import { sellable } from "../stock/ledger";
import { skusOf, type Style } from "./style";

/** A virtual kit: 2 to 10 different SKUs, one piece each, sold at one price. It holds no stock of its own. */
export const BundleSchema = z.object({
  id: z.string().min(1),
  createdAt: z.string(),
  updatedAt: z.string(),
  code: z.string().min(1),
  name: z.string().min(1),
  /** Rupees. */
  price: z.number().positive(),
  skuIds: z.array(z.string().min(1)),
  status: z.enum(["active", "discontinued"]),
});
export type Bundle = z.infer<typeof BundleSchema>;
export type BundleDraft = Pick<Bundle, "code" | "name" | "price" | "skuIds" | "status"> & { id?: string };

/** "₹5,798.00". */
export const bundleMoney = (rupees: number) =>
  `₹${rupees.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const childrenById = (styles: readonly Style[]) =>
  new Map(styles.flatMap((style) => skusOf(style).map((sku) => [sku.id, { sku, style }] as const)));

/** The MRP of the items in rupees, summed in paise; unknown ids count nothing. */
export function bundleMrp(skuIds: readonly string[], styles: readonly Style[]): number {
  const all = childrenById(styles);
  const paise = skuIds.reduce((sum, id) => {
    const c = all.get(id);
    return c ? sum + toMinor(c.style.mrp, "INR") : sum;
  }, 0);
  return fromMinor(paise, "INR");
}

/**
 * The active bundles these MRP cuts leave priced above the MRP of their items, each with its sentence (the import's text, moved here).
 * Only bundles that hold an item of a cut style count, so an old problem elsewhere never blocks this save.
 */
export function bundlesAboveMrp(
  cuts: ReadonlyMap<string /* style id */, number /* new MRP */>,
  styles: readonly Style[],
  bundles: readonly Bundle[],
): { bundle: Bundle; styleIds: string[]; text: string }[] {
  const after = styles.map((s) => ({ ...s, mrp: cuts.get(s.id) ?? s.mrp }));
  const cut = styles.filter((s) => cuts.has(s.id));
  return bundles.flatMap((bundle) => {
    if (bundle.status !== "active") return [];
    const styleIds = cut.filter((s) => skusOf(s).some((sku) => bundle.skuIds.includes(sku.id))).map((s) => s.id);
    const mrp = bundleMrp(bundle.skuIds, after);
    if (styleIds.length === 0 || bundle.price <= mrp) return [];
    const text = `This MRP leaves bundle ${bundle.code} (${bundle.name}) priced at ${bundleMoney(bundle.price)}, above the ${bundleMoney(mrp)} MRP of its items.`;
    return [{ bundle, styleIds, text }];
  });
}

/** Every reason the bundle cannot be saved, in order; empty when it can. */
export function bundleProblems(draft: BundleDraft, { styles, bundles }: { styles: readonly Style[]; bundles: readonly Bundle[] }): string[] {
  const all = childrenById(styles);
  const problems: string[] = [];
  const code = draft.code.trim().toUpperCase();
  const skuIds = draft.skuIds.map((id) => id.trim());

  if (!draft.name.trim()) problems.push("Enter a name for the bundle.");
  if (!/^BND-[A-Z0-9]+(-[A-Z0-9]+)*$/.test(code)) problems.push("Use BND- followed by capital letters, digits and single hyphens.");
  if (bundles.some((b) => b.id !== draft.id && b.code.toUpperCase() === code)) problems.push(`Another bundle already uses ${code}.`);
  if (skuIds.length < 2) problems.push("A bundle needs at least 2 items.");
  if (skuIds.length > 10) problems.push("A bundle holds at most 10 items.");

  for (const id of new Set(skuIds.filter((x, i) => skuIds.indexOf(x) !== i))) {
    const c = all.get(id);
    const label = c ? `${c.style.name} · ${c.sku.colour.name} · ${c.sku.size}` : id;
    problems.push(`${label} is listed twice. A bundle holds one of each item.`);
  }
  for (const id of new Set(skuIds)) {
    const c = all.get(id);
    if (c?.style.status !== "active") problems.push(`${c?.sku.code ?? id} is not a SKU of an active style.`);
  }

  const { price } = draft;
  // The round trip through paise refuses a third decimal; the upper bound keeps toMinor inside safe integers.
  if (!(price > 0 && price < 1e12 && fromMinor(toMinor(price, "INR"), "INR") === price)) {
    problems.push("Enter a bundle price above ₹0 in rupees and paise.");
  } else if (skuIds.length > 0 && skuIds.every((id) => all.has(id))) {
    const mrp = bundleMrp(skuIds, styles);
    if (price > mrp) {
      problems.push(`The bundle price ${bundleMoney(price)} is above the ${bundleMoney(mrp)} MRP of its items. Sell at or below MRP.`);
    }
  }
  return problems;
}

/** The bundle price shared over the items by MRP, exact to the paisa (ties to the earlier item). Rupees. */
export function bundleSplit(
  bundle: Pick<Bundle, "price" | "skuIds">,
  styles: readonly Style[],
): { skuId: string; unitPrice: number; listPrice: number }[] {
  const all = childrenById(styles);
  const mrps = bundle.skuIds.map((id) => {
    const c = all.get(id);
    if (!c) throw new Error(`Unknown item ${id}`);
    return c.style.mrp;
  });
  const shares = allocateUnits(mrps.map((m) => toMinor(m, "INR")), toMinor(bundle.price, "INR"));
  return bundle.skuIds.map((skuId, i) => ({ skuId, unitPrice: fromMinor(shares[i]!, "INR"), listPrice: mrps[i]! }));
}

/** Whole bundles that can be sold at a store now: the fewest ready company pieces of any item. */
export function bundleAvailable(bundle: Pick<Bundle, "skuIds">, ledger: Parameters<typeof sellable>[0], locationId: string): number {
  if (bundle.skuIds.length === 0) return 0;
  return Math.min(...bundle.skuIds.map((id) => sellable(ledger, id, locationId, { channel: "store", ownerId: "co-in" })));
}
