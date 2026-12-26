import { can } from "../access";
import { historyEntry, type Ctx, type Result } from "../procurement/requisition";
import type { PurchaseOrder } from "../procurement/purchase-order";
import { issuedQty } from "../procurement/work-order";
import { consumptionOut, round3, transferIn, transferOut, type NewMovement } from "../stock/ledger";
import { takeFrom, type FactoryStock } from "./close-out";
import type { ProductionOrder } from "./order";
import { jobsOut } from "./stage-jobs";

export type WriteOffInput = { reason: string; toLocationId: string; back: readonly { materialId: string; qty: number }[] };

export type WriteOffContext = {
  po: Pick<PurchaseOrder, "issues" | "components">;
  /** What this order can draw on at the factory (`orderStock`); a material not listed counts as 0. */
  onHandAtFactory: readonly FactoryStock[];
  factoryLocationId: string;
  /** Ids of the ENZI places a return can go to. */
  placeIds: readonly string[];
  ownerId: string;
  ctx: Ctx;
  /** Name shown in refusal messages; defaults to the material id. */
  materialName?: (id: string) => string;
};

export type WriteOffPatch = { movements: NewMovement[]; patch: Pick<ProductionOrder, "status" | "writeOff" | "history"> };

const n = (x: number) => x.toLocaleString("en-IN");

/** Closes an open order as a loss: what is at the factory goes back to stock or is written off. Refuses with the first failing sentence (R14). */
export function writeOffOrder(order: ProductionOrder, input: WriteOffInput, c: WriteOffContext): Result<WriteOffPatch> {
  const { ctx } = c;
  if (!can(ctx.user, "production.writeOff")) return { ok: false, error: "Only the founder can write off work in progress." };
  if (order.status === "closed") return { ok: false, error: `${order.number} is already closed.` };
  const out = jobsOut(order);
  if (out.length) return { ok: false, error: `Pieces are still out with jobbers on ${out.map((j) => j.challan).join(", ")}: receive them or close the job short first.` };
  const reason = input.reason.trim();
  if (!reason) return { ok: false, error: "Say why the work in progress is written off." };
  const place = input.toLocationId.trim();
  if (!place || place === c.factoryLocationId || !c.placeIds.includes(place)) return { ok: false, error: "Choose where the materials go back to." };

  const name = c.materialName ?? ((id: string) => id);
  const comps = c.po.components ?? [];
  const stockOf = (id: string) => c.onHandAtFactory.filter((s) => s.materialId === id);
  const atFactory = (id: string) => round3(Math.min(issuedQty(c.po, id), stockOf(id).reduce((t, s) => t + s.qty, 0)));
  for (const b of input.back) if (!comps.some((x) => x.materialId === b.materialId)) return { ok: false, error: `${name(b.materialId)} is not a material of this order.` };
  for (const b of input.back) if (typeof b.qty !== "number" || !Number.isFinite(b.qty) || b.qty < 0) return { ok: false, error: "Enter what comes back as a number, zero or more." };
  const back = new Map<string, number>();
  for (const b of input.back) back.set(b.materialId, round3((back.get(b.materialId) ?? 0) + b.qty));
  for (const [id, qty] of back) {
    if (qty > atFactory(id)) {
      const uom = comps.find((x) => x.materialId === id)!.uom;
      return { ok: false, error: `Only ${n(atFactory(id))} ${uom} of ${name(id)} is at the factory for ${order.number}, so ${n(qty)} ${uom} cannot come back.` };
    }
  }

  const rows = comps.filter((x) => issuedQty(c.po, x.materialId) > 0).map((x) => ({ materialId: x.materialId, back: back.get(x.materialId) ?? 0, written: round3(atFactory(x.materialId) - (back.get(x.materialId) ?? 0)) }));
  const common = { at: ctx.at, ownerId: c.ownerId, refType: "production-order", refId: order.id, by: ctx.user.name };
  const movements = rows.flatMap((r) => {
    // Rolls first: what comes back is taken from them, then what is written off from the rest. Both fit, as neither passes `atFactory`.
    const stock = stockOf(r.materialId);
    const returned = takeFrom(stock, r.back)!;
    const rest = stock.map((s) => ({ ...s, qty: round3(s.qty - (returned.find((t) => t.lotId === s.lotId)?.qty ?? 0)) }));
    return [
      ...returned.flatMap((t) => [
        transferOut({ ...common, skuId: r.materialId, lotId: t.lotId, locationId: c.factoryLocationId, qty: t.qty }),
        // Comes back loose, so it can be issued again; only a leftover return keeps the roll (ADR-258).
        { ...transferIn({ ...common, skuId: r.materialId, locationId: place, qty: t.qty }), state: "ready" as const },
      ]),
      ...takeFrom(rest, r.written)!.map((t) => consumptionOut({ ...common, skuId: r.materialId, lotId: t.lotId, locationId: c.factoryLocationId, qty: t.qty, reason: `Written off ${order.number}` })),
    ];
  });
  return {
    ok: true,
    patch: {
      movements,
      patch: {
        status: "closed",
        writeOff: {
          reason,
          toLocationId: place,
          back: rows.map((r) => ({ materialId: r.materialId, qty: r.back })),
          written: rows.map((r) => ({ materialId: r.materialId, qty: r.written })),
          by: ctx.user.name,
          at: ctx.at,
        },
        history: [...order.history, historyEntry(ctx, `${ctx.user.name} wrote off ${order.number}: ${reason}${reason.endsWith(".") ? "" : "."}`)],
      },
    },
  };
}
