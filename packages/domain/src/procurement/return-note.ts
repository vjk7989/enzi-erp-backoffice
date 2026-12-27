import { z } from "zod";
import { can } from "../access";
import { isRealDate, localToday } from "../dates";
import { advanceMoney } from "../finance/supplier-advance";
import { nextNumber, UOMS, type Material } from "../masters";
import { balances, isMaterialSku, onHand, round3, supplierReturnOut, type Movement, type NewMovement } from "../stock/ledger";
import { lineSkuIds, type ReleaseInput } from "../stock/receipt-stock";
import type { PoLine, PurchaseOrder } from "./purchase-order";
import { stockQtyOf, type Receipt } from "./receipt";
import { HistoryEntrySchema, historyEntry, isoDate, recordFields, type Actor, type Ctx, type Result } from "./requisition";
import { refKey } from "./supplier-invoice";

export const RETURN_TYPES = ["debit-note", "credit-note-request", "goods-return"] as const;
export type ReturnType = (typeof RETURN_TYPES)[number];

export const RETURN_TYPE_LABELS: Record<ReturnType, string> = {
  "debit-note": "Debit note",
  "credit-note-request": "Credit note request",
  "goods-return": "Goods return",
};

const PREFIX: Record<ReturnType, string> = { "debit-note": "DN", "credit-note-request": "CNR", "goods-return": "GRT" };

export const RETURN_STATUSES = ["raised", "sent", "acknowledged", "settled"] as const;
export type ReturnStatus = (typeof RETURN_STATUSES)[number];

export const ReturnLineSchema = z.object({
  /** The order line this comes from, when it is raised from an order or a receipt. */
  poLineId: z.string().optional(),
  materialId: z.string().optional(),
  description: z.string().min(1, "Say what this line is"),
  qty: z.number().positive("Enter a quantity above zero"),
  uom: z.enum(UOMS),
  rate: z.number().min(0),
  taxPct: z.number().min(0).max(100),
});
export type ReturnLine = z.infer<typeof ReturnLineSchema>;

export const ReturnNoteSchema = z.object({
  ...recordFields,
  number: z.string().min(1),
  type: z.enum(RETURN_TYPES),
  supplierId: z.string().min(1),
  poId: z.string().min(1, "Choose the purchase order"),
  receiptId: z.string().optional(),
  /** Only the id: invoices live on their own screens. */
  invoiceId: z.string().optional(),
  lines: z.array(ReturnLineSchema).min(1, "Add at least one line"),
  reason: z.string().trim().min(1, "Say why"),
  currency: z.string().regex(/^[A-Z]{3}$/),
  /** Rate to rupees, 1 for INR. */
  fxRate: z.number().positive(),
  status: z.enum(RETURN_STATUSES),
  raisedOn: isoDate,
  /** When and from where a goods return left us. */
  sent: z.object({ on: isoDate, locationId: z.string().min(1) }).optional(),
  /** The supplier's own credit note against this note, once it has come. */
  supplierCredit: z.object({ ref: z.string().trim().min(1), date: isoDate, amount: z.number().positive() }).optional(),
  /** The invoice this credit is applied to (E13.6). */
  appliedTo: z.string().optional(),
  history: z.array(HistoryEntrySchema),
});
export type ReturnNote = z.infer<typeof ReturnNoteSchema>;

export const nextReturnNumber = (type: ReturnType, existing: readonly string[]) => nextNumber(PREFIX[type], existing);

/* ---------- amounts ---------- */

const r2 = (n: number) => Math.round(n * 100) / 100;

export const returnLineSubtotal = (l: Pick<ReturnLine, "qty" | "rate">) => r2(l.qty * l.rate);
export const returnLineTax = (l: Pick<ReturnLine, "qty" | "rate" | "taxPct">) => r2((returnLineSubtotal(l) * l.taxPct) / 100);

/** Quantity times rate, plus tax; `totalInr` uses the note's own rate. */
export function returnTotals(n: Pick<ReturnNote, "lines" | "fxRate">) {
  const subtotal = r2(n.lines.reduce((s, l) => s + returnLineSubtotal(l), 0));
  const tax = r2(n.lines.reduce((s, l) => s + returnLineTax(l), 0));
  const total = r2(subtotal + tax);
  return { subtotal, tax, total, totalInr: Math.round(total * n.fxRate) };
}

/* ---------- limits and prefill ---------- */

type Others = readonly Pick<ReturnNote, "id" | "type" | "lines">[];

/** A shortfall is claimed once, by a debit note or a credit note request; a goods return is counted on its own. */
const sameClaim = (a: ReturnType, b: ReturnType) => (a === "goods-return" ? b === "goods-return" : b !== "goods-return");

const claimed = (others: Others, type: ReturnType, poLineId: string, selfId?: string) =>
  others
    .filter((o) => sameClaim(o.type, type) && o.id !== selfId)
    .reduce((s, o) => s + o.lines.filter((l) => l.poLineId === poLineId).reduce((q, l) => q + l.qty, 0), 0);

/**
 * How much of an order line a note of this type can still cover.
 * Debit notes and credit note requests cover the shortfall (ordered minus received). A goods return covers what arrived
 * (the receipt's quantity when raised from a receipt). Quantities already on other notes that cover the same thing (a debit note and a credit note request share the shortfall) are taken off.
 */
export function availableQty(
  type: ReturnType,
  line: Pick<PoLine, "id" | "qty" | "receivedQty">,
  receipt: Pick<Receipt, "lines"> | undefined,
  others: Others,
  selfId?: string,
): number {
  const base =
    type === "goods-return"
      ? receipt
        ? receipt.lines.filter((l) => l.poLineId === line.id).reduce((s, l) => s + l.qty, 0)
        : line.receivedQty
      : Math.max(0, line.qty - line.receivedQty);
  return Math.max(0, r2(base - claimed(others, type, line.id, selfId)));
}

/** The debit-note line for a late-delivery penalty: one piece at the penalty amount, no tax (demo, until the adviser confirms). */
export function penaltyLine(amount: number, days: number): ReturnLine {
  return { description: `Late delivery penalty: ${days} ${days === 1 ? "day" : "days"}`, qty: 1, uom: "pcs", rate: amount, taxPct: 0 };
}

/** Lines to start from, one per order line that still has something to cover; a shortfall needs some goods in first. */
export function prefillLines(
  type: ReturnType,
  po: Pick<PurchaseOrder, "lines">,
  receipt: Pick<Receipt, "lines"> | undefined,
  others: Others,
  describe: (materialId: string) => string,
): ReturnLine[] {
  return po.lines
    .filter((l) => type === "goods-return" || l.receivedQty > 0)
    .map((l) => ({ l, qty: availableQty(type, l, receipt, others) }))
    .filter(({ qty }) => qty > 0)
    .map(({ l, qty }) => ({ poLineId: l.id, materialId: l.materialId, description: describe(l.materialId), qty, uom: l.uom, rate: l.rate, taxPct: l.taxPct }));
}

/** Sentences for every line that asks for more than the order or receipt allows; empty when it is fine. */
export function returnProblems(
  note: Pick<ReturnNote, "id" | "type" | "lines">,
  po: Pick<PurchaseOrder, "lines">,
  receipt: Pick<Receipt, "lines"> | undefined,
  others: Others,
): string[] {
  const out: string[] = [];
  for (const l of note.lines) {
    if (!l.poLineId) continue;
    const poLine = po.lines.find((p) => p.id === l.poLineId);
    if (!poLine) {
      out.push(`${l.description} is not on this purchase order.`);
      continue;
    }
    const max = availableQty(note.type, poLine, receipt, others, note.id);
    if (l.qty > max) {
      out.push(
        max === 0
          ? `Nothing is left to cover on ${l.description}.`
          : `${l.description}: at most ${max} ${l.uom} can be ${note.type === "goods-return" ? "returned" : "claimed"}, not ${l.qty}.`,
      );
    }
  }
  return out;
}

/* ---------- who and what next ---------- */

/** Who may raise a note, from the access matrix. */
export const canRaiseReturn = (user: Pick<Actor, "role"> | null | undefined) => can(user, "return.raise");
/** Who may acknowledge and settle one. */
export const canSettleReturn = (user: Pick<Actor, "role"> | null | undefined) => can(user, "return.settle");

export const raisedHistory = (ctx: Ctx, n: Pick<ReturnNote, "type" | "number">) =>
  historyEntry(ctx, `${ctx.user.name} raised ${RETURN_TYPE_LABELS[n.type].toLowerCase()} ${n.number}.`);

type Patch = Pick<ReturnNote, "status" | "history">;

/* ---------- order unit and stock unit (E40.3) ---------- */

type Received = readonly Pick<Receipt, "id" | "status" | "lines">[];

/** Stock units per order unit over the given receipt lines of one order line; old lines without `stock` count as they are (R5). */
function perUnitOf(poLineId: string, lines: Receipt["lines"]): number {
  const mine = lines.filter((l) => l.poLineId === poLineId);
  const qty = mine.reduce((s, l) => s + l.qty, 0);
  return qty > 0 ? mine.reduce((s, l) => s + stockQtyOf(l), 0) / qty : 1;
}

/** An order-unit quantity as the ledger counts it; untouched when nothing was converted. */
const toStock = (qty: number, perUnit: number) => (perUnit === 1 ? qty : round3(qty * perUnit));

/**
 * Order quantities have 2 decimals and stock has 3, so on a converted line a difference of up to half a hundredth of the
 * order unit (plus the 0.001 stock is rounded to) is rounding, not goods: it is neither taken, refused, missed nor offered again.
 * 0 when nothing was converted.
 */
const roundingGap = (perUnit: number) => (perUnit === 1 ? 0 : round3(round3(0.005 * perUnit) + 0.001));

/** Stock units per order unit for one order line, from its posted receipts (the note's own receipt when it has one); 1 when nothing was converted. */
export function stockPerUnit(poLineId: string, receipts: Received, receiptId?: string): number {
  return perUnitOf(
    poLineId,
    receipts.filter((r) => r.status === "posted" && (!receiptId || r.id === receiptId)).flatMap((r) => r.lines),
  );
}

/** What one note line takes out of stock, and in which unit. */
export function lineInStock(line: Pick<ReturnLine, "poLineId" | "qty" | "uom">, receipts: Received, receiptId?: string): { qty: number; uom: ReturnLine["uom"]; perUnit: number } {
  const perUnit = line.poLineId ? stockPerUnit(line.poLineId, receipts, receiptId) : 1;
  const converted = receipts
    .filter((r) => r.status === "posted" && (!receiptId || r.id === receiptId))
    .flatMap((r) => r.lines)
    .find((l) => l.poLineId === line.poLineId && l.stock);
  return { qty: toStock(line.qty, perUnit), uom: converted?.stock?.uom ?? line.uom, perUnit };
}

/* ---------- rejected goods ---------- */

type Covering = readonly Pick<ReturnNote, "id" | "type" | "status" | "receiptId" | "lines">[];

/**
 * What one receipt or transfer brought in that is rejected (or, asked for, held) and still here, per place, owner, SKU and roll,
 * with the defect types named on it. The document's own balance in that state (putaway moves do not change it), less what returns for this receipt have taken out,
 * and never more than the place really holds rejected.
 */
export function rejectedStock(
  source: ReleaseInput["source"],
  movements: readonly Movement[],
  others: Covering = [],
  state: "rejected" | "held" = "rejected",
): { skuId: string; lotId?: string; locationId: string; ownerId: string; qty: number; defectTypeIds: string[] }[] {
  const mine = movements.filter((m) => m.refType === source.type && m.refId === source.id);
  const noteIds = new Set(others.filter((o) => source.type === "receipt" && o.receiptId === source.id).map((o) => o.id));
  const sent = movements.filter((m) => m.kind === "supplier-return" && m.state === state && !!m.refId && noteIds.has(m.refId));
  return balances(mine, { state }).flatMap((b) => {
    const at = { skuId: b.skuId, locationId: b.locationId, ownerId: b.ownerId, ...(b.lotId ? { lotId: b.lotId } : {}) };
    // `sent` rows are negative
    const gone = onHand(sent, at);
    const qty = round3(Math.min(b.qty + gone, onHand(movements, { ...at, state })));
    if (qty <= 0) return [];
    const defectTypeIds = mine.flatMap((m) =>
      m.state === state && m.qty > 0 && m.skuId === b.skuId && (m.lotId ?? undefined) === b.lotId && m.defectTypeId ? [m.defectTypeId] : [],
    );
    return [{ skuId: b.skuId, ...(b.lotId ? { lotId: b.lotId } : {}), locationId: b.locationId, ownerId: b.ownerId, qty, defectTypeIds }];
  });
}

/**
 * Pieces or metres of each order line that are rejected and still here from this receipt, less what open goods returns already cover (R9).
 * Answered in the order's unit: a converted line to 2 decimals and never above what a return may still claim.
 */
export function rejectedLines(
  receipt: Pick<Receipt, "id" | "lines">,
  movements: readonly Movement[],
  materials: readonly Pick<Material, "id" | "name" | "kind" | "styleCode" | "colourCode">[],
  others: Covering,
): { poLineId: string; qty: number }[] {
  const pool = new Map<string, number>();
  for (const r of rejectedStock({ type: "receipt", id: receipt.id }, movements, others)) pool.set(r.skuId, round3((pool.get(r.skuId) ?? 0) + r.qty));
  // The SKUs each order line brought in; lines of one item share the pool.
  const skusOf = new Map<string, string[]>();
  for (const line of receipt.lines) {
    const material = materials.find((m) => m.id === line.materialId);
    const skuIds = material?.kind === "garment" ? lineSkuIds(line, material) : [line.materialId];
    skusOf.set(line.poLineId, [...new Set([...(skusOf.get(line.poLineId) ?? []), ...skuIds])]);
  }
  /** Takes up to `want` (order unit) of an order line's SKUs out of the pool and says how much it got, in the order unit. */
  const take = (poLineId: string, want: number) => {
    const perUnit = perUnitOf(poLineId, receipt.lines);
    const wanted = toStock(want, perUnit);
    let need = wanted;
    for (const skuId of skusOf.get(poLineId) ?? []) {
      const n = Math.min(need, pool.get(skuId) ?? 0);
      pool.set(skuId, round3((pool.get(skuId) ?? 0) - n));
      need = round3(need - n);
    }
    const got = round3(wanted - need);
    const gap = roundingGap(perUnit);
    if (got <= gap) return 0;
    if (perUnit === 1) return got;
    return need <= gap ? want : Math.min(want, r2(got / perUnit));
  };
  // A return whose stock has left is already off the pool; only one still to be sent covers pieces that are here.
  const left = new Set(movements.filter((m) => m.kind === "supplier-return").map((m) => m.refId));
  const unsent = others.filter((o) => o.type === "goods-return" && o.status === "raised" && !left.has(o.id) && (!o.receiptId || o.receiptId === receipt.id));
  for (const l of unsent.flatMap((o) => o.lines)) if (l.poLineId) take(l.poLineId, l.qty);
  return [...skusOf.keys()].flatMap((poLineId) => {
    // no more than a goods return from this receipt may still claim
    const qty = take(poLineId, availableQty("goods-return", { id: poLineId, qty: 0, receivedQty: 0 }, receipt, others));
    return qty > 0 ? [{ poLineId, qty }] : [];
  });
}

/* ---------- sending goods back ---------- */

/** The states goods may be sent back from, in the order they are offered. */
const SEND_STATES = ["rejected", "held", "ready"] as const;

/** One stock row that may leave: one SKU, state, bin and roll at one place. */
export type SendRow = { skuId: string; state: (typeof SEND_STATES)[number]; binId?: string; lotId?: string | null; have: number; qty: number };

/**
 * Rows the user can pick from, prefilled up to the quantity raised.
 * Order: rejected, held, ready; then no bin before a bin; then SKU, bin, roll by name.
 * Each note line is filled in turn: min(still needed, have) from each row. `skuIdsByLine` follows the note's lines.
 * Rows are in the stock unit; `receipts` (the order's) say how much stock each line's quantity is.
 * A note for a receipt first takes what that receipt brought in and is rejected still (`others`: the notes already raised),
 * so another size or roll rejected at the same place is not sent in its stead.
 */
export function sendRows(
  note: Pick<ReturnNote, "lines" | "receiptId">,
  skuIdsByLine: readonly (readonly string[])[],
  ledger: Parameters<typeof balances>[0],
  locationId: string,
  ownerId: string,
  others: Covering = [],
  receipts: Received = [],
): SendRow[] {
  const skuIds = new Set(skuIdsByLine.flat());
  const rows: SendRow[] = balances(ledger, { locationId, ownerId })
    .flatMap((r) => {
      const state = SEND_STATES.find((s) => s === r.state);
      if (!state || r.qty <= 0 || !skuIds.has(r.skuId)) return [];
      return [{ skuId: r.skuId, state, ...(r.binId !== undefined ? { binId: r.binId } : {}), ...(r.lotId ? { lotId: r.lotId } : {}), have: r.qty, qty: 0 }];
    })
    .sort(
      (a, b) =>
        SEND_STATES.indexOf(a.state) - SEND_STATES.indexOf(b.state) ||
        Number(!!a.binId) - Number(!!b.binId) ||
        a.skuId.localeCompare(b.skuId) ||
        (a.binId ?? "").localeCompare(b.binId ?? "") ||
        (a.lotId ?? "").localeCompare(b.lotId ?? ""),
    );
  /** What is still to be taken of the receipt's own rejects, per SKU and roll. */
  const mine = new Map<string, number>();
  const key = (r: { skuId: string; lotId?: string | null }) => `${r.skuId}|${r.lotId ?? ""}`;
  if (note.receiptId) {
    // only what lies here and belongs to this owner: elsewhere the same goods may be another receipt's
    for (const r of rejectedStock({ type: "receipt", id: note.receiptId }, ledger as readonly Movement[], others)) {
      if (r.locationId === locationId && r.ownerId === ownerId) mine.set(key(r), round3((mine.get(key(r)) ?? 0) + r.qty));
    }
  }
  note.lines.forEach((line, i) => {
    const { qty, perUnit } = lineInStock(line, receipts, note.receiptId);
    const gap = roundingGap(perUnit);
    let need = qty;
    const ofLine = rows.filter((row) => skuIdsByLine[i]?.includes(row.skuId));
    const fill = (row: SendRow, max: number) => {
      let take = Math.max(0, Math.min(need, round3(row.have - row.qty), max));
      // a rounding sliver goes with its rejected row, and is never made up from the next row
      const rejected = row.state === "rejected" && take > 0;
      const rest = round3(row.have - row.qty - take);
      if (rejected && rest <= gap) take = round3(take + rest);
      row.qty = round3(row.qty + take);
      need = round3(need - take);
      if (take > 0 && need <= gap) need = 0;
      return take;
    };
    for (const row of ofLine.filter((r) => r.state === "rejected")) mine.set(key(row), round3((mine.get(key(row)) ?? 0) - fill(row, mine.get(key(row)) ?? 0)));
    for (const row of ofLine) fill(row, Infinity);
  });
  return rows;
}

/**
 * Checks and builds the send; writes nothing. Each line's quantity becomes what is sent, filling the first line first when
 * two lines share a SKU, and lines with nothing sent drop off. Rates and tax do not change.
 * `rows` are in the stock unit and the note stays in the order's unit: a line sent in full keeps its exact quantity,
 * a part-sent converted line goes back to 2 decimals, never above what was raised.
 */
export function sendReturn(
  note: Pick<ReturnNote, "id" | "number" | "type" | "status" | "lines" | "history" | "receiptId">,
  rows: readonly SendRow[],
  i: { ownerId: string; locationId: string; skuIdsByLine: readonly (readonly string[])[]; receipts?: Received },
  ctx: Ctx,
): Result<{ patch: Pick<ReturnNote, "status" | "lines" | "sent" | "history">; movements: NewMovement[] }> {
  const fail = (error: string) => ({ ok: false as const, error });
  if (!canRaiseReturn(ctx.user)) return fail("You cannot send goods back to a supplier.");
  if (note.type !== "goods-return") return fail("Only a goods return is sent back.");
  if (note.status !== "raised") return fail(`${note.number} has already been sent.`);
  const unnamed = note.lines.find((l) => !l.materialId);
  if (unnamed) return fail(`${unnamed.description} has no item, so it cannot leave stock.`);
  if (rows.some((r) => !SEND_STATES.includes(r.state))) return fail("Only rejected, held or ready stock can be sent back.");
  const bad = rows.find((r) => !Number.isFinite(r.qty) || r.qty < 0 || r.qty > r.have);
  if (bad) return fail(`${bad.skuId}: send between 0 and ${bad.have}.`);
  const part = rows.find((r) => !isMaterialSku(r.skuId) && !Number.isInteger(r.qty));
  if (part) return fail(`${part.skuId}: send whole pieces.`);
  const picked = rows.map((r) => ({ ...r, qty: round3(r.qty) })).filter((r) => r.qty > 0);

  const left = new Map<string, number>();
  for (const r of picked) left.set(r.skuId, round3((left.get(r.skuId) ?? 0) + r.qty));
  const inStock = note.lines.map((line) => lineInStock(line, i.receipts ?? [], note.receiptId));
  const sentLines = note.lines.map((line, index) => {
    const { qty: wanted, perUnit } = inStock[index]!;
    let need = wanted;
    for (const skuId of i.skuIdsByLine[index] ?? []) {
      const take = Math.min(need, left.get(skuId) ?? 0);
      left.set(skuId, round3((left.get(skuId) ?? 0) - take));
      need = round3(need - take);
    }
    if (perUnit === 1) return { ...line, qty: round3(line.qty - need) };
    const inFull = need === 0 || (need < wanted && need <= roundingGap(perUnit));
    return { ...line, qty: inFull ? line.qty : Math.min(line.qty, r2((wanted - need) / perUnit)) };
  });
  // each line of a SKU may be off by its own rounding
  const gapOf = (skuId: string) => inStock.reduce((s, l, index) => (i.skuIdsByLine[index]?.includes(skuId) ? s + roundingGap(l.perUnit) : s), 0);
  const over = [...left].find(([skuId, qty]) => qty > round3(gapOf(skuId)));
  if (over) {
    // a converted line's excess is in the stock unit, not the note's, so it is named
    const converted = inStock.find((s, index) => s.perUnit !== 1 && i.skuIdsByLine[index]?.includes(over[0]));
    return fail(`${over[0]}: that is ${over[1]}${converted ? ` ${converted.uom}` : ""} more than ${note.number} returns.`);
  }
  const lines = sentLines.filter((l) => l.qty > 0);
  if (lines.length === 0) return fail("Enter at least one quantity to send.");

  const raised = round3(note.lines.reduce((s, l) => s + l.qty, 0));
  const sent = round3(lines.reduce((s, l) => s + l.qty, 0));
  const text = `${ctx.user.name} sent ${note.number} back to the supplier.${sent < raised ? ` ${raised} raised, ${sent} sent.` : ""}`;
  return {
    ok: true,
    patch: {
      patch: {
        status: "sent",
        lines,
        sent: { on: localToday(new Date(ctx.at)), locationId: i.locationId },
        history: [...note.history, historyEntry(ctx, text)],
      },
      movements: picked.map((r) =>
        supplierReturnOut({
          skuId: r.skuId,
          state: r.state,
          ...(r.binId !== undefined ? { binId: r.binId } : {}),
          ...(r.lotId ? { lotId: r.lotId } : {}),
          qty: r.qty,
          locationId: i.locationId,
          ownerId: i.ownerId,
          at: ctx.at,
          by: ctx.user.name,
          refType: "return-note",
          refId: note.id,
        }),
      ),
    },
  };
}

/** A goods return is acknowledged only once it has been sent; the other notes from raised. */
export function acknowledgeReturn(n: Pick<ReturnNote, "status" | "history"> & { type?: ReturnType }, ctx: Ctx): Result<Patch> {
  if (!canSettleReturn(ctx.user)) return { ok: false, error: "Only sourcing, finance or the founder can do that." };
  if (n.type === "goods-return") {
    if (n.status !== "sent") {
      return { ok: false, error: n.status === "raised" ? "Send the goods back before the supplier can acknowledge them." : "Only a sent goods return can be acknowledged." };
    }
  } else if (n.status !== "raised") return { ok: false, error: "Only a raised note can be acknowledged." };
  return { ok: true, patch: { status: "acknowledged", history: [...n.history, historyEntry(ctx, `${ctx.user.name} recorded that the supplier acknowledged it.`)] } };
}

export function settleReturn(n: Pick<ReturnNote, "status" | "history">, ctx: Ctx): Result<Patch> {
  if (!canSettleReturn(ctx.user)) return { ok: false, error: "Only sourcing, finance or the founder can do that." };
  if (n.status !== "acknowledged") return { ok: false, error: "The supplier has to acknowledge it before it can be settled." };
  return { ok: true, patch: { status: "settled", history: [...n.history, historyEntry(ctx, `${ctx.user.name} marked it as settled.`)] } };
}

type CreditPatch = Pick<ReturnNote, "status" | "history" | "supplierCredit">;
type CreditNote = Pick<ReturnNote, "id" | "number" | "type" | "status" | "supplierId" | "currency" | "lines" | "fxRate" | "history" | "supplierCredit">;

/** Records the supplier's own credit note on our note; the amounts must agree to the paisa. */
export function recordSupplierCredit(
  note: CreditNote,
  input: { ref: string; date: string; amount: number },
  allNotes: readonly Pick<ReturnNote, "id" | "supplierId" | "supplierCredit">[],
  ctx: Ctx,
): Result<CreditPatch> {
  const fail = (error: string) => ({ ok: false as const, error });
  if (!canSettleReturn(ctx.user)) return fail("You cannot record the supplier's credit note.");
  if (note.type === "goods-return") return fail("A goods return is not settled by a credit note here.");
  if (note.status === "settled") return fail(`${note.number} is settled; nothing is left to credit.`);
  if (note.supplierCredit) return fail(`${note.number} already has the supplier's credit note ${note.supplierCredit.ref}.`);
  const ref = input.ref.trim();
  if (!ref) return fail("Enter the number on the supplier's credit note.");
  const key = refKey(ref);
  if (allNotes.some((o) => o.id !== note.id && o.supplierId === note.supplierId && o.supplierCredit && refKey(o.supplierCredit.ref) === key)) {
    return fail("This supplier credit note number is already recorded.");
  }
  if (!isRealDate(input.date) || input.date > localToday()) return fail("The credit note date cannot be after today.");
  const { total } = returnTotals(note);
  if (Math.round(input.amount * 100) !== Math.round(total * 100)) {
    return fail(`${ref} is for ${advanceMoney(input.amount, note.currency)}; ${note.number} asks for ${advanceMoney(total, note.currency)}. Record it only when the amounts agree.`);
  }
  return {
    ok: true,
    patch: {
      supplierCredit: { ref, date: input.date, amount: input.amount },
      status: "acknowledged",
      history: [...note.history, historyEntry(ctx, `${ctx.user.name} recorded the supplier's credit note ${ref} for ${advanceMoney(input.amount, note.currency)}.`)],
    },
  };
}

/** Raised or acknowledged notes of this supplier and currency with no supplier credit yet: equal totals first, then the oldest. */
export function proposeNotes<N extends Pick<ReturnNote, "supplierId" | "currency" | "status" | "raisedOn" | "type" | "lines" | "fxRate" | "supplierCredit">>(
  supplierId: string,
  currency: string,
  amount: number,
  notes: readonly N[],
): N[] {
  const cents = (n: N) => Math.round(returnTotals(n).total * 100);
  const want = Math.round(amount * 100);
  return notes
    .filter((n) => n.supplierId === supplierId && n.currency === currency && n.type !== "goods-return" && n.status !== "settled" && !n.supplierCredit)
    .sort((a, b) => Number(cents(b) === want) - Number(cents(a) === want) || a.raisedOn.localeCompare(b.raisedOn));
}
