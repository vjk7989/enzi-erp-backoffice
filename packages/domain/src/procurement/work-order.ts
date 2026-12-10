import { can } from "../access";
import { addHistory, isJobWork, orderedQty, round2, type Actor, type MaterialIssue, type PoStatus, type PurchaseOrder, type WorkOrderComponent } from "./purchase-order";

/** Over-issue beyond required + this percent is refused. */
export const OVER_ISSUE_PCT = 5;

/** Materials ENZI must supply: per-unit quantity × the total order quantity. */
export const requiredQty = (po: Pick<PurchaseOrder, "lines">, c: Pick<WorkOrderComponent, "qtyPerUnit">) => round2(c.qtyPerUnit * orderedQty(po));

export const issuedQty = (po: Pick<PurchaseOrder, "issues">, materialId: string) =>
  round2((po.issues ?? []).reduce((s, i) => s + i.lines.filter((l) => l.materialId === materialId).reduce((t, l) => t + l.qty, 0), 0));

/** Still to hand over, never below zero. */
export const toIssueQty = (po: Pick<PurchaseOrder, "lines" | "issues">, c: WorkOrderComponent) => Math.max(0, round2(requiredQty(po, c) - issuedQty(po, c.materialId)));

/** The most that may be issued in all: required + 5%, floored to 2 decimals. */
export const maxIssuable = (po: Pick<PurchaseOrder, "lines">, c: WorkOrderComponent) => Math.floor(requiredQty(po, c) * (1 + OVER_ISSUE_PCT / 100) * 100 + 1e-6) / 100;

const ISSUABLE: readonly PoStatus[] = ["sent", "materials-issued", "in-production", "partly-received"];

export const canIssueMaterials = (po: Pick<PurchaseOrder, "status" | "kind" | "components">, user: Pick<Actor, "role"> | null | undefined) =>
  isJobWork(po) && (po.components?.length ?? 0) > 0 && ISSUABLE.includes(po.status) && can(user, "receipt.post");

/**
 * Records a hand-over of materials. A partial issue is fine; the total issued per material may not pass required + 5%.
 * The first issue on a released order moves it to materials-issued. Throws, in plain words, when not allowed.
 */
export function issueMaterials(po: PurchaseOrder, lines: readonly { materialId: string; qty: number }[], user: Actor, at: string, note?: string): PurchaseOrder {
  if (!canIssueMaterials(po, user)) throw new Error(`Cannot issue materials for ${po.number}`);
  if (lines.length === 0 || lines.some((l) => !(l.qty > 0))) throw new Error("Enter a quantity to issue");
  const given = lines;
  const totals = new Map<string, number>();
  for (const l of given) totals.set(l.materialId, round2((totals.get(l.materialId) ?? 0) + l.qty));
  for (const [materialId, qty] of totals) {
    const c = po.components!.find((x) => x.materialId === materialId);
    if (!c) throw new Error("That material is not on this work order");
    if (issuedQty(po, materialId) + qty > maxIssuable(po, c) + 1e-9) throw new Error(`That is more than the ${OVER_ISSUE_PCT}% allowed over what the work order needs`);
  }
  const trimmed = note?.trim();
  const issue: MaterialIssue = { id: crypto.randomUUID(), lines: given.map((l) => ({ materialId: l.materialId, qty: l.qty })), by: user.name, at, ...(trimmed ? { note: trimmed } : {}) };
  const moved = po.status === "sent" ? { status: "materials-issued" as const } : {};
  return addHistory({ ...po, ...moved, issues: [issue, ...(po.issues ?? [])] }, user.name, `Issued materials (${given.length} ${given.length === 1 ? "line" : "lines"})`, at);
}
