import { z } from "zod";
import { can } from "../access";
import { nextNumber } from "../masters";
import { HistoryEntrySchema, historyEntry, recordFields, type Actor } from "../procurement/requisition";
import { balances, onHand, stateChange, transferIn, transferOut, type Movement, type NewMovement } from "./ledger";

export const TRANSFER_STATUSES = ["requested", "picked", "dispatched", "received", "received-short", "closed", "cancelled"] as const;
export type TransferStatus = (typeof TRANSFER_STATUSES)[number];

export const TransferLineSchema = z.object({
  skuId: z.string().min(1),
  qty: z.number().positive("Enter a quantity above zero"),
  pickedQty: z.number().min(0).optional(),
  receivedQty: z.number().min(0).optional(),
});
export type TransferLine = z.infer<typeof TransferLineSchema>;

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

/** `pickedQty` per SKU; a SKU left out is picked in full. */
export function pickTransfer(t: Transfer, pickedBySku: Readonly<Record<string, number>>, ctx: TransferCtx): Step {
  if (!can(ctx.user, "transfer.dispatch")) return fail("Only the warehouse or the founder can pick a transfer.");
  if (t.status !== "requested") return fail("Only a requested transfer can be picked.");
  const lines = t.lines.map((l) => ({ ...l, pickedQty: pickedBySku[l.skuId] ?? l.qty }));
  const bad = lines.find((l) => !Number.isFinite(l.pickedQty) || l.pickedQty < 0 || l.pickedQty > l.qty);
  if (bad) return fail(`Pick between 0 and ${bad.qty} pieces of ${bad.skuId}.`);
  if (lines.every((l) => l.pickedQty === 0)) return fail("Nothing was picked. Cancel the transfer instead.");
  return done(t, ctx, `${ctx.user.name} picked ${r3(lines.reduce((s, l) => s + l.pickedQty, 0))} pieces.`, { status: "picked", lines });
}

/**
 * Stock leaves the sending place and arrives at the other as on-the-way. Each line is drawn from the owner's ready stock:
 * unbinned first, then bins in code order, one transferOut per source. The ledger refuses it when ready stock is short.
 */
export function dispatchTransfer(t: Transfer, ctx: TransferCtx, stock: readonly Movement[]): Step {
  if (!can(ctx.user, "transfer.dispatch")) return fail("Only the warehouse or the founder can dispatch a transfer.");
  if (t.status !== "picked") return fail("Only a picked transfer can be dispatched.");
  const movements = t.lines
    .filter((l) => picked(l) > 0)
    .flatMap((l) => {
      const c = { skuId: l.skuId, ownerId: t.ownerId, at: ctx.at, by: ctx.user.name, refType: "transfer", refId: t.id };
      const sources = balances(stock, { skuId: l.skuId, locationId: t.fromLocationId, state: "ready", ownerId: t.ownerId })
        .filter((r) => r.qty > 0)
        .sort((x, y) => Number(!!x.binId) - Number(!!y.binId) || (x.binId ?? "").localeCompare(y.binId ?? ""));
      let left = picked(l);
      // Never draw more than the net total ready at the place; bad (negative) rows count against it.
      let budget = availableToSend(stock, l.skuId, t.fromLocationId, t.ownerId);
      const out: NewMovement[] = [];
      for (const r of sources) {
        const take = Math.min(left, r.qty, budget);
        if (take <= 0) break;
        budget = r3(budget - take);
        out.push(transferOut({ ...c, locationId: t.fromLocationId, qty: take, ...(r.binId ? { binId: r.binId } : {}), ...(r.lotId ? { lotId: r.lotId } : {}) }));
        left = r3(left - take);
      }
      // Whatever is not covered goes out unbinned, so the ledger's guard refuses the dispatch.
      if (left > 0) out.push(transferOut({ ...c, locationId: t.fromLocationId, qty: left }));
      return [...out, transferIn({ ...c, locationId: t.toLocationId, qty: picked(l) })];
    });
  return done(t, ctx, `${ctx.user.name} dispatched ${t.number}.`, { status: "dispatched" }, movements);
}

export function cancelTransfer(t: Transfer, ctx: TransferCtx): Step {
  if (!can(ctx.user, "transfer.request") && !can(ctx.user, "transfer.dispatch")) return fail("You cannot cancel a transfer.");
  if (t.status !== "requested" && t.status !== "picked") return fail("A transfer that has been sent cannot be cancelled.");
  return done(t, ctx, `${ctx.user.name} cancelled ${t.number}.`, { status: "cancelled" });
}

/* ---------- receive, resolve ---------- */

/** A store manager acts only at the place the transfer goes to. */
export const atOwnPlace = (t: Pick<Transfer, "toLocationId">, user: TransferCtx["user"]) => user.role !== "store" || user.locationId === t.toLocationId;

/** `receivedBySku`: pieces counted per SKU; a SKU left out counts as received in full. More than was sent is refused. */
export function receiveTransfer(t: Transfer, receivedBySku: Readonly<Record<string, number>>, ctx: TransferCtx): Step {
  if (!can(ctx.user, "transfer.receive")) return fail("You cannot receive a transfer.");
  if (!atOwnPlace(t, ctx.user)) return fail("A store receives only at its own place.");
  if (t.status !== "dispatched") return fail("Only a dispatched transfer can be received.");
  const lines = t.lines.map((l) => ({ ...l, receivedQty: receivedBySku[l.skuId] ?? picked(l) }));
  if (lines.some((l) => !Number.isFinite(l.receivedQty) || l.receivedQty < 0)) return fail("Enter a quantity of zero or more.");
  if (lines.some((l) => l.receivedQty > picked(l))) return fail("Count again");
  const short = lines.some((l) => l.receivedQty < picked(l));
  const movements = lines
    .filter((l) => l.receivedQty > 0)
    .flatMap((l) => stateChange({ skuId: l.skuId, locationId: t.toLocationId, ownerId: t.ownerId, at: ctx.at, by: ctx.user.name, refType: "transfer", refId: t.id, from: "on-the-way", to: "ready", qty: l.receivedQty }));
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
 * Found goes on-the-way -> ready; claimed and written-off pieces leave on-the-way through an adjustment.
 */
export function resolveTransfer(t: Transfer, res: readonly ResolutionLine[], reason: string, ctx: TransferCtx): Step {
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
  const movements = parts.flatMap(({ l, r }) => [
    ...(r.found > 0 ? stateChange({ ...common, skuId: l.skuId, from: "on-the-way", to: "ready", qty: r.found }) : []),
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
