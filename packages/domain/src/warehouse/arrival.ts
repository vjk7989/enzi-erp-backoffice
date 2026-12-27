import { z } from "zod";
import { recordFields } from "../procurement/requisition";

/** The seven documents kept with every inbound shipment (discovery 5.5), in the order they are listed. */
export const ARRIVAL_DOCUMENTS = [
  { key: "commercialInvoice", label: "Commercial invoice" },
  { key: "packingList", label: "Packing list" },
  { key: "transportDocument", label: "Bill of lading / airway bill" },
  { key: "certificateOfOrigin", label: "Certificate of origin" },
  { key: "billOfEntry", label: "Customs bill of entry" },
  { key: "insurance", label: "Insurance certificate" },
  { key: "inspectionCertificate", label: "Inspection certificate" },
] as const;

const documents = z.object({
  commercialInvoice: z.boolean(),
  packingList: z.boolean(),
  transportDocument: z.boolean(),
  certificateOfOrigin: z.boolean(),
  billOfEntry: z.boolean(),
  insurance: z.boolean(),
  inspectionCertificate: z.boolean(),
});

export const PackedCartonSchema = z.object({ carton: z.string().min(1), poLineId: z.string().min(1), qty: z.number().positive() });

export const ArrivalSchema = z.object({
  ...recordFields,
  number: z.string().regex(/^ARR-\d{4,}$/, "Arrival numbers look like ARR-0001"),
  poId: z.string().min(1),
  arrivedAt: z.string().refine((s) => !Number.isNaN(Date.parse(s)) && /^\d{4}-\d{2}-\d{2}/.test(s), "Enter when it arrived"),
  vehicleNo: z.string().trim().min(1, "Enter the vehicle number"),
  carrier: z.string().trim().min(1, "Enter the carrier"),
  lrAwbNo: z.string().trim().min(1, "Enter the LR or airway bill number"),
  billOfEntryNo: z.string().trim().min(1).optional(),
  cartons: z.number().int("Cartons must be a whole number").min(1, "Enter at least one carton"),
  documents,
  note: z.string().optional(),
  /** The supplier's packing list, one row per carton (E13.7). Saved while the arrival waits to be received. */
  packingList: z.array(PackedCartonSchema).optional(),
  /** The incoming shipment this truck belongs to (E33); arrivals without one have none. */
  shipmentId: z.string().min(1).optional(),
  /** Copied from the shipment: decides which papers are asked for. Absent means all seven. */
  crossBorder: z.boolean().optional(),
});
export type Arrival = z.infer<typeof ArrivalSchema>;

export type ArrivalStatus = "arrived" | "received";

/** Received once a posted receipt points back at this arrival. */
export function arrivalStatus(arrival: Pick<Arrival, "id">, receipts: readonly { arrivalId?: string; status: string }[]): ArrivalStatus {
  return receipts.some((r) => r.arrivalId === arrival.id && r.status === "posted") ? "received" : "arrived";
}

export type DocumentKey = (typeof ARRIVAL_DOCUMENTS)[number]["key"];

const WITHIN_COUNTRY: readonly DocumentKey[] = ["commercialInvoice", "packingList", "transportDocument"];

/** Papers this trip needs: 3 within a country, all 7 across a border (R7). */
export function requiredDocuments(crossBorder: boolean): readonly DocumentKey[] {
  return crossBorder ? ARRIVAL_DOCUMENTS.map((d) => d.key) : WITHIN_COUNTRY;
}

/** Labels of the needed documents not yet in hand, in the fixed list order. */
export function missingDocuments(arrival: Pick<Arrival, "documents" | "crossBorder">): string[] {
  const needed = requiredDocuments(arrival.crossBorder ?? true);
  return ARRIVAL_DOCUMENTS.filter((d) => needed.includes(d.key) && !arrival.documents[d.key]).map((d) => d.label);
}
