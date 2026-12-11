import { z } from "zod";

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
};

/** Every colour × size of a style, sizes in the order XS to XXL. */
export function skusOf(style: Style): Sku[] {
  const sizes = STYLE_SIZES.filter((s) => style.sizes.includes(s));
  return style.colours.flatMap((colour) =>
    sizes.map((size) => ({
      id: `sku-${style.code}-${colour.code}-${size}`.toLowerCase(),
      code: `ENZ-${style.season}-${style.code}-${colour.code}-${size}`.toUpperCase(),
      styleId: style.id,
      colour,
      size,
    })),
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
