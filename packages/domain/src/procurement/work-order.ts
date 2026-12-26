import { can } from "../access";
import { round3, transferIn, transferOut, type NewMovement } from "../stock/ledger";
import { addHistory, isJobWork, orderedQty, round2, type Actor, type MaterialIssue, type PoStatus, type PurchaseOrder, type WorkOrderComponent } from "./purchase-order";
import { policy } from "../policy";

/** Materials ENZI must supply: per-unit quantity × the total order quantity. */
export const requiredQty = (po: Pick<PurchaseOrder, "lines">, c: Pick<WorkOrderComponent, "qtyPerUnit">) => round2(c.qtyPerUnit * orderedQty(po));

export const issuedQty = (po: Pick<PurchaseOrder, "issues">, materialId: string) =>
  round2((po.issues ?? []).reduce((s, i) => s + i.lines.filter((l) => l.materialId === materialId).reduce((t, l) => t + l.qty, 0), 0));

/** Still to hand over, never below zero. */
export const toIssueQty = (po: Pick<PurchaseOrder, "lines" | "issues">, c: WorkOrderComponent) => Math.max(0, round2(requiredQty(po, c) - issuedQty(po, c.materialId)));

/** The most that may be issued in all: required + the policy's percent, floored to 2 decimals. */
export const maxIssuable = (po: Pick<PurchaseOrder, "lines">, c: WorkOrderComponent) => Math.floor(requiredQty(po, c) * (1 + policy("buying.overIssuePct") / 100) * 100 + 1e-6) / 100;

/**
 * The ledger movements of one hand-over: per material a transfer-out of ready stock at `fromLocationId` and a transfer-in as ready
 * at the factory's place (no on-the-way leg), owned by the order's company. Throws when the factory has no place, the places match,
 * or a quantity is not above zero. The ledger guard refuses a batch larger than the ready stock.
 */
export function issueMovements(
  po: Pick<PurchaseOrder, "id" | "companyId">,
  lines: readonly { materialId: string; qty: number; lotId?: string }[],
  fromLocationId: string,
  factoryLocationId: string | undefined,
  by: string,
  at: string,
): NewMovement[] {
  if (!factoryLocationId?.trim()) throw new Error("The factory has no stock place, so materials cannot be issued to it");
  if (!fromLocationId?.trim()) throw new Error("Choose the place the materials are issued from");
  if (fromLocationId === factoryLocationId) throw new Error("Issue from a place other than the factory's own");
  if (lines.length === 0 || lines.some((l) => !(round3(l.qty) > 0) || !Number.isFinite(l.qty))) throw new Error("Enter a quantity to issue");
  const common = { at, ownerId: po.companyId, refType: "work-order", refId: po.id, by };
  return lines.flatMap((l) => {
    const qty = round3(l.qty);
    return [
      transferOut({ ...common, skuId: l.materialId, locationId: fromLocationId, qty, ...(l.lotId ? { lotId: l.lotId } : {}) }),
      // The roll keeps its number at the factory, so it can be closed, written off and brought back by roll (ADR-252).
      { ...transferIn({ ...common, skuId: l.materialId, locationId: factoryLocationId, qty, ...(l.lotId ? { lotId: l.lotId } : {}) }), state: "ready" as const },
    ];
  });
}

const ISSUABLE: readonly PoStatus[] = ["sent", "materials-issued", "in-production", "partly-received"];

export const canIssueMaterials = (po: Pick<PurchaseOrder, "status" | "kind" | "components">, user: Pick<Actor, "role"> | null | undefined) =>
  isJobWork(po) && (po.components?.length ?? 0) > 0 && ISSUABLE.includes(po.status) && can(user, "receipt.post");

/**
 * Records a hand-over of materials. A partial issue is fine; the total issued per material may not pass what maxIssuable allows.
 * The first issue on a released order moves it to materials-issued. Throws, in plain words, when not allowed.
 */
export function issueMaterials(po: PurchaseOrder, lines: readonly { materialId: string; qty: number; lotId?: string }[], user: Actor, at: string, note?: string): PurchaseOrder {
  if (!canIssueMaterials(po, user)) throw new Error(`Cannot issue materials for ${po.number}`);
  if (lines.length === 0 || lines.some((l) => !(l.qty > 0))) throw new Error("Enter a quantity to issue");
  const given = lines;
  const totals = new Map<string, number>();
  for (const l of given) totals.set(l.materialId, round2((totals.get(l.materialId) ?? 0) + l.qty));
  for (const [materialId, qty] of totals) {
    const c = po.components!.find((x) => x.materialId === materialId);
    if (!c) throw new Error("That material is not on this work order");
    if (issuedQty(po, materialId) + qty > maxIssuable(po, c) + 1e-9) throw new Error(`That is more than the ${policy("buying.overIssuePct")}% allowed over what the work order needs`);
  }
  const trimmed = note?.trim();
  const issue: MaterialIssue = { id: crypto.randomUUID(), lines: given.map((l) => ({ materialId: l.materialId, qty: l.qty, ...(l.lotId ? { lotId: l.lotId } : {}) })), by: user.name, at, ...(trimmed ? { note: trimmed } : {}) };
  const moved = po.status === "sent" ? { status: "materials-issued" as const } : {};
  return addHistory({ ...po, ...moved, issues: [issue, ...(po.issues ?? [])] }, user.name, `Issued materials (${given.length} ${given.length === 1 ? "line" : "lines"})`, at);
}
