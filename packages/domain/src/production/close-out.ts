import { can } from "../access";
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

export type CloseOutInput = {
  order: ProductionOrder;
  rows: readonly { materialId: string; consumed: number }[];
  finalPassedQty: number;
  receivedGood: number;
  /** The `consumptionPlan` output; only its ENZI-supplied materials can be consumed. */
  plan: readonly ConsumptionRow[];
  /** Material on hand at the factory; a missing key counts as 0. */
  onHandAtFactory: Record<string, number>;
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
    const onHand = i.onHandAtFactory[r.materialId] ?? 0;
    if (seen.has(r.materialId)) return { ok: false, error: `${name(r.materialId)} appears twice.` };
    seen.add(r.materialId);
    if (round3(r.consumed) > round3(onHand)) {
      return { ok: false, error: `${name(r.materialId)}: ${round3(r.consumed)} consumed is more than the ${round3(onHand)} at the factory.` };
    }
  }
  if (i.plan.some((p) => p.supplier === "enzi" && !seen.has(p.materialId))) return { ok: false, error: "Enter what was used for every material." };
  const rows = i.rows.map((r) => ({ materialId: r.materialId, consumed: round3(r.consumed) }));
  const movements = rows
    .filter((r) => r.consumed > 0)
    .map((r) =>
      consumptionOut({
        skuId: r.materialId,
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
        closeOut: { rows, closedBy: ctx.user.name, closedAt: ctx.at },
        history: [...order.history, historyEntry(ctx, `${ctx.user.name} closed ${order.number}.`)],
      },
    },
  };
}
