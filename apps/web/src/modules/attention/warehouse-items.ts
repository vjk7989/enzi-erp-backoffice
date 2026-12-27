import { formatDate } from "@enzi/ui";
import type { PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import type { Count } from "@enzi/domain/stock/count";
import type { Movement } from "@enzi/domain/stock/ledger";
import { arrivalStatus, missingDocuments, type Arrival } from "@enzi/domain/warehouse/arrival";
import { expectedArrivals, type IncomingShipment } from "@enzi/domain/warehouse/incoming";
import type { PickShort } from "@enzi/domain/warehouse/pick";
import { putawayQueue } from "@enzi/domain/warehouse/putaway";
import { incomingShipmentHref, recordHref } from "@/src/shell/links";
import { addDays, firstWithRole, localDate, make, resolveOwner, type Attention, type AttentionData, type Person } from "./engine";

/** Days after a short pick by which the bin should have been counted. Placeholder, ENZI to decide. */
export const PICK_SHORT_COUNT_DAYS = 1;
/** Days pieces may wait without a bin before putaway is flagged. */
export const PUTAWAY_WAIT_DAYS = 1;
/** Days after a delivery arrives by which its documents should be complete. */
export const ARRIVAL_DOCUMENTS_DAYS = 2;

export interface WarehouseData {
  pickShorts?: PickShort[];
  arrivals?: Arrival[];
  /** Incoming shipments of suppliers; `shipments` are customer parcels. */
  incoming?: IncomingShipment[];
  /** The warehouse whose unbinned pieces wait for putaway. */
  warehouse?: { id: string; name: string };
  /** Zone of a bin, so a zone count covers it. */
  binZone?: (locationId: string, binId: string) => string | undefined;
  skuName?: (id: string) => string;
}

/** The first active user in the role, else the first active founder, else the first active user. */
const ownerFor = (users: Person[], role: Person["role"]) =>
  firstWithRole(users, role) || firstWithRole(users, "founder") || (users.find((u) => u.status !== "inactive")?.id ?? "");

const COUNTS_HREF = "/stock/counts";

/** Approved after the short, at the same place, and covering its bin (or the whole place for loose pieces). */
function counted(d: AttentionData & WarehouseData, s: PickShort): boolean {
  return (d.counts ?? []).some((c: Count) => {
    if (c.status !== "approved" || c.locationId !== s.locationId || !c.decidedAt || c.decidedAt <= s.at) return false;
    const whole = c.bins.length === 0 && c.zones.length === 0;
    if (whole) return true;
    if (!s.binId) return false;
    const zone = d.binZone?.(s.locationId, s.binId);
    return c.bins.includes(s.binId) || (!!zone && c.zones.includes(zone));
  });
}

/** A pick that came up short: warehouse counts the bin the next day; clears when a count covering it is approved afterwards. */
function pickShortItems(d: AttentionData & WarehouseData, today: string): Attention[] {
  return (d.pickShorts ?? [])
    .filter((s) => !counted(d, s))
    .map((s) => {
      const action = s.binId ? `Count bin ${s.binId}` : "Count the receiving area";
      const what = d.skuName?.(s.skuId) ?? s.skuId;
      return make(
        {
          id: `pick-short-${s.id}`,
          kind: "pick-short",
          title: `${s.qty} ${s.qty === 1 ? "piece" : "pieces"} of ${what} not found${s.binId ? ` in ${s.binId}` : ""}: ${action.charAt(0).toLowerCase()}${action.slice(1)}`,
          detail: s.binId ?? "Receiving area",
          recordHref: COUNTS_HREF,
          ownerId: ownerFor(d.users, "warehouse"),
          dueAt: addDays(s.at, PICK_SHORT_COUNT_DAYS),
          severity: "warning",
          pill: "Pick short",
          recordId: s.id,
          ref: s.binId ?? "Receiving area",
          body: `Reason given: ${s.reason}. A count never changes stock by itself; approve it to settle the difference.`,
          actions: [{ label: action, variant: "primary", href: COUNTS_HREF }],
        },
        today,
      );
    });
}

/** Pieces with no bin whose latest arrival without a bin was more than a day ago; one item for the warehouse. */
function putawayWaitingItems(d: AttentionData & WarehouseData, today: string): Attention[] {
  const place = d.warehouse;
  const movements: Movement[] = d.stock?.movements ?? [];
  if (!place) return [];
  const key = (m: { skuId: string; state: string; ownerId: string; lotId?: string | null }) => [m.skuId, m.state, m.ownerId, m.lotId ?? ""].join("|");
  const latest = new Map<string, string>();
  for (const m of movements) {
    if (m.locationId !== place.id || m.binId !== undefined || m.qty <= 0) continue;
    const day = localDate(m.at);
    if (day > (latest.get(key(m)) ?? "")) latest.set(key(m), day);
  }
  const old = putawayQueue(movements, place.id).flatMap((r) => {
    const day = latest.get(key(r));
    return day && addDays(day, PUTAWAY_WAIT_DAYS) < today ? [{ qty: r.qty, day }] : [];
  });
  if (old.length === 0) return [];
  const pieces = old.reduce((n, r) => n + r.qty, 0);
  const oldest = old.map((r) => r.day).sort()[0]!;
  return [
    make(
      {
        id: `putaway-${place.id}-waiting`,
        kind: "putaway-waiting",
        title: `${pieces} ${pieces === 1 ? "piece" : "pieces"} at ${place.name} have waited over a day without a bin`,
        detail: place.name,
        recordHref: "/warehouse/putaway",
        ownerId: ownerFor(d.users, "warehouse"),
        dueAt: addDays(oldest, PUTAWAY_WAIT_DAYS),
        severity: "warning",
        pill: "Waiting for a bin",
        recordId: place.id,
        ref: place.name,
        body: "Put these pieces into bins so they can be picked.",
        actions: [{ label: "Put away", variant: "primary", href: "/warehouse/putaway" }],
      },
      today,
    ),
  ];
}

/** A delivery at the gate with documents missing and not yet received; sourcing chases them within two days of arrival. */
function arrivalDocumentItems(d: AttentionData & WarehouseData, today: string): Attention[] {
  return (d.arrivals ?? []).flatMap((a) => {
    const missing = missingDocuments(a);
    if (missing.length === 0 || arrivalStatus(a, d.receipts ?? []) === "received") return [];
    const href = recordHref("arrivals", a.id);
    const po: PurchaseOrder | undefined = d.pos.find((p) => p.id === a.poId);
    return [
      make(
        {
          id: `arrival-${a.id}-documents-missing`,
          kind: "arrival-documents-missing",
          title: `Arrival ${a.number}${po ? ` for ${po.number}` : ""} is missing: ${missing.join(", ")}`,
          detail: a.number,
          recordHref: href,
          ownerId: ownerFor(d.users, "sourcing"),
          dueAt: addDays(a.arrivedAt, ARRIVAL_DOCUMENTS_DAYS),
          severity: "warning",
          pill: "Documents missing",
          recordId: a.id,
          ref: a.number,
          body: "Receiving is not blocked. Get the documents from the supplier or carrier.",
          actions: [{ label: "Open the arrival", variant: "primary", href }],
        },
        today,
      ),
    ];
  });
}

/** A supplier's shipment that is late, or has landed with papers missing; for the owner of its first order. */
function incomingItems(d: AttentionData & WarehouseData, today: string): Attention[] {
  const shipments = d.incoming ?? [];
  const rows = expectedArrivals({ shipments, arrivals: d.arrivals ?? [], receipts: d.receipts ?? [], pos: [], today });
  return rows.flatMap((r) => {
    const s = shipments.find((x) => x.id === r.id)!;
    const href = incomingShipmentHref(s.id);
    const item = (key: "late" | "papers", pill: string, title: string, dueAt: string, body: string) =>
      make(
        {
          id: `incoming-${s.id}-${key}`,
          kind: "incoming-shipment",
          title,
          detail: s.number,
          recordHref: href,
          ownerId: resolveOwner(d.pos.find((p) => p.id === s.lines[0]!.poId)?.ownerId ?? "", "sourcing", d.users),
          dueAt,
          severity: "warning",
          pill,
          recordId: s.id,
          ref: s.number,
          body,
          actions: [{ label: "Open the shipment", variant: "primary", href }],
        },
        today,
      );
    const from = `Shipment ${s.number} from ${d.supplierName(s.supplierId)}`;
    const out: Attention[] = [];
    if (r.daysLate > 0) {
      out.push(item("late", "Late", `${from} is ${r.daysLate} ${r.daysLate === 1 ? "day" : "days"} late`, r.expectedOn, `It was planned to arrive on ${formatDate(r.expectedOn)}. Ask the carrier where it is, or move the planned date.`));
    }
    // Once it is at the gate, the arrival has its own item for missing documents.
    if ((r.state === "landed" || r.state === "cleared") && r.missing.length > 0) {
      out.push(item("papers", "Papers missing", `${from} has landed and is missing: ${r.missing.join(", ")}`, addDays(s.dates.landed!.actual!, ARRIVAL_DOCUMENTS_DAYS), "Get the papers from the supplier or carrier and tick them on the shipment."));
    }
    return out;
  });
}

export const warehouseItems = (d: AttentionData & WarehouseData, today: string): Attention[] => [...pickShortItems(d, today), ...putawayWaitingItems(d, today), ...arrivalDocumentItems(d, today), ...incomingItems(d, today)];
