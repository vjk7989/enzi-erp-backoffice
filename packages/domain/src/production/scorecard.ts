import { daysPast } from "../procurement/purchase-order";
import { isLate, type CorrectiveAction } from "./corrective-action";
import type { PurchaseOrder } from "../procurement/purchase-order";
import { aqlPlan, type Inspection } from "./inspection";
import { stagesOf } from "./stages";
import { wipByStage, type ProductionOrder } from "./order";

export type ScorecardRow = {
  supplierId: string;
  orders: number;
  onTimePct: number | null;
  firstPassPct: number | null;
  defectRate: number | null;
  reworkRate: number | null;
  rejectionPct: number | null;
  avgDaysLate: number;
  /** Open corrective actions past their due date. */
  lateActions: number;
};

type OrderIn = Pick<ProductionOrder, "id" | "poId" | "plan" | "reports" | "status" | "stages">;
type InspIn = Pick<Inspection, "id" | "kind" | "status" | "outcome" | "previousId" | "lotSize" | "defects" | "productionOrderId">;

const round1 = (n: number) => Math.round(n * 10) / 10;
const pct = (part: number, whole: number) => (whole === 0 ? null : round1((part / whole) * 100));

/** The day the last stage was reported done (the garments left the line), or null while it is not. */
function packedOn(o: OrderIn): string | null {
  const last = stagesOf(o).at(-1)!.name;
  const days = o.reports.filter((r) => r.stage === last && r.done).map((r) => r.on);
  return days.length ? days.reduce((a, b) => (a > b ? a : b)) : null;
}

/** Inspection chains (a round and the re-inspections that follow it), each as its rounds oldest first. */
function chains(list: readonly InspIn[]): InspIn[][] {
  const byPrev = new Map(list.filter((i) => i.previousId).map((i) => [i.previousId, i] as const));
  return list
    .filter((i) => !i.previousId || !list.some((p) => p.id === i.previousId))
    .map((root) => {
      const out = [root];
      for (let n = byPrev.get(root.id); n && !out.includes(n); n = byPrev.get(n.id)) out.push(n);
      return out;
    });
}

/**
 * One row per supplier with a production order (ADR-051), worst first-pass first.
 * On time: packed on or before plan.exFactory; an order not packed and past it counts late; one not yet due is left out.
 * First pass: final chains whose round 1 passed / final chains decided. Defect rate: defect qty / AQL sample pieces over recorded inspections.
 * Rework rate: chains with a failed round sent to rework / recorded chains. Rejection: rejected in every stage / pieces cut in.
 */
export function factoryScorecard(input: {
  suppliers: readonly { id: string; name: string }[];
  purchaseOrders: readonly Pick<PurchaseOrder, "id" | "supplierId">[];
  productionOrders: readonly OrderIn[];
  inspections: readonly InspIn[];
  actions?: readonly Pick<CorrectiveAction, "supplierId" | "status" | "dueOn">[];
  today: string;
}): ScorecardRow[] {
  const supplierOfPo = new Map(input.purchaseOrders.map((p) => [p.id, p.supplierId]));
  const rows: { name: string; row: ScorecardRow }[] = [];
  for (const s of input.suppliers) {
    const orders = input.productionOrders.filter((o) => supplierOfPo.get(o.poId) === s.id);
    if (orders.length === 0) continue;
    const ids = new Set(orders.map((o) => o.id));
    const recorded = input.inspections.filter((i) => i.productionOrderId !== undefined && ids.has(i.productionOrderId) && i.status !== "planned");

    let onTime = 0;
    let decided = 0;
    const lateDays: number[] = [];
    for (const o of orders) {
      const done = packedOn(o);
      const due = o.plan.exFactory;
      if (done === null && due >= input.today) continue;
      decided++;
      const on = done ?? input.today;
      if (on <= due) onTime++;
      else lateDays.push(daysPast(due, on));
    }

    const finals = chains(input.inspections.filter((i) => i.kind === "final" && i.productionOrderId !== undefined && ids.has(i.productionOrderId)))
      .filter((c) => c[c.length - 1]!.status !== "planned");
    const firstPass = finals.filter((c) => c[0]!.status === "passed").length;

    const sampled = recorded.reduce((n, i) => n + (aqlPlan(i.lotSize)?.sampleSize ?? 0), 0);
    const defects = recorded.reduce((n, i) => n + i.defects.reduce((d, x) => d + x.qty, 0), 0);

    const recordedChains = chains(input.inspections.filter((i) => i.productionOrderId !== undefined && ids.has(i.productionOrderId))).filter((c) => c[0]!.status !== "planned");
    const reworked = recordedChains.filter((c) => c.some((i) => i.status === "failed" && i.outcome === "rework")).length;

    let cutIn = 0;
    let rejected = 0;
    for (const o of orders) {
      const w = wipByStage(o);
      cutIn += w[stagesOf(o)[0].name].in;
      rejected += Object.values(w).reduce((n, x) => n + x.rejected, 0);
    }

    rows.push({
      name: s.name,
      row: {
        supplierId: s.id,
        orders: orders.length,
        onTimePct: pct(onTime, decided),
        firstPassPct: pct(firstPass, finals.length),
        defectRate: pct(defects, sampled),
        reworkRate: pct(reworked, recordedChains.length),
        rejectionPct: pct(rejected, cutIn),
        avgDaysLate: lateDays.length ? round1(lateDays.reduce((a, b) => a + b, 0) / lateDays.length) : 0,
        lateActions: (input.actions ?? []).filter((a) => a.supplierId === s.id && isLate(a, input.today)).length,
      },
    });
  }
  return rows
    .sort((a, b) => {
      const x = a.row.firstPassPct;
      const y = b.row.firstPassPct;
      if (x !== y) return x === null ? 1 : y === null ? -1 : x - y;
      return a.name.localeCompare(b.name);
    })
    .map((r) => r.row);
}
