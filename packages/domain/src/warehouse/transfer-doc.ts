/** The tax invoice for a stock transfer between two own GSTINs, with its e-way bill fields (E21, ADR-184 to ADR-186). Pure: it takes `today`, and money is worked in paise. */
import { z } from "zod";

import { nextNumber } from "../masters";
import { ruleOn, type HsnCode } from "../product/hsn";
import { parseSkuId, type Style } from "../product/style";
import { isoDate, recordFields } from "../procurement/requisition";
import type { GstRegistration } from "../sales/gst";
import type { Transfer } from "../stock/transfer";

/** Above this value (tax included, in rupees) a transfer needs its e-way bill details before it can leave. */
export const TRANSFER_DOC_THRESHOLD = 50000;
export const TRANSFER_DOC_TITLE = "Tax invoice (stock transfer between own GSTINs)";

export const TransferDocLineSchema = z.object({
  skuId: z.string().min(1),
  hsn: z.string().min(1),
  qty: z.number().positive(),
  rate: z.number().min(0),
  gstPct: z.number().min(0),
  taxable: z.number().min(0),
  igst: z.number().min(0),
});
export type TransferDocLine = z.infer<typeof TransferDocLineSchema>;

export const EwbSchema = z.object({
  vehicleNo: z.string().optional(),
  transporter: z.string().optional(),
  distanceKm: z.number().int().optional(),
  ewbNo: z.string().optional(),
});
export type Ewb = z.infer<typeof EwbSchema>;

const PartySchema = z.object({
  gstin: z.string().min(1),
  state: z.string().min(1),
  stateCode: z.string().length(2),
  legalName: z.string().min(1),
  address: z.string().min(1),
  locationId: z.string().min(1),
});
export type TransferDocParty = z.infer<typeof PartySchema>;

export const TransferDocSchema = z.object({
  ...recordFields,
  transferId: z.string().min(1),
  transferNumber: z.string().min(1),
  /** ST27-000001: the series of the sending GSTIN's state. */
  number: z.string().regex(/^ST\d{2}-\d{6}$/),
  kind: z.literal("tax-invoice"),
  date: isoDate,
  from: PartySchema,
  to: PartySchema,
  lines: z.array(TransferDocLineSchema).min(1),
  taxable: z.number().min(0),
  igst: z.number().min(0),
  total: z.number().min(0),
  ewb: EwbSchema,
  madeBy: z.string(),
});
export type TransferDoc = z.infer<typeof TransferDocSchema>;

type Fail = { ok: false; error: string };

/** The registrations of the two ends when they differ, else null (same GSTIN, or an end with no registration). */
export function docGstins(
  transfer: Pick<Transfer, "fromLocationId" | "toLocationId">,
  registrations: readonly GstRegistration[],
): { from: GstRegistration; to: GstRegistration } | null {
  const from = registrations.find((r) => r.locationIds.includes(transfer.fromLocationId));
  const to = registrations.find((r) => r.locationIds.includes(transfer.toLocationId));
  return from && to && from.gstin !== to.gstin ? { from, to } : null;
}

/** ST27-000001 for the next document of a state's series. Numbers of other series are ignored. */
export const transferDocNumber = (stateCode: string, existingNumbers: readonly string[]) => nextNumber(`ST${stateCode}`, existingNumbers);

const party = (r: GstRegistration, locationId: string): TransferDocParty => ({
  gstin: r.gstin,
  state: r.state,
  stateCode: r.stateCode,
  legalName: r.legalName,
  address: r.address,
  locationId,
});

/**
 * Freezes the picked pieces of a transfer into a tax invoice: value at standard cost, IGST at the HSN rule's rate for the
 * per-piece cost. The caller adds the id and the timestamps. Returns one sentence when it cannot be made.
 */
export function buildTransferDoc(a: {
  transfer: Transfer;
  registrations: readonly GstRegistration[];
  styles: readonly Pick<Style, "code" | "cost" | "hsn">[];
  hsn: readonly Pick<HsnCode, "code" | "rates">[];
  today: string;
  existingNumbers: readonly string[];
  madeBy?: string;
}): { ok: true; doc: Omit<TransferDoc, "id" | "createdAt" | "updatedAt"> } | Fail {
  const { transfer } = a;
  if (transfer.status !== "picked") return { ok: false, error: `Pick ${transfer.number} first. The tax invoice uses the picked pieces.` };
  const ends = docGstins(transfer, a.registrations);
  if (!ends) return { ok: false, error: `${transfer.number} stays inside one GSTIN, so it needs no tax invoice.` };
  const picked = transfer.lines.filter((l) => (l.pickedQty ?? 0) > 0);
  if (picked.length === 0) return { ok: false, error: `Nothing was picked on ${transfer.number}, so there is nothing to invoice.` };

  const lines: TransferDocLine[] = [];
  let taxablePaise = 0;
  let igstPaise = 0;
  for (const l of picked) {
    const qty = l.pickedQty!;
    const parsed = parseSkuId(l.skuId);
    const style = parsed ? a.styles.find((s) => s.code === parsed.styleCode) : undefined;
    if (!style) return { ok: false, error: `${l.skuId} has no style, so its value is unknown.` };
    const master = a.hsn.find((h) => h.code === style.hsn);
    if (!master) return { ok: false, error: `HSN ${style.hsn} of ${style.code} is not in the tax master.` };
    const ruled = ruleOn(master, a.today);
    if ("problem" in ruled) return { ok: false, error: ruled.problem };
    const rule = ruled.rule;
    const gstPct = rule.kind === "flat" ? rule.rate : style.cost <= rule.upTo ? rule.low : rule.high;
    const lineTaxable = Math.round(style.cost * 100 * qty);
    const lineIgst = Math.round((lineTaxable * gstPct) / 100);
    taxablePaise += lineTaxable;
    igstPaise += lineIgst;
    lines.push({ skuId: l.skuId, hsn: style.hsn, qty, rate: style.cost, gstPct, taxable: lineTaxable / 100, igst: lineIgst / 100 });
  }
  return {
    ok: true,
    doc: {
      transferId: transfer.id,
      transferNumber: transfer.number,
      number: transferDocNumber(ends.from.stateCode, a.existingNumbers),
      kind: "tax-invoice",
      date: a.today,
      from: party(ends.from, transfer.fromLocationId),
      to: party(ends.to, transfer.toLocationId),
      lines,
      taxable: taxablePaise / 100,
      igst: igstPaise / 100,
      total: (taxablePaise + igstPaise) / 100,
      ewb: {},
      madeBy: a.madeBy ?? "",
    },
  };
}

const VEHICLE = /^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{4}$/;

/** Checks and cleans the e-way bill fields: the vehicle upper-cased without spaces or hyphens, the number without spaces. Empty fields are left out and allowed. */
export function ewbProblem(input: { vehicleNo?: string; transporter?: string; distanceKm?: number | string; ewbNo?: string }): { ok: true; ewb: Ewb } | Fail {
  const ewb: Ewb = {};
  const vehicle = (input.vehicleNo ?? "").toUpperCase().replace(/[\s-]/g, "");
  if (vehicle !== "") {
    if (!VEHICLE.test(vehicle)) return { ok: false, error: "Enter the vehicle number like MH04AB1234." };
    ewb.vehicleNo = vehicle;
  }
  const distance = typeof input.distanceKm === "string" ? input.distanceKm.trim() : input.distanceKm;
  if (distance !== undefined && distance !== "") {
    const km = Number(distance);
    if (!Number.isInteger(km) || km < 1 || km > 4000) return { ok: false, error: "Enter the distance in whole km, from 1 to 4000." };
    ewb.distanceKm = km;
  }
  const no = (input.ewbNo ?? "").replace(/\s/g, "");
  if (no !== "") {
    if (!/^\d{12}$/.test(no)) return { ok: false, error: "The e-way bill number has 12 digits." };
    ewb.ewbNo = no;
  }
  const transporter = (input.transporter ?? "").trim();
  if (transporter !== "") {
    if (transporter.length > 100) return { ok: false, error: "Use 100 characters or fewer for the transporter." };
    ewb.transporter = transporter;
  }
  return { ok: true, ewb };
}

/** The required fields still empty, in the order vehicle number, distance, e-way bill number. */
export function ewbMissing(ewb: Ewb): string[] {
  return [ewb.vehicleNo ? "" : "vehicle number", ewb.distanceKm ? "" : "distance", ewb.ewbNo ? "" : "e-way bill number"].filter((x) => x !== "");
}

const inRupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;

/**
 * Why this transfer cannot be dispatched yet, or null. `gstins` is the `docGstins` result; `built` is the invoice that would
 * be made when there is none yet (its total decides). Up to ₹50,000 there is no condition.
 */
export function dispatchDocProblem(
  transfer: Pick<Transfer, "number">,
  doc: Pick<TransferDoc, "number" | "total" | "ewb"> | undefined,
  gstins: unknown | null,
  built?: Pick<TransferDoc, "total">,
): string | null {
  if (gstins === null) return null;
  const total = (doc ?? built)?.total;
  if (total === undefined || Math.round(total * 100) <= TRANSFER_DOC_THRESHOLD * 100) return null;
  if (!doc) return `${transfer.number} is worth ${inRupees(total)}, over ${inRupees(TRANSFER_DOC_THRESHOLD)}, so it needs an e-way bill. Open its tax invoice, make it, and enter the e-way bill before dispatch.`;
  const missing = ewbMissing(doc.ewb);
  if (missing.length === 0) return null;
  const list = missing.length === 1 ? missing[0]! : `${missing.slice(0, -1).join(", ")} and ${missing[missing.length - 1]}`;
  return `Enter the ${list} on ${doc.number} before dispatch. It is over ${inRupees(TRANSFER_DOC_THRESHOLD)}, so it needs an e-way bill.`;
}
