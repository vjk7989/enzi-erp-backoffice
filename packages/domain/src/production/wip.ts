import type { SkuCost } from "../finance/valuation";
import { convertUnits, toMinor } from "../finance/money";
import { daysPast, round2, type PurchaseOrder } from "../procurement/purchase-order";
import type { JobberBill } from "../procurement/jobber-bill";
import { issuedQty } from "../procurement/work-order";
import type { ProductionOrder } from "./order";
import { stageLabel, stagesOf } from "./stages";

export type WipInput = {
  order: ProductionOrder;
  po: Pick<PurchaseOrder, "issues" | "components">;
  /** Pieces received on the order's PO line. */
  receivedQty: number;
  bills: readonly Pick<JobberBill, "status" | "lines">[];
  /** Moving average per material in the order company's book; a material with no entry has no cost yet. */
  averages: Readonly<Record<string, SkuCost>>;
  today: string;
  /** `receivedOn` of the posted receipts on the order's PO; they count as activity. */
  receiptDays?: readonly string[];
};

export type WipStage = { name: string; label: string; in: number; good: number; rejected: number; inStage: number; waiting: number; labourMinor: number };

export type Wip = {
  materials: { materialId: string; qty: number; valueMinor: number | null }[];
  materialMinor: number;
  labourMinor: number;
  totalMinor: number;
  /** Material ids with no cost yet; left out of the total. */
  unvalued: string[];
  piecesInWork: number;
  stages: WipStage[];
  /** Label of the last stage that has a report, else "Not started". */
  atStage: string;
  lastActivity: string;
  daysIdle: number;
};

const noNegZero = (x: number) => x || 0;
const hasCost = (c: SkuCost | undefined): c is SkuCost => !!c && (c.standard || c.qty > 0 || c.avgMinor > 0);

/** What an open order holds at the factory: material at average cost, approved job work, pieces and idle days (R1-R3, R10). */
export function wipOf(i: WipInput): Wip {
  const { order, po } = i;
  const materials = (po.components ?? [])
    .map((c) => ({ materialId: c.materialId, qty: issuedQty(po, c.materialId) }))
    .filter((m) => m.qty > 0)
    .map((m) => {
      const c = i.averages[m.materialId];
      return { ...m, valueMinor: hasCost(c) ? convertUnits(c.avgMinor, m.qty) : null };
    });
  const materialMinor = materials.reduce((s, m) => s + (m.valueMinor ?? 0), 0);

  const lines = i.bills.filter((b) => b.status === "approved").flatMap((b) => b.lines.filter((l) => l.orderId === order.id));
  const labourOf = (stage: string) => lines.filter((l) => l.stage === stage).reduce((s, l) => s + toMinor(round2(l.qty * l.rate), "INR"), 0);

  const defs = stagesOf(order);
  const sum = (stage: string, k: "in" | "good" | "rejected") => order.reports.filter((r) => r.stage === stage).reduce((s, r) => s + r[k], 0);
  const stages = defs.map((d, at): WipStage => {
    const [inQty, good, rejected] = [sum(d.name, "in"), sum(d.name, "good"), sum(d.name, "rejected")];
    const next = defs[at + 1];
    return {
      name: d.name,
      label: stageLabel(d.name),
      in: inQty,
      good,
      rejected,
      inStage: noNegZero(inQty - good - rejected),
      waiting: noNegZero(good - (next ? sum(next.name, "in") : i.receivedQty)),
      labourMinor: labourOf(d.name),
    };
  });
  const labourMinor = lines.reduce((s, l) => s + toMinor(round2(l.qty * l.rate), "INR"), 0);
  const rejectedAll = order.reports.reduce((s, r) => s + r.rejected, 0);
  const reported = defs.filter((d) => order.reports.some((r) => r.stage === d.name));

  const days = [
    ...order.reports.map((r) => r.on),
    ...(order.jobs ?? []).flatMap((j) => [j.sentOn, ...j.receipts.map((r) => r.on)]),
    ...(po.issues ?? []).map((x) => x.at.slice(0, 10)),
    ...(i.receiptDays ?? []),
  ];
  const lastActivity = days.length ? days.reduce((a, b) => (b > a ? b : a)) : (order.history[0]?.at.slice(0, 10) ?? i.today);

  return {
    materials,
    materialMinor,
    labourMinor,
    totalMinor: materialMinor + labourMinor,
    unvalued: materials.filter((m) => m.valueMinor === null).map((m) => m.materialId),
    piecesInWork: noNegZero(sum(defs[0]!.name, "in") - rejectedAll - i.receivedQty),
    stages,
    atStage: reported.length ? stageLabel(reported[reported.length - 1]!.name) : "Not started",
    lastActivity,
    daysIdle: daysPast(lastActivity, i.today),
  };
}

/** Rows idle for `days` or more, most idle first. */
export function stuckOrders<T extends { daysIdle: number }>(rows: readonly T[], days: number): T[] {
  return rows.filter((r) => r.daysIdle >= days).sort((a, b) => b.daysIdle - a.daysIdle);
}

/** The sentence for a bad "stuck after" days entry, else undefined. */
export function idleDaysProblem(text: string): string | undefined {
  const t = text.trim();
  return /^\d+$/.test(t) && Number.isSafeInteger(Number(t)) && Number(t) >= 1 ? undefined : "Enter the days as a whole number, 1 or more.";
}
