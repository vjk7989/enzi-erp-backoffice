import { z } from "zod";
import { TDS_SECTION_CODES } from "./finance/tds";
import { ITC_ELIGIBILITY } from "./product/hsn";
import { BomLineSchema } from "./production/bom";
import { GSTIN_FORMAT, STATE_ABBRS, type StateAbbr } from "./sales/gst";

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
  legalName: z.string().trim().optional(),
  address: z.string().trim().optional(),
  taxId: z.string().trim().optional(),
  gs1Prefix: z.string().regex(/^\d{7,10}$/).optional(),
});
export type Company = z.infer<typeof CompanySchema>;

const PAN = /^[A-Z]{5}\d{4}[A-Z]$/;
const UEN = /^(\d{8}[A-Z]|\d{9}[A-Z]|[TSR]\d{2}[A-Z]{2}\d{4}[A-Z])$/;
/** The first sentence a company edit fails on, or null. The tax ID is a PAN in India and a UEN in Singapore. */
export function companyProblem(input: { name?: string; taxId?: string }, country: string): string | null {
  if (!input.name?.trim()) return "Enter the company name.";
  const taxId = input.taxId?.trim();
  if (!taxId) return null;
  if (country === "India" && !PAN.test(taxId)) return "Enter a 10-character PAN, like AAEZD1234A.";
  if (country === "Singapore" && !UEN.test(taxId)) return "Enter a UEN, like 201912345K.";
  return null;
}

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
  state: z.enum(STATE_ABBRS as [StateAbbr, ...StateAbbr[]]).optional(),
  pin: z.string().regex(/^[1-9]\d{5}$/, "Enter the 6-digit PIN code, like 400050.").optional(),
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
/** What is stored: lenient, so suppliers saved before the email-or-phone rule still load. */
export const ContactSchema = z.object({
  name: z.string().min(1, "Enter the contact's name"),
  role: z.string().optional(),
  email: z.string().optional(),
  phone: z.string().optional(),
});
/** What a form submits: a contact needs an email or a phone. */
export const ContactInputSchema = ContactSchema.refine((c) => !!c.email?.trim() || !!c.phone?.trim(), { message: "Enter an email or a phone number", path: ["email"] });
export const SupplierAddressSchema = z.object({
  line1: z.string().min(1, "Enter the first address line"),
  line2: z.string().optional(),
  city: z.string().min(1, "Enter the city"),
  state: z.string().optional(),
  pin: z.string().optional(),
  country: z.string().min(1, "Enter the country"),
});
export const SupplierBankSchema = z
  .object({
    accountName: z.string().min(1, "Enter the account name"),
    accountNo: z.string().min(1, "Enter the account number"),
    /** Indian suppliers. */
    ifsc: z.string().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, "Enter a valid IFSC, like HDFC0001234").optional(),
    /** Foreign suppliers: 8 or 11 characters. */
    swift: z.string().regex(/^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/, "Enter a valid SWIFT code, like HABBPKKA or HABBPKKAXXX").optional(),
    /** Who last changed these details and when (user id, YYYY-MM-DD). */
    changedBy: z.string().min(1).optional(),
    changedAt: z.string().optional(),
    /** A different person confirms a change before the supplier is paid (BR-E1-06). */
    verifiedBy: z.string().min(1).optional(),
    verifiedAt: z.string().optional(),
  })
  .refine((b) => !!b.ifsc || !!b.swift, { message: "Enter an IFSC or a SWIFT code", path: ["ifsc"] });
/** UDYAM-<state>-<district>-<7 digits>. Input is trimmed and upper-cased before it is checked. */
export const UDYAM_FORMAT = /^UDYAM-[A-Z]{2}-\d{2}-\d{7}$/;
const UDYAM_BLANK = "Enter the Udyam registration number.";
const UDYAM_BAD = "Enter a Udyam number like UDYAM-MH-19-0012345.";
export const SupplierSchema = z.object({
  ...record,
  name: z.string().min(1),
  kind: z.enum(SUPPLIER_KINDS),
  country: z.string().min(1),
  currency: currencyCode,
  paymentTerms: z.string().min(1),
  /** The first contact is the main one. */
  contacts: z.array(ContactSchema),
  address: SupplierAddressSchema.optional(),
  gstin: z.string().regex(GSTIN_FORMAT, "Enter a valid 15-character GSTIN").optional(),
  pan: z.string().regex(/^[A-Z]{5}\d{4}[A-Z]$/, "Enter a valid PAN, like ABCDE1234F").optional(),
  bank: SupplierBankSchema.optional(),
  status: z.enum(["active", "on-hold"]),
  /** Why the supplier is on hold; shown beside the amber pill. */
  holdReason: z.string().optional(),
  rating: z.number().min(1).max(5),
  /** A job worker's place in the ledger: where issued materials go. */
  locationId: z.string().min(1).optional(),
  /** Indian suppliers: micro, small or medium need a Udyam number (E10, ADR-161). */
  msme: z.enum(["micro", "small", "medium", "no"]).optional(),
  udyam: z
    .string()
    .trim()
    .toUpperCase()
    .regex(UDYAM_FORMAT, { error: (i) => (i.input === "" ? UDYAM_BLANK : UDYAM_BAD) })
    .optional(),
  /** Indian suppliers: the income-tax section TDS is deducted under (E20). */
  tdsSection: z.enum(TDS_SECTION_CODES).optional(),
  /** A supplier added after E10 waits for the founder's approval; none means approved (ADR-160). */
  onboarding: z.literal("pending").optional(),
});
export type Supplier = z.infer<typeof SupplierSchema>;
/** What the supplier form submits. */
export const SupplierInputBaseSchema = SupplierSchema.extend({ contacts: z.array(ContactInputSchema) });
export const SupplierInputSchema = SupplierInputBaseSchema.superRefine((s, ctx) => {
  if (s.msme !== "micro" && s.msme !== "small" && s.msme !== "medium") return;
  if (s.udyam === undefined) ctx.addIssue({ code: "custom", path: ["udyam"], message: UDYAM_BLANK });
});

export const MATERIAL_KINDS = ["fabric", "trim", "packaging", "garment", "semi-finished", "service"] as const;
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
  itc: z.enum(ITC_ELIGIBILITY).optional(),
  /** A PO line for this material cannot be confirmed without an approved sample. */
  needsSample: z.boolean().optional(),
  preferredSupplierId: z.string().optional(),
  /** Semi-finished only: what one piece is made from. */
  bom: z.array(BomLineSchema).optional(),
  /** Services only: the expense account a bill for this service is charged to. */
  expenseAccount: z.string().regex(/^\d{4}$/).optional(),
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

export const USER_ROLES = ["founder", "sourcing", "designer", "qc", "finance", "warehouse", "store", "support", "hr", "auditor"] as const;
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
