import { z } from "zod";
import { can } from "../access";
import { AttachmentSchema } from "./attachment";
import type { SupplierOrderLine } from "./supplier-performance";
import {
  addHistory,
  canReceive,
  lineMaxReceivable,
  round2,
  lineRemaining,
  lineSubtotal,
  statusAfterReceipt,
  withinTolerance,
  type Actor,
  type PurchaseOrder,
} from "./purchase-order";

export const RECEIPT_STATUSES = ["draft", "posted"] as const;
export const QC_STATES = ["awaiting-inspection", "passed", "held", "rejected"] as const;
export type QcState = (typeof QC_STATES)[number];

export const ReceiptLineSchema = z.object({
  poLineId: z.string().min(1),
  materialId: z.string().min(1),
  uom: z.enum(["m", "kg", "roll", "pcs"]),
  qty: z.number().min(0),
  qc: z.enum(QC_STATES),
});
export type ReceiptLine = z.infer<typeof ReceiptLineSchema>;

export const ReceiptSchema = z.object({
  id: z.string().min(1),
  createdAt: z.string(),
  updatedAt: z.string(),
  number: z.string().min(1),
  status: z.enum(RECEIPT_STATUSES),
  poId: z.string().min(1),
  locationId: z.string().min(1, "Choose where it was received"),
  receivedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose the date it arrived"),
  receivedBy: z.string(),
  notes: z.string(),
  lines: z.array(ReceiptLineSchema).min(1),
  history: z.array(z.object({ at: z.string(), by: z.string(), text: z.string() })),
  attachments: z.array(AttachmentSchema).optional(),
});
export type Receipt = z.infer<typeof ReceiptSchema>;

/** One receipt line per PO line still open, prefilled with the remaining quantity. */
export function receiptLinesFromPo(po: Pick<PurchaseOrder, "lines">): ReceiptLine[] {
  return po.lines
    .filter((l) => lineRemaining(l) > 0)
    .map((l) => ({
      poLineId: l.id,
      materialId: l.materialId,
      uom: l.uom,
      qty: lineRemaining(l),
      qc: "awaiting-inspection",
    }));
}

/** Warehouse, sourcing and the founder record and post deliveries. */
export const canPostReceipt = (user: Pick<Actor, "role"> | null | undefined) => can(user, "receipt.post");

/** Plain-language reasons a receipt cannot be posted; empty when it can. */
export function receiptProblems(receipt: Pick<Receipt, "status" | "lines">, po: PurchaseOrder, user: Pick<Actor, "role"> | null | undefined): string[] {
  if (receipt.status !== "draft") return ["This receipt is already posted."];
  if (!canPostReceipt(user)) return ["Only warehouse, sourcing or the founder can post a receipt."];
  if (!canReceive(po)) return [`${po.number} is ${po.status.replace("-", " ")}, so it cannot take a delivery.`];
  const problems: string[] = [];
  if (!receipt.lines.some((l) => l.qty > 0)) problems.push("Enter a quantity on at least one line.");
  if (receipt.lines.some((l) => !(l.qty >= 0))) problems.push("A quantity cannot be negative.");
  const totals = new Map<string, number>();
  for (const rl of receipt.lines) totals.set(rl.poLineId, (totals.get(rl.poLineId) ?? 0) + Math.max(0, rl.qty));
  for (const [poLineId, qty] of totals) {
    const line = po.lines.find((l) => l.id === poLineId);
    if (!line) problems.push("A receipt line does not belong to this order.");
    else if (!withinTolerance(line, qty))
      problems.push(`${qty} ${line.uom} is more than the ${lineMaxReceivable(line)} ${line.uom} this line allows.`);
  }
  return problems;
}

const fmt = (n: number) => n.toLocaleString("en-IN");

/** Posts a draft receipt: adds each line's quantity to the PO and moves the PO status, with a history entry on both. */
export function postReceipt(receipt: Receipt, po: PurchaseOrder, user: Actor, at: string): { receipt: Receipt; po: PurchaseOrder } {
  const problems = receiptProblems(receipt, po, user);
  if (problems.length > 0) throw new Error(problems[0]);
  const lines = po.lines.map((l) => {
    const got = receipt.lines.filter((r) => r.poLineId === l.id).reduce((s, r) => s + r.qty, 0);
    return { ...l, receivedQty: round2(l.receivedQty + got) };
  });
  const summary = receipt.lines
    .filter((l) => l.qty > 0)
    .map((l) => `${fmt(l.qty)} ${l.uom}`)
    .join(" · ");
  const status = statusAfterReceipt(lines);
  const posted = addHistory(
    { ...po, lines, status },
    user.name,
    `${receipt.number} posted · ${summary} received${status === "received" ? " · order fully received" : ""}`,
    at,
  );
  return {
    po: posted,
    receipt: {
      ...receipt,
      status: "posted",
      history: [{ at, by: user.name, text: `Posted against ${po.number} · ${summary}` }, ...receipt.history],
    },
  };
}

/** Performance input from orders and their posted receipts: one entry per order line. */
export function supplierOrderLines(pos: readonly PurchaseOrder[], receipts: readonly Receipt[]): SupplierOrderLine[] {
  const posted = receipts.filter((r) => r.status === "posted");
  return pos.flatMap((po) =>
    po.lines.map((l) => {
      const dates = posted
        .filter((r) => r.poId === po.id && r.lines.some((x) => x.poLineId === l.id && x.qty > 0))
        .map((r) => r.receivedOn)
        .sort();
      return {
        dueDate: l.dueDate,
        receivedAt: dates.length > 0 ? dates[dates.length - 1] : null,
        orderedQty: l.qty,
        receivedQty: l.receivedQty,
        valueInr: Math.round(lineSubtotal(l) * po.fxRate),
      };
    }),
  );
}
