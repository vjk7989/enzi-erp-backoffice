import { z } from "zod";

const record = {
  id: z.string().min(1),
  createdAt: z.string(),
  updatedAt: z.string(),
};

const currencyCode = z.string().regex(/^[A-Z]{3}$/, "Use a 3-letter currency code");

export const CurrencySchema = z.object({
  code: currencyCode,
  name: z.string().min(1),
  symbol: z.string().min(1),
});
export type Currency = z.infer<typeof CurrencySchema>;

export const CompanySchema = z.object({
  ...record,
  name: z.string().min(1),
  country: z.string().min(1),
  currency: currencyCode,
});
export type Company = z.infer<typeof CompanySchema>;

export const LOCATION_KINDS = ["mill", "factory", "warehouse", "store", "office"] as const;
export const ZONE_KINDS = ["floor", "backroom", "returns", "take-back", "storage"] as const;
export const LOCATION_STATUSES = ["active", "inactive"] as const;
export const ZoneSchema = z.object({
  code: z.string().trim().min(1, "Enter a zone code"),
  name: z.string().trim().min(1, "Enter a zone name"),
  kind: z.enum(ZONE_KINDS),
});
export const BinSchema = z.object({
  /** Rack-aisle-shelf, for example "A-01-03". */
  code: z.string().trim().min(1, "Enter a bin code"),
  zone: z.string().trim().min(1),
  /** Most pieces the bin may hold. */
  maxPieces: z.number().int().positive().optional(),
  /** The bin holds one style and colour only. */
  oneStyleColour: z.boolean().optional(),
});
export type Zone = z.infer<typeof ZoneSchema>;
export type Bin = z.infer<typeof BinSchema>;
export const LocationBaseSchema = z.object({
  ...record,
  name: z.string().min(1),
  kind: z.enum(LOCATION_KINDS),
  country: z.string().min(1),
  city: z.string().optional(),
  status: z.enum(LOCATION_STATUSES).optional(),
  zones: z.array(ZoneSchema).optional(),
  bins: z.array(BinSchema).optional(),
});

/** Zone codes and bin codes are unique within a location, and every bin sits in a zone that exists. */
export function checkLocationLayout(loc: { zones?: { code: string }[]; bins?: { code: string; zone: string }[] }, ctx: z.RefinementCtx): void {
  const zones = new Set<string>();
  const exact = new Set((loc.zones ?? []).map((z0) => z0.code.trim()));
  const zoneKey = (c: string) => c.trim().toLowerCase();
  (loc.zones ?? []).forEach((z0, i) => {
    if (zones.has(zoneKey(z0.code))) ctx.addIssue({ code: "custom", path: ["zones", i, "code"], message: `Zone ${z0.code} is used twice` });
    zones.add(zoneKey(z0.code));
  });
  const bins = new Set<string>();
  (loc.bins ?? []).forEach((b, i) => {
    if (bins.has(zoneKey(b.code))) ctx.addIssue({ code: "custom", path: ["bins", i, "code"], message: `Bin ${b.code} is used twice` });
    bins.add(zoneKey(b.code));
    if (!exact.has(b.zone.trim())) ctx.addIssue({ code: "custom", path: ["bins", i, "zone"], message: `Bin ${b.code} is in a zone that does not exist` });
  });
}
export const LocationSchema = LocationBaseSchema.superRefine(checkLocationLayout);
export type Location = z.infer<typeof LocationSchema>;

export const SUPPLIER_KINDS = ["mill", "factory", "trims", "forwarder", "packaging"] as const;
export const ContactSchema = z.object({
  name: z.string().min(1),
  email: z.string().optional(),
  phone: z.string().optional(),
});
export const SupplierSchema = z.object({
  ...record,
  name: z.string().min(1),
  kind: z.enum(SUPPLIER_KINDS),
  country: z.string().min(1),
  currency: currencyCode,
  paymentTerms: z.string().min(1),
  contacts: z.array(ContactSchema),
  status: z.enum(["active", "on-hold"]),
  /** Why the supplier is on hold; shown beside the amber pill. */
  holdReason: z.string().optional(),
  rating: z.number().min(1).max(5),
});
export type Supplier = z.infer<typeof SupplierSchema>;

export const MATERIAL_KINDS = ["fabric", "trim", "packaging", "garment"] as const;
export const UOMS = ["m", "kg", "roll", "pcs"] as const;
export const MaterialSchema = z.object({
  ...record,
  kind: z.enum(MATERIAL_KINDS),
  code: z.string().min(1),
  name: z.string().min(1),
  colour: z.string().optional(),
  /** Garments only: the style and colour (codes from the style master) their pieces become in stock. */
  styleCode: z.string().min(1).optional(),
  colourCode: z.string().min(1).optional(),
  uom: z.enum(UOMS),
  mPerKg: z.number().positive().optional(),
  mPerRoll: z.number().positive().optional(),
  gsm: z.number().positive().optional(),
  composition: z.string().optional(),
  hsn: z.string().optional(),
  /** A PO line for this material cannot be confirmed without an approved sample. */
  needsSample: z.boolean().optional(),
  preferredSupplierId: z.string().optional(),
});
export type Material = z.infer<typeof MaterialSchema>;

export const FxRateSchema = z.object({
  ...record,
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD"),
  from: currencyCode,
  to: currencyCode,
  rate: z.number().positive(),
});
export type FxRate = z.infer<typeof FxRateSchema>;

export const USER_ROLES = ["founder", "sourcing", "designer", "qc", "finance", "warehouse", "store", "support", "auditor"] as const;
export type UserRole = (typeof USER_ROLES)[number];
export const UserSchema = z.object({
  ...record,
  name: z.string().min(1),
  role: z.enum(USER_ROLES),
});
export type User = z.infer<typeof UserSchema>;

/** Next document number: nextNumber("PO-IN", ["PO-IN-000212"]) → "PO-IN-000213". */
export function nextNumber(prefix: string, existing: readonly string[]): string {
  const head = `${prefix}-`;
  let max = 0;
  for (const n of existing) {
    if (!n.startsWith(head)) continue;
    const tail = n.slice(head.length);
    if (/^\d+$/.test(tail)) max = Math.max(max, Number(tail));
  }
  return `${head}${String(max + 1).padStart(6, "0")}`;
}
