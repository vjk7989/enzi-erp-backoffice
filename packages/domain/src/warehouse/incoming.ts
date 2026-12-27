/** Incoming shipments: what a supplier has sent or will send, before it reaches the gate (E33). Pure: it takes `today`. */
import { z } from "zod";

import { can } from "../access";
import { isRealDate, isoDayMs } from "../dates";
import { nextNumber, type Location, type Supplier } from "../masters";
import { canReceive, lineMaxReceivable, type PoLine, type PurchaseOrder } from "../procurement/purchase-order";
import type { Receipt } from "../procurement/receipt";
import { HistoryEntrySchema, historyEntry, isoDate, recordFields, type Ctx, type Result } from "../procurement/requisition";
import { ARRIVAL_DOCUMENTS, ArrivalSchema, requiredDocuments, type Arrival } from "./arrival";

export { requiredDocuments, type DocumentKey } from "./arrival";

const step = z.object({ planned: isoDate, actual: isoDate.optional() });

export const IncomingShipmentSchema = z.object({
  ...recordFields,
  /** ISH-000001 (SHP is taken by customer parcels). */
  number: z.string().regex(/^ISH-\d{6,}$/, "Shipment numbers look like ISH-000001"),
  supplierId: z.string().min(1),
  companyId: z.string().min(1),
  currency: z.string().regex(/^[A-Z]{3}$/),
  deliverToId: z.string().min(1),
  mode: z.enum(["road", "sea", "air"]),
  /** Worked out when created: the supplier's country differs from the delivery place's (R3). */
  crossBorder: z.boolean(),
  carrier: z.string(),
  transportNo: z.string().optional(),
  billOfEntryNo: z.string().optional(),
  /** Quantities are in the order's unit. */
  lines: z.array(z.object({ poId: z.string().min(1), poLineId: z.string().min(1), qty: z.number().positive() })).min(1),
  /** Landed and cleared exist only across a border. "Arrives" gets its real date from the arrival at the gate (R6). */
  dates: z.object({ departed: step, landed: step.optional(), cleared: step.optional(), arrives: z.object({ planned: isoDate }) }),
  documents: ArrivalSchema.shape.documents,
  /** Every other state is worked out, see `incomingState`. */
  status: z.enum(["open", "lost", "cancelled"]),
  history: z.array(HistoryEntrySchema),
});
export type IncomingShipment = z.infer<typeof IncomingShipmentSchema>;
export type NewIncomingShipment = Omit<IncomingShipment, "id" | "createdAt" | "updatedAt">;

type Arrivals = readonly Pick<Arrival, "id" | "poId" | "shipmentId">[];
type Receipts = readonly Pick<Receipt, "arrivalId" | "status" | "lines">[];
type Step = "departed" | "landed" | "cleared";
type DateStep = Step | "arrives";
type Patch = Partial<NewIncomingShipment>;

const STEPS: readonly DateStep[] = ["departed", "landed", "cleared", "arrives"];
const STEP_WORDS: Record<DateStep, string> = { departed: "departure", landed: "landing", cleared: "customs clearance", arrives: "arrival" };

const r2 = (n: number) => Math.round(n * 100) / 100;
const fail = (error: string) => ({ ok: false as const, error });
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-12-10" as "10 Dec 2026", for the sentences in the history. */
const written = (day: string) => `${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}`;

const changed = (s: IncomingShipment, ctx: Ctx, text: string, patch: Patch): Result<Patch> => ({ ok: true, patch: { ...patch, history: [...s.history, historyEntry(ctx, text)] } });

/** Why this person may not change this shipment, or null. */
function blocked(s: IncomingShipment, ctx: Ctx): string | null {
  if (!can(ctx.user, "po.transition")) return "Only sourcing or the founder can change a shipment.";
  return s.status === "open" ? null : `${s.number} is ${s.status}, so it cannot be changed.`;
}

const arrivalsOf = (s: Pick<IncomingShipment, "id">, arrivals: Arrivals) => arrivals.filter((a) => a.shipmentId === s.id);
const isPosted = (a: { id: string }, receipts: Receipts) => receipts.some((r) => r.status === "posted" && r.arrivalId === a.id);

/** Still on its way for one order line: shipped less what came through that shipment; 0 once received, lost or cancelled. */
export function onTheWay(s: IncomingShipment, poLineId: string, arrivals: Arrivals, receipts: Receipts): number {
  const state = incomingState(s, arrivals, receipts);
  if (state === "received" || state === "lost" || state === "cancelled") return 0;
  return notArrived(s, poLineId, arrivals, receipts);
}

/** Shipped less what arrived through this shipment, good or damaged, whatever state the shipment reads. */
export function notArrived(s: IncomingShipment, poLineId: string, arrivals: Arrivals, receipts: Receipts): number {
  const through = new Set(arrivalsOf(s, arrivals).map((a) => a.id));
  const shipped = s.lines.filter((l) => l.poLineId === poLineId).reduce((t, l) => t + l.qty, 0);
  const came = receipts
    .filter((r) => r.status === "posted" && r.arrivalId !== undefined && through.has(r.arrivalId))
    .flatMap((r) => r.lines)
    .filter((l) => l.poLineId === poLineId)
    .reduce((t, l) => t + l.qty + (l.damagedQty ?? 0), 0);
  return Math.max(0, r2(shipped - came));
}

/** What a receipt from this arrival should expect per order line: the quantity still on the way; undefined without a shipment (then as today). */
export function expectedFrom(arrival: Pick<Arrival, "poId" | "shipmentId">, s: IncomingShipment | undefined, arrivals: Arrivals, receipts: Receipts): Map<string, number> | undefined {
  if (!s || s.id !== arrival.shipmentId) return undefined;
  // A line of the order that is not on the shipment is not in the map: the caller expects 0 of it.
  return new Map(s.lines.filter((l) => l.poId === arrival.poId).map((l) => [l.poLineId, onTheWay(s, l.poLineId, arrivals, receipts)]));
}

/** What can still be put on a shipment: `offer` = ordered - cancelled - received - on the way; `max` adds the tolerance (R2). */
export function shippable(line: PoLine, shipments: readonly IncomingShipment[], arrivals: Arrivals, receipts: Receipts): { offer: number; max: number } {
  const taken = (line.cancelledQty ?? 0) + line.receivedQty + shipments.reduce((t, s) => t + onTheWay(s, line.id, arrivals, receipts), 0);
  return { offer: Math.max(0, r2(line.qty - taken)), max: Math.max(0, r2(lineMaxReceivable(line) - taken)) };
}

export type IncomingInput = Pick<IncomingShipment, "mode" | "carrier" | "transportNo" | "lines"> & {
  planned: { departed: string; landed?: string; cleared?: string; arrives: string };
};

export type IncomingData = {
  pos: readonly PurchaseOrder[];
  suppliers: readonly Pick<Supplier, "id" | "country">[];
  locations: readonly Pick<Location, "id" | "country">[];
  shipments: readonly IncomingShipment[];
  arrivals: Arrivals;
  receipts: Receipts;
};

/** A new shipment (R1 to R4). Supplier, company, currency and place come from the first line's order; the rest must match it. */
export function createIncoming(input: IncomingInput, ctx: Ctx, data: IncomingData): Result<NewIncomingShipment> {
  if (!can(ctx.user, "po.transition")) return fail("Only sourcing or the founder can create a shipment.");
  const first = data.pos.find((p) => p.id === input.lines[0]?.poId);
  if (!first) return fail("Add at least one line from an order.");
  const seen = new Set<string>();
  for (const l of input.lines) {
    const po = data.pos.find((p) => p.id === l.poId);
    const line = po?.lines.find((x) => x.id === l.poLineId);
    if (!po || !line) return fail("A line on this shipment is not on its order.");
    if (!canReceive(po)) return fail(`${po.number} is ${po.status.replace("-", " ")}, so it cannot take a delivery.`);
    if (po.supplierId !== first.supplierId) return fail(`${po.number} is from another supplier than ${first.number}.`);
    if (po.companyId !== first.companyId) return fail(`${po.number} is for another buying company than ${first.number}.`);
    if (po.currency !== first.currency) return fail(`${po.number} is in another currency than ${first.number}.`);
    if (po.deliverToId !== first.deliverToId) return fail(`${po.number} is delivered to another place than ${first.number}.`);
    if (seen.has(line.id)) return fail(`A line of ${po.number} is on this shipment twice.`);
    seen.add(line.id);
    if (!(l.qty > 0)) return fail(`Enter a quantity above zero for every line of ${po.number}.`);
    const { max } = shippable(line, data.shipments, data.arrivals, data.receipts);
    if (l.qty > max + 1e-9) return fail(`${l.qty} ${line.uom} is more than the ${max} ${line.uom} of ${po.number} that can still be shipped.`);
  }

  const supplier = data.suppliers.find((x) => x.id === first.supplierId);
  const place = data.locations.find((x) => x.id === first.deliverToId);
  if (!supplier || !place) return fail("The supplier or the delivery place of this order was not found.");
  const crossBorder = supplier.country !== place.country;

  let before = "";
  for (const k of STEPS) {
    if (!crossBorder && (k === "landed" || k === "cleared")) continue;
    const day = input.planned[k];
    if (!day || !isRealDate(day)) return fail(`Give the planned ${STEP_WORDS[k]} date.`);
    if (day < before) return fail(`The planned ${STEP_WORDS[k]} date cannot be before the step before it.`);
    before = day;
  }
  const { departed, landed, cleared, arrives } = input.planned;

  return {
    ok: true,
    patch: {
      number: nextNumber("ISH", data.shipments.map((s) => s.number)),
      supplierId: first.supplierId,
      companyId: first.companyId,
      currency: first.currency,
      deliverToId: first.deliverToId,
      mode: input.mode,
      crossBorder,
      carrier: input.carrier.trim(),
      ...(input.transportNo?.trim() ? { transportNo: input.transportNo.trim() } : {}),
      lines: input.lines.map(({ poId, poLineId, qty }) => ({ poId, poLineId, qty })),
      dates: {
        departed: { planned: departed },
        ...(crossBorder ? { landed: { planned: landed! }, cleared: { planned: cleared! } } : {}),
        arrives: { planned: arrives },
      },
      documents: Object.fromEntries(ARRIVAL_DOCUMENTS.map((d) => [d.key, false])) as IncomingShipment["documents"],
      status: "open",
      history: [historyEntry(ctx, `${ctx.user.name} created the shipment.`)],
    },
  };
}

export type IncomingState = "planned" | "on-the-way" | "landed" | "cleared" | "at-the-gate" | "received" | "lost" | "cancelled";

/** The state people read, worked out from dates, arrivals and receipts (R10). Never stored. */
export function incomingState(s: IncomingShipment, arrivals: Arrivals, receipts: Receipts): IncomingState {
  if (s.status !== "open") return s.status;
  const mine = arrivalsOf(s, arrivals);
  if (mine.some((a) => !isPosted(a, receipts))) return "at-the-gate";
  if (s.lines.every((l) => mine.some((a) => a.poId === l.poId))) return "received";
  if (s.dates.cleared?.actual) return "cleared";
  if (s.dates.landed?.actual) return "landed";
  return s.dates.departed.actual ? "on-the-way" : "planned";
}

/** Moves a planned date (R4, R5). Refused for a step that already has its real date. */
export function moveDate(s: IncomingShipment, step: DateStep, planned: string, ctx: Ctx, _today: string): Result<Patch> {
  const no = blocked(s, ctx);
  if (no) return fail(no);
  const current = s.dates[step];
  if (!current) return fail("A shipment within one country has no landing or customs clearance.");
  if ("actual" in current && current.actual) return fail(`The ${STEP_WORDS[step]} already has its real date.`);
  if (!isRealDate(planned)) return fail(`Give the planned ${STEP_WORDS[step]} date.`);
  const present = STEPS.filter((k) => s.dates[k]);
  const at = present.indexOf(step);
  const prev = present[at - 1] && s.dates[present[at - 1]!];
  const next = present[at + 1] && s.dates[present[at + 1]!];
  if (prev && planned < (("actual" in prev && prev.actual) || prev.planned)) return fail(`The planned ${STEP_WORDS[step]} date cannot be before the step before it.`);
  if (next && planned > next.planned) return fail(`The planned ${STEP_WORDS[step]} date cannot be after the step that follows; move that one first.`);
  return changed(s, ctx, `${ctx.user.name} moved the planned ${STEP_WORDS[step]} date from ${written(current.planned)} to ${written(planned)}.`, {
    dates: { ...s.dates, [step]: { ...current, planned } },
  });
}

/** Records a real date. "cleared" needs the bill of entry ticked and its number (R8). */
export function recordStep(s: IncomingShipment, step: Step, on: string, ctx: Ctx, today: string): Result<Patch> {
  const no = blocked(s, ctx);
  if (no) return fail(no);
  const current = s.dates[step];
  if (!current) return fail("A shipment within one country has no landing or customs clearance.");
  if (current.actual) return fail(`The ${STEP_WORDS[step]} already has its real date.`);
  const before: Step | undefined = step === "cleared" ? "landed" : step === "landed" ? "departed" : undefined;
  const earlier = before ? s.dates[before]?.actual : undefined;
  if (before && !earlier) return fail(`Record the ${STEP_WORDS[before]} first.`);
  if (!isRealDate(on)) return fail(`Give the ${STEP_WORDS[step]} date.`);
  if (on > today) return fail(`The ${STEP_WORDS[step]} date cannot be in the future.`);
  if (earlier && on < earlier) return fail(`The ${STEP_WORDS[step]} date cannot be before the step before it.`);
  if (step === "cleared" && !(s.documents.billOfEntry && s.billOfEntryNo?.trim())) return fail("Tick the bill of entry and enter its number before customs can be marked cleared.");
  return changed(s, ctx, `${ctx.user.name} recorded the ${STEP_WORDS[step]} on ${written(on)}.`, { dates: { ...s.dates, [step]: { ...current, actual: on } } });
}

/** Saves the ticked papers, the bill of entry number and the transport number. */
export function setPapers(s: IncomingShipment, documents: IncomingShipment["documents"], billOfEntryNo: string | undefined, transportNo: string | undefined, ctx: Ctx): Result<Patch> {
  const no = blocked(s, ctx);
  if (no) return fail(no);
  if (s.dates.cleared?.actual && !(documents.billOfEntry && billOfEntryNo?.trim())) return fail("Customs is cleared, so the bill of entry and its number must stay.");
  return changed(s, ctx, `${ctx.user.name} updated the papers.`, {
    documents: { ...documents },
    billOfEntryNo: billOfEntryNo?.trim() || undefined,
    transportNo: transportNo?.trim() || undefined,
  });
}

/** "lost" after departure and before any arrival; "cancelled" before departure. Reason needed (R11). */
export function endIncoming(s: IncomingShipment, to: "lost" | "cancelled", reason: string, ctx: Ctx, arrivals: Arrivals): Result<Patch> {
  const no = blocked(s, ctx);
  if (no) return fail(no);
  const why = reason.trim();
  if (!why) return fail("Give a reason.");
  if (arrivalsOf(s, arrivals).length > 0) return fail(`Goods of ${s.number} have already arrived, so it cannot be ${to === "lost" ? "marked lost" : "cancelled"}.`);
  if (to === "lost" && !s.dates.departed.actual) return fail(`${s.number} has not left yet, so cancel it instead.`);
  if (to === "cancelled" && s.dates.departed.actual) return fail(`${s.number} has already left, so it cannot be cancelled.`);
  return changed(s, ctx, `${ctx.user.name} ${to === "lost" ? "marked the shipment lost" : "cancelled the shipment"}: ${why}`, { status: to });
}

export type ExpectedRow = {
  kind: "shipment" | "not-shipped";
  id: string;
  number: string;
  supplierId: string;
  deliverToId: string;
  expectedOn: string;
  daysLate: number;
  state?: IncomingState;
  missing: string[];
};

/** One list for the warehouse: open shipments, and order quantities due with no shipment. Earliest first; `daysLate` from the planned arrival or the due date. */
export function expectedArrivals(i: { shipments: readonly IncomingShipment[]; arrivals: Arrivals; receipts: Receipts; pos: readonly PurchaseOrder[]; today: string }): ExpectedRow[] {
  const late = (day: string) => Math.max(0, Math.round((isoDayMs(i.today) - isoDayMs(day)) / 86_400_000));
  const rows: ExpectedRow[] = [];
  for (const s of i.shipments) {
    const state = incomingState(s, i.arrivals, i.receipts);
    if (state === "received" || state === "lost" || state === "cancelled") continue;
    const expectedOn = s.dates.arrives.planned;
    rows.push({
      kind: "shipment",
      id: s.id,
      number: s.number,
      supplierId: s.supplierId,
      deliverToId: s.deliverToId,
      expectedOn,
      // Goods waiting at the gate are not late.
      daysLate: state === "at-the-gate" ? 0 : late(expectedOn),
      state,
      missing: ARRIVAL_DOCUMENTS.filter((d) => requiredDocuments(s.crossBorder).includes(d.key) && !s.documents[d.key]).map((d) => d.label),
    });
  }
  for (const po of i.pos) {
    if (!canReceive(po)) continue;
    // Goods already at the gate without a shipment are not "not shipped"; the row returns after their receipt.
    if (i.arrivals.some((a) => a.poId === po.id && !a.shipmentId && !isPosted(a, i.receipts))) continue;
    const due = po.lines.filter((l) => shippable(l, i.shipments, i.arrivals, i.receipts).offer > 0).map((l) => l.dueDate).sort()[0];
    if (due === undefined) continue;
    rows.push({ kind: "not-shipped", id: po.id, number: po.number, supplierId: po.supplierId, deliverToId: po.deliverToId, expectedOn: due, daysLate: late(due), missing: [] });
  }
  return rows.sort((a, b) => a.expectedOn.localeCompare(b.expectedOn) || a.number.localeCompare(b.number));
}
