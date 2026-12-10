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
export const LocationSchema = z.object({
  ...record,
  name: z.string().min(1),
  kind: z.enum(LOCATION_KINDS),
  country: z.string().min(1),
});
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

export const USER_ROLES = ["founder", "sourcing", "designer", "qc", "finance", "warehouse", "auditor"] as const;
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
