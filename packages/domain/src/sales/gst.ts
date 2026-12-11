import { z } from "zod";

/** The Indian state codes ENZI needs (GST state code table, small). */
export const STATE_CODES = { MH: "27", DL: "07", HR: "06", KA: "29", TG: "36", TN: "33", WB: "19", RJ: "08" } as const;
export type StateAbbr = keyof typeof STATE_CODES;
export const STATE_ABBRS = Object.keys(STATE_CODES) as StateAbbr[];

export const GSTIN_FORMAT = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

export const GstRegistrationSchema = z.object({
  /** Fictional demo GSTIN, valid 15-character format. */
  gstin: z.string().regex(GSTIN_FORMAT),
  state: z.enum(STATE_ABBRS),
  stateCode: z.string().length(2),
  legalName: z.string().min(1),
  address: z.string().min(1),
  locationIds: z.array(z.string().min(1)).min(1),
  demo: z.literal(true),
});
export type GstRegistration = z.infer<typeof GstRegistrationSchema>;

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

export function registrationFor(locationId: string): GstRegistration {
  const r = GST_REGISTRATIONS.find((x) => x.locationIds.includes(locationId));
  if (!r) throw new Error(`No GST registration for location ${locationId}`);
  return r;
}

export type GstSplit = {
  /** Percent: 5 or 18. */
  rate: number;
  taxable: number;
  tax: number;
  cgst: number;
  sgst: number;
  igst: number;
};

const APPAREL_HSN = /^6[12]/;
/** Per-piece value before tax up to which apparel is taxed at 5%, in paise. */
const APPAREL_5_LIMIT = 250000;

/** Splits a tax-inclusive price (rupees, per piece) into taxable value and tax. IGST when the place of supply is another state. */
export function splitGst(
  price: number,
  hsn: string,
  placeOfSupplyState: string,
  registrationState: string,
): GstSplit {
  if (!Number.isFinite(price) || price < 0) throw new Error(`Bad price ${price}`);
  for (const st of [placeOfSupplyState, registrationState]) {
    if (!(st in STATE_CODES)) throw new Error(`Unknown state ${st}`);
  }
  const paise = Math.round(price * 100);
  // exact test of price / 1.05 <= limit, so the boundary does not depend on rounding
  const rate = APPAREL_HSN.test(hsn) && paise * 100 <= APPAREL_5_LIMIT * 105 ? 5 : 18;
  const taxable = Math.floor((paise * 100 * 2 + (100 + rate)) / (2 * (100 + rate)));
  const tax = paise - taxable;
  const inter = placeOfSupplyState !== registrationState;
  const cgst = inter ? 0 : Math.floor(tax / 2);
  const sgst = inter ? 0 : tax - cgst;
  const r = (p: number) => p / 100;
  return { rate, taxable: r(taxable), tax: r(tax), cgst: r(cgst), sgst: r(sgst), igst: r(inter ? tax : 0) };
}
