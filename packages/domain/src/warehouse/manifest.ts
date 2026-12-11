import { z } from "zod";
import { recordFields } from "../procurement/requisition";

/** The couriers the demo ships with. */
export const DEMO_COURIERS = ["Delhivery", "Blue Dart", "DTDC"] as const;

export const ManifestSchema = z.object({
  ...recordFields,
  number: z.string().regex(/^MAN-\d{4,}$/, "Manifest numbers look like MAN-0001"),
  courier: z.enum(DEMO_COURIERS, "Pick a courier"),
  shipmentIds: z.array(z.string().min(1)).refine((ids) => new Set(ids).size === ids.length, "A shipment is on this manifest twice"),
  status: z.enum(["open", "closed"]),
  closedAt: z.string().optional(),
}).refine((m) => (m.status === "closed") === (m.closedAt !== undefined), "A manifest has a close time only once it is closed");
export type Manifest = z.infer<typeof ManifestSchema>;

export type ManifestResult = { ok: true; value: Manifest } | { ok: false; error: string };
const isoDateTime = (s: string) => /^\d{4}-\d{2}-\d{2}T/.test(s) && !Number.isNaN(Date.parse(s));
const fail = (error: string): ManifestResult => ({ ok: false, error });

/** Adds a packed shipment. Adding it twice changes nothing; one that is on another open manifest is refused. */
export function addShipment(m: Manifest, shipment: { id: string; status: string }, openManifests: readonly Manifest[]): ManifestResult {
  if (m.status === "closed") return fail("This manifest is closed");
  if (shipment.status !== "packed") return fail("Only a packed shipment can go on a manifest");
  if (m.shipmentIds.includes(shipment.id)) return { ok: true, value: m };
  if (openManifests.some((o) => o.id !== m.id && o.status === "open" && o.shipmentIds.includes(shipment.id))) return fail("This shipment is already on another open manifest");
  return { ok: true, value: { ...m, shipmentIds: [...m.shipmentIds, shipment.id] } };
}

export function removeShipment(m: Manifest, shipmentId: string): ManifestResult {
  if (m.status === "closed") return fail("This manifest is closed");
  return { ok: true, value: { ...m, shipmentIds: m.shipmentIds.filter((id) => id !== shipmentId) } };
}

export function closeManifest(m: Manifest, at: string): ManifestResult {
  if (m.status === "closed") return fail("This manifest is already closed");
  if (!isoDateTime(at)) return fail("Enter when it was closed");
  if (m.shipmentIds.length === 0) return fail("Add at least one shipment before closing");
  return { ok: true, value: { ...m, status: "closed", closedAt: at } };
}
