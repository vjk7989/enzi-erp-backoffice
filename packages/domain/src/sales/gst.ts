import { z } from "zod";
import { rateFor, type RateRule } from "../product/hsn";

/** The 36 current GST state codes (25, 28, 97 and 99 are not in use). Telangana stays TG. */
export const STATE_CODES = { JK: "01", HP: "02", PB: "03", CH: "04", UK: "05", HR: "06", DL: "07", RJ: "08", UP: "09", BR: "10", SK: "11", AR: "12", NL: "13", MN: "14", MZ: "15", TR: "16", ML: "17", AS: "18", WB: "19", JH: "20", OD: "21", CG: "22", MP: "23", GJ: "24", DH: "26", MH: "27", KA: "29", GA: "30", LD: "31", KL: "32", TN: "33", PY: "34", AN: "35", TG: "36", AP: "37", LA: "38" } as const;
export type StateAbbr = keyof typeof STATE_CODES;
export const STATE_ABBRS = Object.keys(STATE_CODES) as StateAbbr[];
export const STATE_NAMES: Record<StateAbbr, string> = {
  JK: "Jammu and Kashmir",
  HP: "Himachal Pradesh",
  PB: "Punjab",
  CH: "Chandigarh",
  UK: "Uttarakhand",
  HR: "Haryana",
  DL: "Delhi",
  RJ: "Rajasthan",
  UP: "Uttar Pradesh",
  BR: "Bihar",
  SK: "Sikkim",
  AR: "Arunachal Pradesh",
  NL: "Nagaland",
  MN: "Manipur",
  MZ: "Mizoram",
  TR: "Tripura",
  ML: "Meghalaya",
  AS: "Assam",
  WB: "West Bengal",
  JH: "Jharkhand",
  OD: "Odisha",
  CG: "Chhattisgarh",
  MP: "Madhya Pradesh",
  GJ: "Gujarat",
  DH: "Dadra and Nagar Haveli and Daman and Diu",
  MH: "Maharashtra",
  KA: "Karnataka",
  GA: "Goa",
  LD: "Lakshadweep",
  KL: "Kerala",
  TN: "Tamil Nadu",
  PY: "Puducherry",
  AN: "Andaman and Nicobar Islands",
  TG: "Telangana",
  AP: "Andhra Pradesh",
  LA: "Ladakh",
};

export const GSTIN_FORMAT = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

const CHARSET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** The GSTN check character of the first 14 characters of a GSTIN. */
export function gstinCheckChar(first14: string): string {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const p = CHARSET.indexOf(first14[i]) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(p / 36) + (p % 36);
  }
  return CHARSET[(36 - (sum % 36)) % 36];
}

/** Right shape and the right check character. */
export function isValidGstin(s: string): boolean {
  return GSTIN_FORMAT.test(s) && gstinCheckChar(s.slice(0, 14)) === s[14];
}

const stateOfCode = (code: string): StateAbbr | undefined => STATE_ABBRS.find((a) => STATE_CODES[a] === code);

/** The GSTIN's own checks: the code is the state's and the prefix, and the check character holds unless it is a demo. */
function checkRegistration(r: { gstin: string; state: StateAbbr; stateCode: string; demo?: boolean }, ctx: z.RefinementCtx): void {
  if (r.stateCode !== STATE_CODES[r.state] || r.gstin.slice(0, 2) !== r.stateCode) {
    ctx.addIssue({ code: "custom", path: ["stateCode"], message: "The state code must match the state and the GSTIN prefix" });
  }
  if (!r.demo && !isValidGstin(r.gstin)) {
    ctx.addIssue({ code: "custom", path: ["gstin"], message: "The GSTIN's last character is wrong" });
  }
}

export const GstRegistrationBaseSchema = z.object({
  gstin: z.string().regex(GSTIN_FORMAT),
  state: z.enum(STATE_ABBRS),
  stateCode: z.string().length(2),
  legalName: z.string().min(1),
  address: z.string().min(1),
  locationIds: z.array(z.string().min(1)).min(1),
  /** Fictional demo GSTIN, exempt from the check character while its number is unchanged. */
  demo: z.boolean().optional(),
});
export const GstRegistrationSchema = GstRegistrationBaseSchema.superRefine(checkRegistration);
export type GstRegistration = z.infer<typeof GstRegistrationSchema>;

export const GstinRecordSchema = GstRegistrationBaseSchema.omit({ locationIds: true })
  .extend({ id: z.string().min(1), createdAt: z.string(), updatedAt: z.string() })
  .superRefine(checkRegistration);
export type GstinRecord = z.infer<typeof GstinRecordSchema>;

/** Demo registrations, one per state. The same list is the seed `data/seed/selling/gst-registrations.json`. */
export const GST_REGISTRATIONS: GstRegistration[] = [
  {
    gstin: "27AAEZD1234A1Z5",
    state: "MH",
    stateCode: "27",
    legalName: "ENZI Apparel Pvt Ltd (demo)",
    address: "Bhiwandi warehouse, Bhiwandi, Maharashtra",
    locationIds: ["loc-bhiwandi", "loc-store-bandra", "loc-hq"],
    demo: true,
  },
  {
    gstin: "07AAEZD1234A1Z6",
    state: "DL",
    stateCode: "07",
    legalName: "ENZI Apparel Pvt Ltd (demo)",
    address: "Khan Market, New Delhi, Delhi",
    locationIds: ["loc-store-khan"],
    demo: true,
  },
  {
    gstin: "29AAEZD1234A1Z3",
    state: "KA",
    stateCode: "29",
    legalName: "ENZI Apparel Pvt Ltd (demo)",
    address: "Indiranagar, Bengaluru, Karnataka",
    locationIds: ["loc-store-indira"],
    demo: true,
  },
  {
    gstin: "36AAEZD1234A1Z8",
    state: "TG",
    stateCode: "36",
    legalName: "ENZI Apparel Pvt Ltd (demo)",
    address: "Jubilee Hills, Hyderabad, Telangana",
    locationIds: ["loc-store-jubilee"],
    demo: true,
  },
];

export function registrationFor(locationId: string, registrations: readonly GstRegistration[] = GST_REGISTRATIONS): GstRegistration {
  const r = registrations.find((x) => x.locationIds.includes(locationId));
  if (!r) throw new Error(`No GST registration for location ${locationId}`);
  return r;
}

type Site = { id: string; kind: string; country: string; state?: string; pin?: string };
const GST_SITE_KINDS = ["store", "warehouse", "office"];
const needsGstin = (l: { kind: string; country: string }) => l.country === "India" && GST_SITE_KINDS.includes(l.kind);

/** Registrations from the stored GSTINs: each one's sites are the India stores, warehouses and offices in its state, in locations order. */
export function registrationsFrom(records: readonly Omit<GstinRecord, "id" | "createdAt" | "updatedAt">[], locations: readonly Site[]): GstRegistration[] {
  return records.map((r) => ({
    gstin: r.gstin,
    state: r.state,
    stateCode: r.stateCode,
    legalName: r.legalName,
    address: r.address,
    locationIds: locations.filter((l) => needsGstin(l) && l.state === r.state).map((l) => l.id),
    ...(r.demo === undefined ? {} : { demo: r.demo }),
  }));
}

/** The first problem with a GSTIN being added (no `before`) or edited, or null. `issued` is true when a tax document carries `before`'s number. */
export function gstinProblem(
  next: { gstin: string; legalName: string; address: string },
  ctx: { records: readonly { gstin: string; state: StateAbbr }[]; before?: { gstin: string; demo?: boolean }; issued: boolean; companyName: string },
): string | null {
  const gstin = next.gstin.trim().toUpperCase();
  if (!gstin) return "Enter the GSTIN.";
  const { before } = ctx;
  const changed = !!before && before.gstin !== gstin;
  if (changed && ctx.issued) return `Tax invoices already carry ${before.gstin}, so its number cannot change.`;
  if (!GSTIN_FORMAT.test(gstin)) return "Enter a 15-character GSTIN, like 27AAPFU0939F1ZV.";
  const code = gstin.slice(0, 2);
  const state = stateOfCode(code);
  if (!state) return `${code} is not a GST state code in use.`;
  if (before && before.gstin.slice(0, 2) !== code) return `A GSTIN cannot move to another state. Add a new GSTIN for ${STATE_NAMES[state]} instead.`;
  const exempt = !!before?.demo && !changed;
  if (!exempt && gstinCheckChar(gstin.slice(0, 14)) !== gstin[14]) return `This GSTIN's last character is wrong. It should be ${gstinCheckChar(gstin.slice(0, 14))}.`;
  const same = ctx.records.find((r) => r.state === state && r.gstin !== before?.gstin);
  if (same) return `${ctx.companyName} already has a GSTIN for ${STATE_NAMES[state]} (${same.gstin}).`;
  if (!next.legalName.trim()) return "Enter the legal name.";
  if (!next.address.trim()) return "Enter the registered address.";
  return null;
}

/** The first problem with a site's state and PIN (only sites that need a GSTIN), or null. */
export function siteGstProblem(
  site: Omit<Site, "id">,
  registrations: readonly { state: StateAbbr }[],
  companyName: string,
): { field: "state" | "pin"; message: string } | null {
  if (!needsGstin(site)) return null;
  if (!site.state) return { field: "state", message: "Choose the state this site is in." };
  if (!/^[1-9]\d{5}$/.test(site.pin ?? "")) return { field: "pin", message: "Enter the 6-digit PIN code, like 400050." };
  if (!registrations.some((r) => r.state === site.state)) {
    const name = STATE_NAMES[site.state as StateAbbr] ?? site.state;
    return { field: "state", message: `${companyName} has no GSTIN for ${name}. Add one in Settings, GSTINs first.` };
  }
  return null;
}

export type GstSplit = {
  /** Percent: 0, 5, 18 or 40. */
  rate: number;
  taxable: number;
  tax: number;
  cgst: number;
  sgst: number;
  igst: number;
};

const APPAREL_HSN = /^6[12]/;

/** The rule used when a caller gives none: apparel (61xx, 62xx) is 5% up to Rs 2,500 a piece before tax, else 18%; all else 18%. */
export function legacyRule(hsn: string): RateRule {
  return APPAREL_HSN.test(hsn) ? { kind: "band", low: 5, high: 18, upTo: 2500 } : { kind: "flat", rate: 18 };
}

/** Splits a tax-inclusive price (rupees, per piece) into taxable value and tax. IGST when the place of supply is another state. */
export function splitGst(
  price: number,
  hsn: string,
  placeOfSupplyState: string,
  registrationState: string,
  rule: RateRule = legacyRule(hsn),
): GstSplit {
  if (!Number.isFinite(price) || price < 0) throw new Error(`Bad price ${price}`);
  for (const st of [placeOfSupplyState, registrationState]) {
    if (!(st in STATE_CODES)) throw new Error(`Unknown state ${st}`);
  }
  const paise = Math.round(price * 100);
  const rate = rateFor(rule, price);
  const taxable = Math.floor((paise * 100 * 2 + (100 + rate)) / (2 * (100 + rate)));
  const tax = paise - taxable;
  const inter = placeOfSupplyState !== registrationState;
  const cgst = inter ? 0 : Math.floor(tax / 2);
  const sgst = inter ? 0 : tax - cgst;
  const r = (p: number) => p / 100;
  return { rate, taxable: r(taxable), tax: r(tax), cgst: r(cgst), sgst: r(sgst), igst: r(inter ? tax : 0) };
}
