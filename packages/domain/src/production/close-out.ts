import { can } from "../access";
import type { PurchaseOrder } from "../procurement/purchase-order";
import { historyEntry, type Ctx, type Result } from "../procurement/requisition";
import { consumptionOut, round3, type NewMovement } from "../stock/ledger";
import type { ProductionOrder } from "./order";
import { explodeBom } from "./bom";
import { jobsOut } from "./stage-jobs";
import type { TechPack } from "./tech-pack";
import type { Material } from "../masters";

export type ConsumptionRow = {
  materialId: string;
  uom: string;
  planned: number;
  issued: number;
  consumed: number;
  leftover: number;
  /** Null when nothing was planned. */
  variancePct: number | null;
  supplier: "enzi" | "factory";
};

export type ConsumptionPlanInput = {
  order: Pick<ProductionOrder, "colourCode">;
  techPack: Pick<TechPack, "bom">;
  receivedGood: number;
  issuedByMaterial: Record<string, number>;
  fabricBy: ProductionOrder["fabricBy"];
  /** Which BOM materials are fabric; needed only to tell the factory's own fabric apart when fabricBy is "factory". */
  fabricIds?: readonly string[];
  /** Consumption entered by the user; a material left out defaults to its planned quantity, capped at what was issued. */
  consumedByMaterial?: Record<string, number>;
  /** Needed to plan semi-finished lines as their raw materials; without it every line is taken as a raw material. */
  materials?: readonly Pick<Material, "id" | "kind" | "name" | "bom">[];
};

const round1 = (x: number) => Math.round(x * 10) / 10;

/** One row per BOM material for the order's colour. Factory-bought fabric shows supplier "factory", issued 0, and is not drawn from ENZI stock. */
export function consumptionPlan(i: ConsumptionPlanInput): ConsumptionRow[] {
  return explodeBom(i.techPack.bom, i.order.colourCode, i.materials ?? [], i.receivedGood).lines.map((b) => {
    const planned = b.qty;
    const factoryFabric = i.fabricBy === "factory" && (i.fabricIds ?? []).includes(b.materialId);
    const issued = factoryFabric ? 0 : round3(i.issuedByMaterial[b.materialId] ?? 0);
    const entered = i.consumedByMaterial?.[b.materialId];
    const consumed = factoryFabric ? planned : round3(entered ?? Math.min(planned, issued));
    return {
      materialId: b.materialId,
      uom: b.uom,
      planned,
      issued,
      consumed,
      leftover: factoryFabric ? 0 : round3(issued - consumed),
      variancePct: planned === 0 ? null : round1(((consumed - planned) / planned) * 100),
      supplier: factoryFabric ? "factory" : "enzi",
    };
  });
}

/** Ready stock at the factory, our owner; `lotId` is the roll, absent for loose material. */
export type FactoryStock = { materialId: string; lotId?: string; qty: number };

/**
 * What this order can draw on: its issued rolls in the order they were issued, then loose material. Never more than is there now,
 * and of a roll never more than this order was issued, so a roll shared with another order keeps that order's share.
 */
export function orderStock(po: Pick<PurchaseOrder, "issues">, stock: readonly FactoryStock[], materialId: string): FactoryStock[] {
  const mine = stock.filter((s) => s.materialId === materialId);
  const there = (lotId?: string) => round3(mine.filter((s) => s.lotId === lotId).reduce((t, s) => t + s.qty, 0));
  const issued = new Map<string, number>();
  // `issues` is newest first.
  for (const issue of [...(po.issues ?? [])].reverse().sort((a, b) => a.at.localeCompare(b.at))) {
    for (const l of issue.lines) if (l.materialId === materialId && l.lotId) issued.set(l.lotId, round3((issued.get(l.lotId) ?? 0) + l.qty));
  }
  const rolls = [...issued].map(([lotId, qty]) => ({ materialId, lotId, qty: Math.min(qty, there(lotId)) }));
  return [...rolls, { materialId, qty: there() }].filter((r) => r.qty > 0);
}

/** Takes `qty` from those rows in order; undefined when they do not hold it. Fills the defaults and the write-off. */
export function takeFrom(rows: readonly FactoryStock[], qty: number): FactoryStock[] | undefined {
  const out: FactoryStock[] = [];
  let left = round3(qty);
  for (const r of rows) {
    const take = round3(Math.min(r.qty, left));
    if (take <= 0) continue;
    out.push({ ...r, qty: take });
    left = round3(left - take);
  }
  return left > 0 ? undefined : out;
}

/** Fabric per piece and waste (R9). perPiece is undefined with no pieces, wastePct with nothing consumed. */
export function materialUse(
  rows: readonly { materialId: string; consumed: number; wasted?: number }[],
  materialId: string,
  pieces: number,
): { used: number; wasted: number; perPiece?: number; wastePct?: number } {
  const mine = rows.filter((r) => r.materialId === materialId);
  const consumed = round3(mine.reduce((s, r) => s + r.consumed, 0));
  const wasted = round3(mine.reduce((s, r) => s + (r.wasted ?? 0), 0));
  const used = round3(consumed - wasted);
  return {
    used,
    wasted,
    ...(pieces > 0 ? { perPiece: round3(used / pieces) } : {}),
    ...(consumed > 0 ? { wastePct: round1((wasted / consumed) * 100) } : {}),
  };
}

export type CloseOutInput = {
  order: ProductionOrder;
  /** One per roll or loose material. `consumed` is used plus wasted. */
  rows: readonly { materialId: string; lotId?: string; consumed: number; wasted?: number }[];
  finalPassedQty: number;
  receivedGood: number;
  /** The `consumptionPlan` output; only its ENZI-supplied materials can be consumed. */
  plan: readonly ConsumptionRow[];
  /** What this order can draw on at the factory (`orderStock`); a roll or material not listed counts as 0. */
  onHandAtFactory: readonly FactoryStock[];
  factoryLocationId: string;
  ownerId: string;
  ctx: Ctx;
  /** Name shown in refusal messages; defaults to the material id. */
  materialName?: (id: string) => string;
};

export type CloseOutPatch = {
  movements: NewMovement[];
  patch: Pick<ProductionOrder, "status" | "closeOut" | "history">;
};

/** Closes a production order and returns the consumption movements; refuses with one sentence. */
export function closeOut(i: CloseOutInput): Result<CloseOutPatch> {
  const { order, ctx } = i;
  if (!can(ctx.user, "production.manage")) return { ok: false, error: "Only sourcing or the founder can do that." };
  if (order.status === "closed") return { ok: false, error: `${order.number} is already closed.` };
  if (order.status !== "in-production") return { ok: false, error: `Production has not started on ${order.number}.` };
  const out = jobsOut(order);
  if (out.length) return { ok: false, error: `Pieces are still out with jobbers on ${out.map((j) => j.challan).join(", ")}: receive them or close the job short first.` };
  if (!(i.finalPassedQty > 0)) return { ok: false, error: "No garments have passed final inspection yet, so the order cannot be closed." };
  if (!(i.receivedGood > 0)) return { ok: false, error: "No good garments have been received yet, so the order cannot be closed." };
  const name = i.materialName ?? ((id: string) => id);
  const seen = new Set<string>();
  for (const r of i.rows) {
    if (!Number.isFinite(r.consumed) || r.consumed < 0) return { ok: false, error: "Consumed quantities must be numbers, zero or more." };
    const planRow = i.plan.find((p) => p.materialId === r.materialId);
    if (!planRow) return { ok: false, error: `${name(r.materialId)} is not a material of this order's plan.` };
    if (planRow.supplier === "factory") return { ok: false, error: `${name(r.materialId)} is bought by the factory, so it is not consumed from ENZI stock.` };
    const what = r.lotId ? `${name(r.materialId)}, roll ${r.lotId}` : name(r.materialId);
    const wasted = r.wasted ?? 0;
    if (!Number.isFinite(wasted) || wasted < 0 || round3(wasted) > round3(r.consumed)) {
      return { ok: false, error: `${what}: wasted must be zero or more, and no more than what was consumed.` };
    }
    const key = JSON.stringify([r.materialId, r.lotId ?? ""]);
    if (seen.has(key)) return { ok: false, error: `${what} appears twice.` };
    seen.add(key);
    const onHand = round3(i.onHandAtFactory.filter((s) => s.materialId === r.materialId && s.lotId === r.lotId).reduce((t, s) => t + s.qty, 0));
    if (round3(r.consumed) > onHand) {
      return { ok: false, error: `${what}: ${round3(r.consumed)} consumed is more than the ${onHand} at the factory.` };
    }
  }
  if (i.plan.some((p) => p.supplier === "enzi" && !i.rows.some((r) => r.materialId === p.materialId))) return { ok: false, error: "Enter what was used for every material." };
  const rows = i.rows.map((r) => ({
    materialId: r.materialId,
    ...(r.lotId ? { lotId: r.lotId } : {}),
    consumed: round3(r.consumed),
    ...(r.wasted === undefined ? {} : { wasted: round3(r.wasted) }),
  }));
  const movements = rows
    .filter((r) => r.consumed > 0)
    .map((r) =>
      consumptionOut({
        skuId: r.materialId,
        lotId: r.lotId,
        locationId: i.factoryLocationId,
        ownerId: i.ownerId,
        qty: r.consumed,
        at: ctx.at,
        by: ctx.user.name,
        refId: order.id,
        reason: `Closing ${order.number}`,
      }),
    );
  return {
    ok: true,
    patch: {
      movements,
      patch: {
        status: "closed",
        closeOut: { rows, pieces: i.receivedGood, closedBy: ctx.user.name, closedAt: ctx.at },
        history: [...order.history, historyEntry(ctx, `${ctx.user.name} closed ${order.number}.`)],
      },
    },
  };
}
