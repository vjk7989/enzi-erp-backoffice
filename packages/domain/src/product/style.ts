import { z } from "zod";
import { isRealDate } from "../dates";
import { StageDefSchema } from "../production/stages";
import { isGtin13 } from "./gtin";

export const STYLE_CATEGORIES = ["tops", "bottoms", "layers", "accessories"] as const;
export const STYLE_GENDERS = ["men", "women", "unisex"] as const;
export const STYLE_SIZES = ["XS", "S", "M", "L", "XL", "XXL"] as const;
export const STYLE_STATUSES = ["active", "discontinued"] as const;
export type StyleSize = (typeof STYLE_SIZES)[number];

const styleCode = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lower-case letters, digits and single hyphens");
const colourCode = z.string().regex(/^[a-z0-9]+$/, "Use lower-case letters and digits only");

export const StyleColourSchema = z.object({
  code: colourCode,
  name: z.string().min(1),
  /** A swatch name from the design system ("ember") or any CSS colour. */
  swatch: z.string().min(1),
});
export type StyleColour = z.infer<typeof StyleColourSchema>;

export const StyleFieldsSchema = z.object({
  id: z.string().min(1),
  createdAt: z.string(),
  updatedAt: z.string(),
  code: styleCode,
  name: z.string().min(1),
  category: z.enum(STYLE_CATEGORIES),
  gender: z.enum(STYLE_GENDERS),
  season: z.string().min(1),
  colours: z
    .array(StyleColourSchema)
    .min(1, "Add at least one colour")
    .refine((c) => new Set(c.map((x) => x.code)).size === c.length, "Colour codes must be different"),
  sizes: z.array(z.enum(STYLE_SIZES)).min(1, "Pick at least one size"),
  mrp: z.number().positive(),
  /** Optional price for members; must be below the MRP. */
  memberPrice: z.number().positive().optional(),
  cost: z.number().positive(),
  hsn: z.string().min(1),
  status: z.enum(STYLE_STATUSES),
  /** First day the style is on sale to everyone (YYYY-MM-DD); members get it earlier. */
  launchOn: z.string().refine(isRealDate, "Use a real date as YYYY-MM-DD").optional(),
  /** The department the style belongs to; division and section follow from it. */
  departmentId: z.string().min(1).optional(),
  /** Named attribute values by key. */
  attributes: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
  /** Per-SKU attribute values: sku id, then key. */
  skuAttributes: z.record(z.string(), z.record(z.string(), z.union([z.string(), z.number()]))).optional(),
  /** GTIN-13 by sku id; given by the system, never edited. */
  gtins: z.record(z.string(), z.string().refine((g) => isGtin13(g),"Use a 13-digit GTIN with the right check digit.")).optional(),
  /** Default stage list; absent means Standard. */
  stages: z.array(StageDefSchema).optional(),
  /** One named alternate stage list. */
  altStages: z.object({ name: z.string().min(1).max(40), stages: z.array(StageDefSchema).min(1) }).optional(),
});
export const StyleSchema = StyleFieldsSchema.refine((s) => s.memberPrice === undefined || s.memberPrice < s.mrp, {
  message: "Member price must be less than the MRP",
  path: ["memberPrice"],
});
export type Style = z.infer<typeof StyleSchema>;

export type Sku = {
  id: string;
  code: string;
  styleId: string;
  colour: StyleColour;
  size: StyleSize;
  gtin?: string;
};

/** Every colour × size of a style, sizes in the order XS to XXL. */
export function skusOf(style: Style): Sku[] {
  const sizes = STYLE_SIZES.filter((s) => style.sizes.includes(s));
  return style.colours.flatMap((colour) =>
    sizes.map((size) => {
      const id = `sku-${style.code}-${colour.code}-${size}`.toLowerCase();
      const gtin = style.gtins?.[id];
      return {
        id,
        code: `ENZ-${style.season}-${style.code}-${colour.code}-${size}`.toUpperCase(),
        styleId: style.id,
        colour,
        size,
        ...(gtin ? { gtin } : {}),
      };
    }),
  );
}

/** Splits "sku-pace-tee-ember-xl" from the right: size, colour, then the rest is the style code (codes as stored). */
export function parseSkuId(id: string): { styleCode: string; colourCode: string; size: StyleSize } | null {
  const m = /^sku-([a-z0-9]+(?:-[a-z0-9]+)*)-([a-z0-9]+)-([a-z]+)$/.exec(id);
  if (!m) return null;
  const size = m[3].toUpperCase();
  if (!(STYLE_SIZES as readonly string[]).includes(size)) return null;
  return { styleCode: m[1], colourCode: m[2], size: size as StyleSize };
}

/** Members may buy a new drop this many days before everyone else. */
export const EARLY_ACCESS_DAYS = 2;

/** The first day members can buy a style launching on `launchOn` (YYYY-MM-DD): two days earlier. */
export function earlyAccessFrom(launchOn: string): string {
  const [y, m, d] = launchOn.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d - EARLY_ACCESS_DAYS)).toISOString().slice(0, 10);
}

/** Whether the style can be bought on `today` (local YYYY-MM-DD): members from launchOn minus 2 days, others from launchOn. */
export function onSaleFor(style: Pick<Style, "launchOn">, who: { member: boolean }, today: string): boolean {
  if (!style.launchOn) return true;
  if (!who.member) return today >= style.launchOn;
  return today >= earlyAccessFrom(style.launchOn);
}
