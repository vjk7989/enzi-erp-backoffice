import { z } from "zod";
import { can } from "../access";
import { UOMS, type Material } from "../masters";
import { STYLE_SIZES } from "../product/style";
import { round3 } from "../stock/ledger";
import { AttachmentSchema } from "./attachment";
import type { Result } from "./requisition";
import type { SupplierOrderLine } from "./supplier-performance";
import {
  addHistory,
  canReceive,
  convertExact,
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

export const CLAIM_STATUSES = ["none", "claimed", "settled", "written-off"] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

export const SizeQtySchema = z.object({ size: z.enum(STYLE_SIZES), qty: z.number().int().positive() });
export type SizeQty = z.infer<typeof SizeQtySchema>;

/** The 4-point check of one roll; the last check replaces the one before. `score` is per 100 m² (E32.4). */
export const RollCheckSchema = z.object({
  points: z.number().min(0),
  lengthM: z.number().positive(),
  widthCm: z.number().positive(),
  score: z.number().min(0),
  at: z.string(),
  by: z.string(),
});
export type RollCheck = z.infer<typeof RollCheckSchema>;

/** One roll of a fabric line: its length or weight, the dye lot printed on it and an optional shade. */
export const ReceiptRollSchema = z.object({
  qty: z.number().positive(),
  dyeLot: z.string().min(1).max(20),
  shade: z.string().max(10).optional(),
  check: RollCheckSchema.optional(),
  /** The roll in the material's own unit; set at posting, only when the line's unit differs from it. */
  stockQty: z.number().positive().optional(),
});
export type ReceiptRoll = z.infer<typeof ReceiptRollSchema>;

export const ReceiptLineSchema = z.object({
  poLineId: z.string().min(1),
  materialId: z.string().min(1),
  uom: z.enum(["m", "kg", "roll", "pcs"]),
  /** Pieces physically received in good condition; this is what the order receives and what stock gets. */
  qty: z.number().min(0),
  qc: z.enum(QC_STATES),
  /** Garment lines only: the received pieces by size; must add up to `qty`. */
  sizes: z.array(SizeQtySchema).optional(),
  /** What the supplier's dispatch note says was sent. */
  shippedQty: z.number().min(0).optional(),
  /** Received broken or unusable; written on the document, never in stock. */
  damagedQty: z.number().min(0).optional(),
  /** Fabric lines only: the rolls received; must add up to `qty`. An empty list means no rolls. */
  rolls: z.array(ReceiptRollSchema).optional(),
  /** What went into stock, in the material's own unit; set at posting, only when `uom` differs from it. */
  stock: z.object({ qty: z.number().positive(), uom: z.enum(UOMS) }).optional(),
});
export type ReceiptLine = z.infer<typeof ReceiptLineSchema>;

export const ReceiptSchema = z.object({
  id: z.string().min(1),
  createdAt: z.string(),
  updatedAt: z.string(),
  number: z.string().min(1),
  status: z.enum(RECEIPT_STATUSES),
  poId: z.string().min(1),
  /** The gate arrival this delivery was booked in from, when it came through one. */
  arrivalId: z.string().min(1).optional(),
  locationId: z.string().min(1, "Choose where it was received"),
  receivedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose the date it arrived"),
  receivedBy: z.string(),
  notes: z.string(),
  lines: z.array(ReceiptLineSchema).min(1),
  history: z.array(z.object({ at: z.string(), by: z.string(), text: z.string() })),
  attachments: z.array(AttachmentSchema).optional(),
  /** Carrier claim for pieces short or damaged; absent means none. */
  claim: z.enum(CLAIM_STATUSES).optional(),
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

const qtyText = (n: number) => n.toLocaleString("en-IN");

/** The first reason the rolls of one line are not acceptable, or null (also null without rolls). */
export function rollsProblem(line: Pick<ReceiptLine, "uom" | "qty" | "rolls">): string | null {
  const rolls = line.rolls;
  if (!rolls || rolls.length === 0) return null;
  if (line.uom !== "m" && line.uom !== "kg") return "Count this line in m or kg to record its rolls.";
  for (const [i, r] of rolls.entries()) {
    const n = i + 1;
    if (!(r.qty > 0) || Math.abs(round3(r.qty) - r.qty) > 1e-9) return `Enter a quantity above 0 for roll ${n}, with at most 3 decimals.`;
    const lot = r.dyeLot.trim();
    if (lot === "") return `Enter the dye lot of roll ${n}.`;
    if (lot.length > 20) return `Use 20 characters or fewer for the dye lot of roll ${n}.`;
    if ((r.shade ?? "").trim().length > 10) return `Use 10 characters or fewer for the shade of roll ${n}.`;
  }
  const sum = round3(rolls.reduce((t, r) => t + r.qty, 0));
  if (sum !== round3(line.qty)) return `The rolls add up to ${qtyText(sum)} ${line.uom}, not the ${qtyText(line.qty)} ${line.uom} received.`;
  return null;
}

/** Plain-language reasons a receipt cannot be posted; empty when it can. */
export function receiptProblems(
  receipt: Pick<Receipt, "status" | "lines">,
  po: PurchaseOrder,
  user: Pick<Actor, "role"> | null | undefined,
  /** Ids of garment materials: a line of these with pieces needs its sizes. */
  garmentIds: ReadonlySet<string> = new Set(),
): string[] {
  if (receipt.status !== "draft") return ["This receipt is already posted."];
  if (!canPostReceipt(user)) return ["Only warehouse, sourcing or the founder can post a receipt."];
  if (!canReceive(po)) return [`${po.number} is ${po.status.replace("-", " ")}, so it cannot take a delivery.`];
  const problems: string[] = [];
  if (!receipt.lines.some((l) => l.qty > 0)) problems.push("Enter a quantity on at least one line.");
  if (receipt.lines.some((l) => !(l.qty >= 0))) problems.push("A quantity cannot be negative.");
  for (const rl of receipt.lines) {
    if (rl.sizes && rl.sizes.reduce((s, x) => s + x.qty, 0) !== rl.qty)
      problems.push(`The sizes of a garment line must add up to the ${rl.qty} pieces received.`);
    if (garmentIds.has(rl.materialId) && rl.qty > 0 && !(rl.sizes && rl.sizes.length > 0)) problems.push("A garment line needs its sizes.");
    if ((rl.damagedQty ?? 0) < 0 || (rl.shippedQty ?? 0) < 0) problems.push("Shipped and damaged pieces cannot be negative.");
    if ((rl.damagedQty ?? 0) > rl.qty) problems.push("Damaged can't be more than received.");
    const rolls = rollsProblem(rl);
    if (rolls) problems.push(rolls);
  }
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

/** The receipt lines as they go into stock (R1, R2). A line already in the material's unit, a garment and an empty line come back unchanged. */
export function withStockQty(
  lines: readonly ReceiptLine[],
  materials: readonly Pick<Material, "id" | "name" | "kind" | "uom" | "mPerKg" | "mPerRoll">[],
): Result<ReceiptLine[]> {
  const out: ReceiptLine[] = [];
  for (const line of lines) {
    const m = materials.find((x) => x.id === line.materialId);
    if (!m || m.kind === "garment" || m.uom === line.uom || !(line.qty > 0)) {
      out.push(line);
      continue;
    }
    const perUnit = convertExact(m, 1, line.uom, m.uom);
    if (perUnit === undefined) {
      const units = [line.uom, m.uom];
      const kept = `${m.name} is kept in ${m.uom}`;
      if (units.includes("pcs")) return { ok: false, error: `${kept} and cannot be received in ${line.uom}.` };
      const missing = units.includes("roll") && !m.mPerRoll ? "roll" : "kilo";
      return { ok: false, error: `${kept}. Add its metres in one ${missing} on the material before you receive it in ${line.uom}.` };
    }
    const inStock = (qty: number) => round3(convertExact(m, qty, line.uom, m.uom)!);
    const tooLittle = (qty: number): Result<ReceiptLine[]> => ({ ok: false, error: `${fmt(qty)} ${line.uom} of ${m.name} is too little to count in ${m.uom}.` });
    const rolls = line.rolls?.map((r) => ({ ...r, stockQty: inStock(r.qty) }));
    const empty = rolls?.find((r) => !(r.stockQty > 0));
    if (empty) return tooLittle(empty.qty);
    // the line is the sum of its rolls, so the two always agree
    const qty = rolls?.length ? round3(rolls.reduce((t, r) => t + r.stockQty, 0)) : inStock(line.qty);
    if (!(qty > 0)) return tooLittle(line.qty);
    out.push({ ...line, stock: { qty, uom: m.uom }, ...(rolls ? { rolls } : {}) });
  }
  return { ok: true, patch: out };
}

/** What a posted line put into stock; the line's own figure when no conversion was needed or it is an old receipt (R5). */
export const stockQtyOf = (l: Pick<ReceiptLine, "qty" | "stock">) => l.stock?.qty ?? l.qty;
export const stockUomOf = (l: Pick<ReceiptLine, "uom" | "stock">) => l.stock?.uom ?? l.uom;

/** Posts a draft receipt: adds each line's quantity to the PO and moves the PO status, with a history entry on both. */
export function postReceipt(receipt: Receipt, po: PurchaseOrder, user: Actor, at: string, garmentIds?: ReadonlySet<string>): { receipt: Receipt; po: PurchaseOrder } {
  const problems = receiptProblems(receipt, po, user, garmentIds);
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

/** Pieces the dispatch note said were sent that neither arrived good nor arrived damaged; 0 when no dispatch note was recorded. */
export const shortQty = (l: Pick<ReceiptLine, "qty" | "shippedQty" | "damagedQty">): number =>
  l.shippedQty === undefined ? 0 : Math.max(0, round2(l.shippedQty - l.qty - (l.damagedQty ?? 0)));

/** Short and damaged pieces across the receipt; a claim is worth raising when either is above zero. */
export function claimTotals(receipt: Pick<Receipt, "lines">): { short: number; damaged: number } {
  return {
    short: round2(receipt.lines.reduce((s, l) => s + shortQty(l), 0)),
    damaged: round2(receipt.lines.reduce((s, l) => s + (l.damagedQty ?? 0), 0)),
  };
}

/** Finance records where the carrier claim stands. */
export const canSetClaim = (user: Pick<Actor, "role"> | null | undefined) => can(user, "invoice.match");

/** A claim only moves forward: none, then claimed, then settled or written off. */
export const NEXT_CLAIMS: Record<ClaimStatus, readonly ClaimStatus[]> = { none: ["claimed"], claimed: ["settled", "written-off"], settled: [], "written-off": [] };

export function setClaim(receipt: Receipt, claim: ClaimStatus, user: Actor, at: string): Receipt {
  if (!canSetClaim(user)) throw new Error("Only finance, sourcing or the founder can change a carrier claim.");
  if (receipt.status !== "posted") throw new Error("Post the receipt before claiming from the carrier.");
  const { short, damaged } = claimTotals(receipt);
  if (short + damaged <= 0) throw new Error("Nothing is short or damaged on this receipt.");
  const from = receipt.claim ?? "none";
  if (!NEXT_CLAIMS[from].includes(claim)) throw new Error(`A claim that is ${from.replace("-", " ")} cannot go to ${claim.replace("-", " ")}.`);
  return { ...receipt, claim, history: [{ at, by: user.name, text: `Carrier claim: ${claim.replace("-", " ")}` }, ...receipt.history] };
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
