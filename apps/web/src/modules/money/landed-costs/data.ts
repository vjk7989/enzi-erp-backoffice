import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import seed from "@/src/data/seed/money/landed-costs.json";

import { localToday } from "@enzi/domain/dates";
import type { Material } from "@enzi/domain";
import { allocate, LandedCostSchema, postLandedCostRecord, type LandedCharge, type LandedCost, type LandedCostAllocation, type ReceiptLine as LcLine } from "@enzi/domain/finance/landed-cost";
import { customsPairs, postCustomsTransfer } from "@enzi/domain/finance/intercompany";
import { conversionCostEvents } from "@enzi/domain/finance/post-conversion";
import { openSales } from "@enzi/domain/finance/posted-events";
import type { Conversion } from "@enzi/domain/stock/conversion";
import { findBySource, sourceKey, type Journal } from "@enzi/domain/finance/journal";
import { allocateUnits, convertUnits, rateOn, toMinor, type RateRow } from "@enzi/domain/finance/money";
import { postLandedCost, splitLanded, type LandedSplit } from "@enzi/domain/finance/post-buying";
import { dayOf, quantityEvents, type StockPosting } from "@enzi/domain/finance/post-stock";
import { averageCosts, stockValue, type CostEvent, type SkuCost } from "@enzi/domain/finance/valuation";
import type { Book } from "@enzi/domain/finance/books";
import type { Ctx, Result } from "@enzi/domain/procurement/requisition";
import { netRate, round2, type PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import { stockQtyOf, type Receipt } from "@enzi/domain/procurement/receipt";
import type { Style } from "@enzi/domain/product/style";
import { lineSkuIds } from "@enzi/domain/stock/receipt-stock";
import { isMaterialSku, type Movement } from "@enzi/domain/stock/ledger";

import { bookRepo, journalRepo, postJournals } from "../data";
import { materialRepo } from "../../buying/materials/data";
import { poRepo } from "../../buying/purchase-orders/data";
import { receiptRepo } from "../../buying/receipts/data";
import { fxRepo } from "../../buying/masters";
import { conversionRepo } from "../../stock/conversions/data";
import { ledgerRepo } from "../../stock/ledger/data";
import { styleRepo } from "../../stock/styles/data";

export const landedCostRepo = createLocalRepository<LandedCost>({
  name: "money-landed-costs",
  schema: LandedCostSchema,
  seed: seed as unknown as Omit<LandedCost, "createdAt" | "updatedAt">[],
  version: 1,
});
export const landedCostHooks = createEntityHooks("money-landed-costs", landedCostRepo);

const ALL = { pageSize: 10_000 } as const;
export const GL_INVENTORY = ["1300", "1310", "1320"] as const;

/** The receipt's lines the way landed cost allocates them: value in the PO currency, weight, and the SKUs (garments by size, other goods by material). */
export function landedLines(receipt: Receipt, po: PurchaseOrder, materials: ValuationInputs["materials"], weights: Readonly<Record<string, number>>): LcLine[] {
  const out: LcLine[] = [];
  for (const l of receipt.lines) {
    if (l.qty <= 0) continue;
    const m = materials.find((x) => x.id === l.materialId);
    const poLine = po.lines.find((x) => x.id === l.poLineId);
    const ids = m?.kind === "garment" ? lineSkuIds(l, m) : [l.materialId];
    const skus = m?.kind === "garment" ? ids.map((skuId, i) => ({ skuId, qty: l.sizes![i]!.qty })) : [{ skuId: l.materialId, qty: stockQtyOf(l) }];
    out.push({
      lineId: l.poLineId,
      valueMinor: poLine ? toMinor(round2(l.qty * netRate(poLine)), po.currency) : 0,
      ...(weights[l.poLineId] !== undefined ? { weightKg: weights[l.poLineId] } : {}),
      skus,
    });
  }
  return out;
}

/** Live allocation for a landed cost being written; one sentence when it cannot be allocated. */
export function allocation(receipt: Receipt, po: PurchaseOrder, materials: readonly Material[], charges: readonly LandedCharge[], weights: Readonly<Record<string, number>>): Result<LandedCostAllocation> {
  return allocate(landedLines(receipt, po, materials, weights), charges);
}

/** The calendar day a landed cost was posted, from its last history entry. */
export const postedOn = (lc: Pick<LandedCost, "history">): string => localToday(new Date(lc.history[lc.history.length - 1]!.at));

export type CustomsTransfer = { tid: string; label: string; date: string; result: StockPosting };

export type ValuationInputs = {
  receipts: readonly Receipt[];
  pos: readonly PurchaseOrder[];
  materials: readonly Pick<Material, "id" | "name" | "kind" | "styleCode" | "colourCode">[];
  landedCosts: readonly LandedCost[];
  rates: readonly RateRow[];
  books: readonly Book[];
  styles: readonly Style[];
  movements: readonly Movement[];
  journals: readonly Journal[];
  conversions?: readonly Conversion[];
};

/**
 * Cost events, in each book's currency: one receipt event per SKU for every posted receipt (quantity x PO net rate, converted at the
 * receipt-date rate), and one landed event per SKU and charge share of every posted landed cost, in the paying company's book.
 * Import IGST is not cost. A receipt or landed cost that cannot be converted is left out and named in `problems`.
 * Then one transfer-in into co-in per customs transfer, oldest first, and last the conversions. `customs` is the posting of each
 * transfer, for posting to add as sources. Posting and stock value both use this builder.
 * `left` is what went out of or came back into stock; only `purchaseAverages` passes none.
 */
export function costEvents(i: ValuationInputs, left: readonly CostEvent[] = quantityEvents(i.movements)): { events: CostEvent[]; problems: string[]; customs: CustomsTransfer[] } {
  // present from the start, so customs transfers and conversions are costed on what is held
  const events: CostEvent[] = [...left];
  const problems: string[] = [];
  let seq = 0;
  const bookOf = (companyId: string) => i.books.find((b) => b.companyId === companyId);
  for (const rc of i.receipts) {
    const po = i.pos.find((p) => p.id === rc.poId);
    const book = po && bookOf(po.companyId);
    if (rc.status !== "posted" || !po || !book) continue;
    const r = rateOn(i.rates, po.currency, book.currency, rc.receivedOn);
    if (r === undefined) {
      problems.push(`${rc.number}: add the ${po.currency}→${book.currency} rate for ${rc.receivedOn}.`);
      continue;
    }
    for (const l of landedLines(rc, po, i.materials, {})) {
      // a garment line without sizes, or without a linked style, has nothing to cost
      if (l.skus.length === 0) continue;
      const booked = convertUnits(l.valueMinor, r);
      const parts = l.skus.length === 1 ? [booked] : allocateUnits(l.skus.map((s) => s.qty), booked);
      l.skus.forEach((s, k) => events.push({ companyId: po.companyId, skuId: s.skuId, date: rc.receivedOn, seq: seq++, kind: "receipt", qty: s.qty, valueMinor: parts[k]! }));
    }
  }
  for (const lc of i.landedCosts) {
    const rc = i.receipts.find((x) => x.id === lc.receiptId);
    const po = rc && i.pos.find((p) => p.id === rc.poId);
    if (lc.status !== "posted" || !rc || !po) continue;
    const date = postedOn(lc);
    const lines = landedLines(rc, po, i.materials, lc.lineWeights);
    for (const payer of new Set(lc.charges.map((c) => c.payerCompanyId))) {
      const book = bookOf(payer);
      const a = allocate(lines, lc.charges.filter((c) => c.payerCompanyId === payer));
      if (!book || !a.ok) {
        problems.push(`${lc.number}: ${a.ok ? `there is no book for ${payer}` : a.error}`);
        continue;
      }
      for (const line of a.patch.lines) {
        for (const sku of line.skus) {
          for (const sh of sku.shares) {
            const r = rateOn(i.rates, sh.currency, book.currency, date);
            if (r === undefined) {
              problems.push(`${lc.number}: add the ${sh.currency}→${book.currency} rate for ${date}.`);
              continue;
            }
            events.push({ companyId: payer, skuId: sku.skuId, date, seq: 300_000 + seq++, kind: "landed", valueMinor: convertUnits(sh.amount, r) });
          }
        }
      }
    }
  }
  const customs: CustomsTransfer[] = [];
  for (const { pair, step } of customsPairs(i.movements)) {
    const [out, into] = pair;
    const result = postCustomsTransfer(pair, events, i.books, i.rates, step);
    customs.push({ tid: `${out.refId}:${step}`, label: `Customs transfer ${out.refId} ${step}`, date: dayOf(out.at), result });
    // A posted entry is never restated (ADR-059), so the cost in India follows what was really posted.
    const key = sourceKey("customs-transfer-in", out.refId!, step);
    const booked = i.journals.find((j) => j.source !== "manual" && j.source?.key === key) ?? ("drafts" in result ? result.drafts.find((d) => d.companyId === "co-in") : undefined);
    if (booked) events.push({ companyId: "co-in", kind: "transferIn", skuId: into.skuId, date: dayOf(into.at), seq: seq++, qty: into.qty, valueMinor: booked.lines.reduce((n, l) => n + l.debit, 0) });
  }
  // After the transfers, so an input that came through customs has its cost.
  events.push(...conversionCostEvents(i.conversions ?? [], events, i.styles));
  return { events, problems, customs };
}

/** Rows that take stock away or bring it back; the rest only move it about or bring it in. */
const GATED: readonly Movement["kind"][] = ["sale", "sale-return", "adjustment", "count-correction", "conversion", "supplier-return", "owner-change"];

/** The key of the journal posting writes for this row (less any book step); undefined when the row posts nothing of its own. Sales are answered by `openSales`. */
function movementKey(m: Movement, steps: ReadonlyMap<object, string>): string | undefined {
  const id = m.refId;
  if (id === undefined) return undefined;
  if (m.kind === "sale-return" && (m.refType === "customer-return" || m.refType === "business-return")) return sourceKey("cogs-return", id, m.ownerId);
  if (m.kind === "adjustment" && m.refType === "adjustment") return sourceKey("stock-adjustment", id, m.ownerId);
  if (m.kind === "count-correction" && m.refType === "count") return sourceKey("stock-count", id, m.ownerId);
  if (m.kind === "conversion") return sourceKey("stock-conversion", id);
  if (m.kind === "supplier-return") return sourceKey("debit-note", id);
  const step = steps.get(m);
  return step === undefined ? undefined : sourceKey("customs-transfer", id, step);
}

type LandedShares = {
  split: (payerCompanyId: string, chargeIndex: number, amountInBook: number) => LandedSplit;
  pieces: (payerCompanyId: string) => { gone: number; total: number };
};

/**
 * How a landed cost posted on `date` divides between stock still held and pieces already gone (rule R8), for `postLandedCost`.
 * A sale, loss or return of that day counts only when it is already in the books; arrivals count on their day.
 * `pieces` is how many of the pieces costed into a payer's book are gone.
 */
export function landedSplit(i: ValuationInputs, events: readonly CostEvent[], lc: Pick<LandedCost, "receiptId" | "charges" | "lineWeights">, date: string): LandedShares | { refusal: string } {
  const rc = i.receipts.find((x) => x.id === lc.receiptId);
  const po = rc && i.pos.find((p) => p.id === rc.poId);
  if (!rc || !po) return { refusal: "The receipt for this landed cost no longer exists." };
  const lines = landedLines(rc, po, i.materials, lc.lineWeights);
  const alloc = allocate(lines, lc.charges);
  if (!alloc.ok) return { refusal: alloc.error };

  const steps = new Map<object, string>(customsPairs(i.movements).map(({ pair, step }) => [pair[0], step]));
  const keys = i.journals.flatMap((j) => (j.source === "manual" || !j.source?.key ? [] : [j.source.key]));
  const posted = (key: string) => keys.some((k) => k === key || k.startsWith(`${key}:`));
  const unbooked = new Set(openSales(i.movements, i.journals).flatMap((s) => s.rows));
  const counts = (m: Movement) => {
    const day = dayOf(m.at);
    const arrival = !GATED.includes(m.kind) || (m.qty > 0 && (m.kind === "owner-change" || m.kind === "conversion"));
    if (day !== date || arrival) return day <= date;
    if (m.kind === "sale") return !unbooked.has(m);
    const key = movementKey(m, steps);
    return key === undefined || posted(key);
  };
  const milli = (n: number) => Math.round(n * 1000);
  const stock = (companyId: string, skuId: string) => {
    const q = events.reduce((n, e) => (e.companyId === companyId && e.skuId === skuId && e.date <= date && (e.kind === "receipt" || e.kind === "transferIn") ? n + milli(e.qty) : n), 0);
    const rows = i.movements.filter((m) => m.ownerId === companyId && m.skuId === skuId && counts(m));
    const customsOut = rows.reduce((n, m) => (m.kind === "owner-change" && m.qty < 0 ? n - milli(m.qty) : n), 0);
    // fabric that was used moved its cost to the garments, so only customs clearance takes it away
    const held = isMaterialSku(skuId) ? q - customsOut : rows.reduce((n, m) => n + milli(m.qty), 0);
    return { q, held, customsOut };
  };

  return {
    split(payer: string, chargeIndex: number, amount: number): LandedSplit {
      const c = lc.charges[chargeIndex]!;
      // import IGST that cannot be recovered is shared by value, like duty
      const one = allocate(lines, [{ ...c, kind: c.kind === "import-igst" ? "duty" : c.kind }]);
      const total = { inventory: 0, customs: 0, sold: 0 };
      if (!one.ok) return { ...total, inventory: amount };
      const skus = one.patch.lines.flatMap((l) => l.skus);
      allocateUnits(skus.map((s) => s.shares.reduce((n, x) => n + x.amount, 0)), amount).forEach((share, k) => {
        const s = stock(payer, skus[k]!.skuId);
        const part = splitLanded(share, s.q, s.held, s.customsOut);
        total.inventory += part.inventory;
        total.customs += part.customs;
        total.sold += part.sold;
      });
      return total;
    },
    pieces(payer: string): { gone: number; total: number } {
      let gone = 0;
      let total = 0;
      for (const skuId of new Set(lines.flatMap((l) => l.skus.map((s) => s.skuId)))) {
        const s = stock(payer, skuId);
        gone += s.q - Math.min(Math.max(s.held, 0), s.q);
        total += s.q;
      }
      return { gone: gone / 1000, total: total / 1000 };
    },
  };
}

/** What posting these charges on `date` would expense, per paying company, from the same journal posting would write. */
export function goneCosts(i: ValuationInputs, lc: LandedCost, date: string): { companyId: string; currency: string; amountMinor: number; gone: number; total: number }[] {
  const s = landedSplit(i, costEvents(i).events, lc, date);
  if ("refusal" in s) return [];
  const out = postLandedCost({ lc: { ...lc, status: "posted" }, date, rates: i.rates, books: i.books, split: s.split });
  if ("refusal" in out) return [];
  return out.drafts.flatMap((d) => {
    const amountMinor = d.lines.reduce((n, l) => (l.account === "5000" || l.account === "5010" ? n + l.debit : n), 0);
    const currency = i.books.find((b) => b.companyId === d.companyId)!.currency;
    return amountMinor > 0 ? [{ companyId: d.companyId, currency, amountMinor, ...s.pieces(d.companyId) }] : [];
  });
}

/** Everything cost events are built from, read fresh. */
export async function loadValuationInputs(): Promise<ValuationInputs> {
  const [receipts, pos, materials, landedCosts, rates, books, styles, movements, journals, conversions] = await Promise.all([
    receiptRepo.list(ALL), poRepo.list(ALL), materialRepo.list(ALL), landedCostRepo.list(ALL), fxRepo.list(ALL), bookRepo.list(ALL), styleRepo.list(ALL),
    ledgerRepo.list({ pageSize: Number.MAX_SAFE_INTEGER }), journalRepo.list(ALL), conversionRepo.list(ALL),
  ]);
  return {
    receipts: receipts.items, pos: pos.items, materials: materials.items, landedCosts: landedCosts.items, rates: rates.items, books: books.items,
    styles: styles.items, movements: movements.items, journals: journals.items, conversions: conversions.items,
  };
}

export type StockValueRow = { skuId: string; qty: number; avgMinor: number; valueMinor: number; standard: boolean };
export type Valuation = {
  currency: string;
  rows: StockValueRow[];
  totalMinor: number;
  unvalued: string[];
  /** Net debit of GL accounts 1300, 1310 and 1320, book minor units. */
  glMinor: number;
  costs: Record<string, SkuCost>;
  problems: string[];
};

/** Stock value of one company's book on `asOf`: ledger quantities at the moving average, with standard cost where nothing has been costed in. */
export function valuation(i: ValuationInputs, companyId: string, asOf: string): Result<Valuation> {
  const book = i.books.find((b) => b.companyId === companyId);
  if (!book) return { ok: false, error: `There is no book for ${companyId}.` };
  const { events, problems } = costEvents(i);
  const movements = i.movements.filter((x) => localToday(new Date(x.at)) <= asOf);
  const held = [...new Set(movements.filter((m) => m.ownerId === companyId).map((m) => m.skuId))];
  const avg = averageCosts(events, { companyId, asOf, styles: i.styles, skuIds: held });
  if (!avg.ok) return avg;
  // Standard cost is in rupees; show it in the book's own currency.
  const toBook = rateOn(i.rates, "INR", book.currency, asOf);
  const costs = Object.fromEntries(
    Object.entries(avg.patch.costs).map(([id, c]) => [id, c.standard && toBook !== undefined ? { ...c, avgMinor: convertUnits(c.avgMinor, toBook) } : c]),
  );
  const sv = stockValue(movements, costs, companyId);
  if (!sv.ok) return sv;
  const rows = Object.entries(sv.patch.perSku).map(([skuId, v]) => ({ skuId, qty: v.qty, avgMinor: costs[skuId]!.avgMinor, valueMinor: v.valueMinor, standard: costs[skuId]!.standard }));
  const glMinor = i.journals
    .filter((j) => j.companyId === companyId && j.date <= asOf)
    .flatMap((j) => j.lines)
    .filter((l) => (GL_INVENTORY as readonly string[]).includes(l.account))
    .reduce((s, l) => s + l.debit - l.credit, 0);
  return { ok: true, patch: { currency: book.currency, rows, totalMinor: sv.patch.totalMinor, unvalued: sv.patch.unvalued, glMinor, costs, problems } };
}

/** Average of everything ever costed in, sold or not: for "Standard vs actual" (rule 8). */
export function purchaseAverages(i: ValuationInputs, companyId: string, asOf: string): Record<string, SkuCost> {
  const avg = averageCosts(costEvents(i, []).events, { companyId, asOf, styles: i.styles });
  return avg.ok ? avg.patch.costs : {};
}

export type PostOutcome = { ok: true; journals: Journal[] } | { ok: false; error: string };

let queue: Promise<unknown> = Promise.resolve();

/**
 * Posts a draft landed cost to the books. In one queue: the record rule, the journals of every paying company (all or nothing), then
 * the record. Any refusal returns its sentence and writes nothing; posting twice finds the cost already posted.
 */
export function postLandedCostNow(id: string, ctx: Ctx): Promise<PostOutcome> {
  const run = async (): Promise<PostOutcome> => {
    const lc = await landedCostRepo.get(id);
    if (!lc) return { ok: false, error: "That landed cost no longer exists." };
    const inputs = await loadValuationInputs();
    const rec = postLandedCostRecord(lc, inputs.landedCosts, ctx);
    if (!rec.ok) return { ok: false, error: rec.error };
    const date = localToday();
    const s = landedSplit(inputs, costEvents(inputs).events, lc, date);
    if ("refusal" in s) return { ok: false, error: s.refusal };
    const out = postLandedCost({ lc: { ...lc, ...rec.patch }, date, rates: inputs.rates, books: inputs.books, split: s.split });
    if ("refusal" in out) return { ok: false, error: out.refusal };
    const res = await postJournals(out.drafts.map((d) => ({ ...d, by: ctx.user.id, at: ctx.at })), ctx);
    if (!res.ok) return { ok: false, error: res.refusals.map((r) => r.error).join(" ") };
    await landedCostRepo.update(lc.id, rec.patch);
    return { ok: true, journals: res.posted };
  };
  const result = queue.then(run);
  queue = result.catch(() => undefined);
  return result;
}

/** The journals a landed cost has posted (one per paying company); empty while they are pending. */
export const journalsOf = (lc: Pick<LandedCost, "id" | "charges">, all: readonly Journal[]): Journal[] =>
  [...new Set(lc.charges.map((c) => c.payerCompanyId))]
    .map((payer) => findBySource(all, sourceKey("landed-cost", lc.id, payer)))
    .filter((j): j is Journal => j !== undefined);
