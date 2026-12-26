import { z } from "zod";
import { can } from "../access";
import { nextNumber, type Location } from "../masters";
import { HistoryEntrySchema, historyEntry, recordFields, type Actor } from "../procurement/requisition";
import { balances, onHand, stateChange, transferIn, transferOut, type Movement, type NewMovement } from "./ledger";

export const TRANSFER_STATUSES = ["requested", "picked", "dispatched", "received", "received-short", "closed", "cancelled"] as const;
export type TransferStatus = (typeof TRANSFER_STATUSES)[number];

export const TransferLineSchema = z.object({
  skuId: z.string().min(1),
  qty: z.number().positive("Enter a quantity above zero"),
  pickedQty: z.number().min(0).optional(),
  /** Why fewer pieces were picked than asked. */
  shortReason: z.string().optional(),
  receivedQty: z.number().min(0).optional(),
});
export type TransferLine = z.infer<typeof TransferLineSchema>;

/** A carton sorted at the output; its code is `<transfer number>-C<n>`. */
export const CartonSchema = z.object({
  code: z.string().min(1),
  lines: z.array(z.object({ skuId: z.string().min(1), qty: z.number().positive() })).min(1),
});
export type Carton = z.infer<typeof CartonSchema>;

/** How the missing pieces of one line were accounted for. */
export const ResolutionLineSchema = z.object({
  skuId: z.string().min(1),
  found: z.number().min(0),
  claimed: z.number().min(0),
  writtenOff: z.number().min(0),
});
export type ResolutionLine = z.infer<typeof ResolutionLineSchema>;

export const TransferSchema = z.object({
  ...recordFields,
  number: z.string().min(1),
  fromLocationId: z.string().min(1, "Choose where it comes from"),
  toLocationId: z.string().min(1, "Choose where it goes"),
  ownerId: z.string().min(1),
  lines: z.array(TransferLineSchema).min(1, "Add at least one line"),
  cartons: z.array(CartonSchema).optional(),
  status: z.enum(TRANSFER_STATUSES),
  requestedBy: z.string().min(1),
  requestedAt: z.string(),
  receivedAt: z.string().optional(),
  history: z.array(HistoryEntrySchema),
  resolution: z.object({ lines: z.array(ResolutionLineSchema), reason: z.string().optional() }).optional(),
});
export type Transfer = z.infer<typeof TransferSchema>;

export const nextTransferNumber = (existing: readonly string[]) => nextNumber("TR", existing);

/** Who is acting; a store user is tied to one place by `locationId`. */
export type TransferCtx = { user: Actor & { locationId?: string }; at: string };

export type Step = { ok: true; patch: Partial<Transfer>; movements: NewMovement[] } | { ok: false; error: string };

const fail = (error: string): Step => ({ ok: false, error });
const done = (t: Pick<Transfer, "history">, ctx: TransferCtx, text: string, patch: Partial<Transfer>, movements: NewMovement[] = []): Step => ({
  ok: true,
  patch: { ...patch, history: [...t.history, historyEntry(ctx, text)] },
  movements,
});

const picked = (l: TransferLine) => l.pickedQty ?? 0;
const received = (l: TransferLine) => l.receivedQty ?? 0;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
/** Pieces sent and not received, per line. */
export const missingQty = (l: TransferLine) => r3(picked(l) - received(l));
export const totalMissing = (t: Pick<Transfer, "lines">) => r3(t.lines.reduce((s, l) => s + missingQty(l), 0));

/** Pieces that can be sent now: ready stock at the sending place. */
export const availableToSend = (movements: readonly Pick<Movement, "skuId" | "locationId" | "binId" | "lotId" | "state" | "ownerId" | "qty">[], skuId: string, locationId: string, ownerId: string) =>
  Math.max(0, onHand(movements, { skuId, locationId, state: "ready", ownerId }));

/** Pieces of one SKU on the transfers leaving `from` (and going to `to`, when given) that are in one of `statuses`, by line quantity. */
export const takenFrom = (transfers: readonly Pick<Transfer, "status" | "fromLocationId" | "toLocationId" | "lines">[], skuId: string, from: string, statuses: readonly TransferStatus[], to?: string) =>
  transfers
    .filter((t) => statuses.includes(t.status) && t.fromLocationId === from && (to === undefined || t.toLocationId === to))
    .reduce((n, t) => n + t.lines.filter((l) => l.skuId === skuId).reduce((m, l) => m + l.qty, 0), 0);

/** Sendable pieces not already promised: ready stock less what requested transfers of the same owner will take from it. */
export const freeToSend = (movements: Parameters<typeof availableToSend>[0], transfers: readonly Pick<Transfer, "status" | "fromLocationId" | "toLocationId" | "ownerId" | "lines">[], skuId: string, from: string, ownerId: string) =>
  Math.max(0, r3(availableToSend(movements, skuId, from, ownerId) - takenFrom(transfers.filter((t) => t.ownerId === ownerId), skuId, from, ["requested"])));

/* ---------- request ---------- */

export interface TransferInput {
  fromLocationId: string;
  toLocationId: string;
  ownerId: string;
  lines: { skuId: string; qty: number }[];
}

/** Sentences for what is wrong with a new request; empty when it is fine. */
export function requestProblems(i: TransferInput, knownSkus?: readonly string[]): string[] {
  const out: string[] = [];
  if (!i.fromLocationId) out.push("Choose where it comes from.");
  if (!i.toLocationId) out.push("Choose where it goes.");
  if (i.fromLocationId && i.fromLocationId === i.toLocationId) out.push("It has to go to a different place.");
  if (i.lines.length === 0) out.push("Add at least one line.");
  if (i.lines.some((l) => !(l.qty > 0))) out.push("Every line needs a quantity above zero.");
  if (knownSkus && i.lines.some((l) => !knownSkus.includes(l.skuId))) out.push("Choose a SKU from the style list.");
  if (new Set(i.lines.map((l) => l.skuId)).size !== i.lines.length) out.push("Each SKU can be on the list once.");
  return out;
}

export function requestTransfer(
  i: TransferInput,
  ctx: TransferCtx,
  existingNumbers: readonly string[],
  knownSkus?: readonly string[],
): { ok: true; transfer: Omit<Transfer, "id" | "createdAt" | "updatedAt"> } | { ok: false; error: string } {
  if (!can(ctx.user, "transfer.request")) return { ok: false, error: "You cannot ask for stock to be sent." };
  const problems = requestProblems(i, knownSkus);
  if (problems.length > 0) return { ok: false, error: problems[0] };
  const number = nextTransferNumber(existingNumbers);
  return {
    ok: true,
    transfer: {
      number,
      fromLocationId: i.fromLocationId,
      toLocationId: i.toLocationId,
      ownerId: i.ownerId,
      lines: i.lines.map((l) => ({ skuId: l.skuId, qty: l.qty })),
      status: "requested",
      requestedBy: ctx.user.id,
      requestedAt: ctx.at,
      history: [historyEntry(ctx, `${ctx.user.name} asked for ${number}.`)],
    },
  };
}

/* ---------- pick, dispatch ---------- */

/** Pieces this transfer holds in reserved, per SKU and bin (what a pick wrote and nothing has taken yet). */
function reservedBy(t: Pick<Transfer, "id" | "fromLocationId" | "ownerId">, stock: readonly Movement[]) {
  const mine = stock.filter((m) => m.refType === "transfer" && m.refId === t.id && m.state === "reserved");
  return balances(mine, { locationId: t.fromLocationId, state: "reserved", ownerId: t.ownerId }).filter((r) => r.qty > 0);
}

/**
 * `rows`: where each piece is taken from (see transferPickRows). Each row moves ready -> reserved at its bin, so the pieces are held for this transfer.
 * A line picked short needs a reason in `reasons[skuId]`.
 * `nameOf` gives the item's name for the sentences; without it the code is shown.
 */
export function pickTransfer(t: Transfer, rows: readonly { skuId: string; binId?: string; lotId?: string; qty: number }[], ctx: TransferCtx, reasons: Readonly<Record<string, string>> = {}, nameOf: (skuId: string) => string = (id) => id): Step {
  if (!can(ctx.user, "transfer.dispatch")) return fail("Only the warehouse or the founder can pick a transfer.");
  if (t.status !== "requested") return fail("Only a requested transfer can be picked.");
  if (rows.some((r) => !t.lines.some((l) => l.skuId === r.skuId) || !Number.isFinite(r.qty) || r.qty <= 0)) return fail("Every picked row needs an item on this transfer and a quantity above zero.");
  const lines = t.lines.map((l) => ({ ...l, pickedQty: r3(rows.filter((r) => r.skuId === l.skuId).reduce((s, r) => s + r.qty, 0)) }));
  const bad = lines.find((l) => l.pickedQty > l.qty);
  if (bad) return fail(`Pick between 0 and ${bad.qty} pieces of ${nameOf(bad.skuId)}.`);
  if (lines.every((l) => l.pickedQty === 0)) return fail("Nothing was picked. Cancel the transfer instead.");
  const noReason = lines.find((l) => l.pickedQty < l.qty && !(Object.hasOwn(reasons, l.skuId) ? reasons[l.skuId]! : "").trim());
  if (noReason) return fail(`Say why fewer than ${noReason.qty} pieces of ${nameOf(noReason.skuId)} were picked.`);
  const movements = rows.flatMap((r) =>
    stateChange({ skuId: r.skuId, locationId: t.fromLocationId, ...(r.binId ? { binId: r.binId } : {}), ...(r.lotId ? { lotId: r.lotId } : {}), ownerId: t.ownerId, at: ctx.at, by: ctx.user.name, refType: "transfer", refId: t.id, from: "ready", to: "reserved", qty: r.qty }),
  );
  const patchLines = lines.map((l) => (l.pickedQty < l.qty ? { ...l, shortReason: reasons[l.skuId]!.trim() } : l));
  return done(t, ctx, `${ctx.user.name} picked ${r3(lines.reduce((s, l) => s + l.pickedQty, 0))} pieces.`, { status: "picked", lines: patchLines }, movements);
}


/**
 * Takes this transfer's reserved pieces, bin by bin: out of reserved here, on-the-way at the other place.
 * Once any carton exists, the cartons must hold every picked piece.
 * `nameOf` gives the item's name for the sentences; without it the code is shown.
 */
export function dispatchTransfer(t: Transfer, ctx: TransferCtx, stock: readonly Movement[], nameOf: (skuId: string) => string = (id) => id): Step {
  if (!can(ctx.user, "transfer.dispatch")) return fail("Only the warehouse or the founder can dispatch a transfer.");
  if (t.status !== "picked") return fail("Only a picked transfer can be dispatched.");
  if (t.cartons?.length) {
    const code = new RegExp(`^${t.number.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}-C\\d+$`);
    if (t.cartons.some((c) => !code.test(c.code))) return fail(`Carton codes look like ${t.number}-C1.`);
    if (new Set(t.cartons.map((c) => c.code)).size !== t.cartons.length) return fail("Two cartons have the same code.");
    if (t.cartons.some((c) => c.lines.every((x) => x.qty <= 0))) return fail("A carton is empty.");
    if (t.cartons.some((c) => c.lines.some((x) => !t.lines.some((l) => l.skuId === x.skuId)))) return fail("A carton holds an item that is not on this transfer.");
    const short = t.lines.find((l) => r3(t.cartons!.reduce((s, c) => s + c.lines.filter((x) => x.skuId === l.skuId).reduce((n, x) => n + x.qty, 0), 0)) !== picked(l));
    if (short) return fail(`Put every picked piece of ${nameOf(short.skuId)} into a carton before dispatch.`);
  }
  const reserved = reservedBy(t, stock);
  const c = { ownerId: t.ownerId, at: ctx.at, by: ctx.user.name, refType: "transfer", refId: t.id };
  const movements: NewMovement[] = [];
  for (const l of t.lines.filter((x) => picked(x) > 0)) {
    const mine = reserved.filter((r) => r.skuId === l.skuId);
    if (r3(mine.reduce((s, r) => s + r.qty, 0)) !== picked(l)) return fail(`The picked pieces of ${nameOf(l.skuId)} are not all held for this transfer.`);
    for (const r of mine) {
      movements.push(transferOut({ ...c, skuId: l.skuId, locationId: t.fromLocationId, qty: r.qty, state: "reserved", ...(r.binId ? { binId: r.binId } : {}), ...(r.lotId ? { lotId: r.lotId } : {}) }));
    }
    movements.push(transferIn({ ...c, skuId: l.skuId, locationId: t.toLocationId, qty: picked(l) }));
  }
  return done(t, ctx, `${ctx.user.name} dispatched ${t.number}.`, { status: "dispatched" }, movements);
}

/** Cancelling a picked transfer puts its reserved pieces back to ready, in the same bins. */
export function cancelTransfer(t: Transfer, ctx: TransferCtx, stock: readonly Movement[]): Step {
  if (!can(ctx.user, "transfer.request") && !can(ctx.user, "transfer.dispatch")) return fail("You cannot cancel a transfer.");
  if (t.status !== "requested" && t.status !== "picked") return fail("A transfer that has been sent cannot be cancelled.");
  const held = t.status === "picked" ? reservedBy(t, stock) : [];
  if (t.status === "picked" && held.length === 0) return fail("Reload and try again.");
  const release = t.status === "picked"
    ? held.flatMap((r) =>
        stateChange({ skuId: r.skuId, locationId: t.fromLocationId, ...(r.binId ? { binId: r.binId } : {}), ...(r.lotId ? { lotId: r.lotId } : {}), ownerId: t.ownerId, at: ctx.at, by: ctx.user.name, refType: "transfer", refId: t.id, from: "reserved", to: "ready", qty: r.qty }),
      )
    : [];
  return done(t, ctx, `${ctx.user.name} cancelled ${t.number}.`, { status: "cancelled" }, release);
}

/* ---------- receive, resolve ---------- */

/** A store manager acts only at the place the transfer goes to. */
export const atOwnPlace = (t: Pick<Transfer, "toLocationId">, user: TransferCtx["user"]) => user.role !== "store" || user.locationId === t.toLocationId;

export type PlaceKind = Location["kind"];
/** Where received pieces land: store to warehouse waits for inspection, everything else is ready. */
export const landingState = (from: PlaceKind, to: PlaceKind): "awaiting-inspection" | "ready" => (from === "store" && to === "warehouse" ? "awaiting-inspection" : "ready");
/** The kinds of a transfer's two places. */
type Places = { from: PlaceKind; to: PlaceKind };

/** `receivedBySku`: pieces counted per SKU; a SKU left out counts as received in full. More than was sent is refused. */
export function receiveTransfer(t: Transfer, receivedBySku: Readonly<Record<string, number>>, ctx: TransferCtx, places: Places): Step {
  if (!can(ctx.user, "transfer.receive")) return fail("You cannot receive a transfer.");
  if (!atOwnPlace(t, ctx.user)) return fail("A store receives only at its own place.");
  if (t.status !== "dispatched") return fail("Only a dispatched transfer can be received.");
  const lines = t.lines.map((l) => ({ ...l, receivedQty: receivedBySku[l.skuId] ?? picked(l) }));
  if (lines.some((l) => !Number.isFinite(l.receivedQty) || l.receivedQty < 0)) return fail("Enter a quantity of zero or more.");
  if (lines.some((l) => l.receivedQty > picked(l))) return fail("Count again");
  const short = lines.some((l) => l.receivedQty < picked(l));
  const landed = landingState(places.from, places.to);
  const movements = lines
    .filter((l) => l.receivedQty > 0)
    .flatMap((l) => stateChange({ skuId: l.skuId, locationId: t.toLocationId, ownerId: t.ownerId, at: ctx.at, by: ctx.user.name, refType: "transfer", refId: t.id, from: "on-the-way", to: landed, qty: l.receivedQty }));
  const missing = totalMissing({ lines });
  return done(
    t,
    ctx,
    short ? `${ctx.user.name} received ${t.number} ${missing} ${missing === 1 ? "piece" : "pieces"} short.` : `${ctx.user.name} received ${t.number}.`,
    { status: short ? "received-short" : "received", lines, receivedAt: ctx.at },
    movements,
  );
}

/** How many of the missing pieces are accounted for, and how many there are. */
export const accountedFor = (t: Pick<Transfer, "lines">, res: readonly ResolutionLine[]) => ({
  done: r3(res.reduce((s, r) => s + r.found + r.claimed + r.writtenOff, 0)),
  of: totalMissing(t),
});

export const COURIER_CLAIM = "courier claim";

/**
 * Every missing piece must be found, claimed from the courier, or written off with a reason.
 * Found goes on-the-way -> where received pieces land (see landingState); claimed and written-off pieces leave on-the-way through an adjustment.
 */
export function resolveTransfer(t: Transfer, res: readonly ResolutionLine[], reason: string, ctx: TransferCtx, places: Places): Step {
  if (!can(ctx.user, "transfer.resolve")) return fail("You cannot resolve a transfer difference.");
  if (!atOwnPlace(t, ctx.user)) return fail("A store resolves only at its own place.");
  if (t.status !== "received-short") return fail("Only a transfer received short has a difference to resolve.");
  const line = (sku: string): ResolutionLine => res.find((r) => r.skuId === sku) ?? { skuId: sku, found: 0, claimed: 0, writtenOff: 0 };
  const parts = t.lines.map((l) => ({ l, r: line(l.skuId) }));
  if (parts.some(({ r }) => [r.found, r.claimed, r.writtenOff].some((n) => !Number.isFinite(n) || n < 0))) return fail("Enter quantities of zero or more.");
  const { done: n, of } = accountedFor(t, parts.map((p) => p.r));
  if (parts.some(({ l, r }) => r3(r.found + r.claimed + r.writtenOff) !== missingQty(l))) {
    return fail(`${n} of ${of} pieces are accounted for. Account for every missing piece.`);
  }
  if (parts.some(({ r }) => r.writtenOff > 0) && reason.trim() === "") return fail("Say why the pieces are written off.");
  const common = { locationId: t.toLocationId, ownerId: t.ownerId, at: ctx.at, by: ctx.user.name, refType: "transfer", refId: t.id };
  const leave = (skuId: string, qty: number, why: string): NewMovement => ({ ...common, skuId, state: "on-the-way", qty: -qty, kind: "adjustment", reason: why });
  const landed = landingState(places.from, places.to);
  const movements = parts.flatMap(({ l, r }) => [
    ...(r.found > 0 ? stateChange({ ...common, skuId: l.skuId, from: "on-the-way", to: landed, qty: r.found }) : []),
    ...(r.claimed > 0 ? [leave(l.skuId, r.claimed, COURIER_CLAIM)] : []),
    ...(r.writtenOff > 0 ? [leave(l.skuId, r.writtenOff, reason.trim())] : []),
  ]);
  const sum = (k: "found" | "claimed" | "writtenOff") => r3(parts.reduce((s, p) => s + p.r[k], 0));
  return done(
    t,
    ctx,
    `${ctx.user.name} resolved the difference: ${sum("found")} found, ${sum("claimed")} claimed from the courier, ${sum("writtenOff")} written off.`,
    { status: "closed", resolution: { lines: parts.map((p) => p.r), ...(reason.trim() ? { reason: reason.trim() } : {}) } },
    movements,
  );
}
