import { z } from "zod";

import { can } from "../access";
import { isRealDate, isoDayMs } from "../dates";
import { nextNumber, type Material } from "../masters";
import { LATE_REASONS, LATE_REASON_LABELS, daysPast, isJobWork, type PurchaseOrder } from "../procurement/purchase-order";
import { HistoryEntrySchema, historyEntry, isoDate, recordFields, type Ctx, type Result } from "../procurement/requisition";
import { STYLE_SIZES, parseSkuId, type StyleSize } from "../product/style";
import type { Order } from "../sales/order";
import { STANDARD_STAGES, StageDefSchema, StageJobSchema, isStandard, stageLabel, stageOut, stagesOf, styleStageLists, type StageDef, type StageListKey } from "./stages";

export const FABRIC_BY = ["enzi", "factory", "mixed"] as const;
export type FabricBy = (typeof FABRIC_BY)[number];

export const SUPPLY_MODES = ["to-order", "to-stock"] as const;
export type SupplyMode = (typeof SUPPLY_MODES)[number];
export const SUPPLY_LABELS: Record<SupplyMode, string> = { "to-order": "Make to order", "to-stock": "Make to stock" };

export const PRODUCTION_STATUSES = ["planned", "in-production", "closed"] as const;
export type ProductionStatus = (typeof PRODUCTION_STATUSES)[number];

export const STAGES = ["cut", "stitch", "finish", "pack"] as const;
/** A stage name from the order's list (Standard: cut, stitch, finish, pack). */
export type Stage = string;
/** A stage report is for a stage of the order's list; a late reason can also be for the ex-factory date. */
export type DueStage = string;

/** One date per stage name, plus the final inspection and ex-factory. */
export const PlanSchema = z.object({ final: isoDate, exFactory: isoDate }).catchall(isoDate);
export type Plan = z.infer<typeof PlanSchema>;

const count = z.number().int().min(0);

export const StageReportSchema = z.object({
  stage: z.string().min(1),
  on: isoDate,
  in: count,
  good: count,
  rejected: count,
  done: z.boolean().optional(),
  note: z.string(),
  by: z.string(),
  at: z.string(),
});
export type StageReport = z.infer<typeof StageReportSchema>;

export const StageLateReasonSchema = z.object({ reason: z.enum(LATE_REASONS), note: z.string().optional(), by: z.string(), at: z.string() });
export type StageLateReason = z.infer<typeof StageLateReasonSchema>;

export const ProductionOrderSchema = z.object({
  ...recordFields,
  number: z.string().min(1),
  poId: z.string().min(1),
  poLineId: z.string().min(1),
  styleId: z.string().min(1),
  colourCode: z.string().min(1),
  techPackId: z.string().min(1),
  techPackVersion: z.number().int().min(1),
  fabricBy: z.enum(FABRIC_BY),
  /** Pieces per size; adds up to the PO line quantity. */
  sizeRatio: z.array(z.object({ size: z.enum(STYLE_SIZES), qty: count })).min(1),
  /** The stage list copied from the style when the order was made; absent means Standard. */
  stages: z.array(StageDefSchema).min(1).optional(),
  /** Made for one customer order or for stock; absent means to-stock. */
  supply: z.enum(SUPPLY_MODES).optional(),
  /** The web order a to-order run is made for; never set on to-stock. */
  salesOrderId: z.string().min(1).optional(),
  plan: PlanSchema,
  /** New finish dates, oldest first; `plan.exFactory` never changes (ADR-251). Absent means none. */
  revisions: z
    .array(z.object({ exFactory: isoDate, from: isoDate, reason: z.enum(LATE_REASONS), note: z.string().optional(), by: z.string(), at: z.string() }))
    .optional(),
  /** Append-only. */
  reports: z.array(StageReportSchema),
  /** Pieces sent to jobbers (E18); absent means none. */
  jobs: z.array(StageJobSchema).optional(),
  lateReasons: z.record(z.string(), StageLateReasonSchema),
  status: z.enum(PRODUCTION_STATUSES),
  /** Set once, when the order is closed. */
  closeOut: z
    .object({
      /** One per roll or loose material; `consumed` is used plus wasted (ADR-252). Rows saved earlier have no roll or waste. */
      rows: z.array(z.object({ materialId: z.string().min(1), lotId: z.string().min(1).optional(), consumed: z.number().min(0), wasted: z.number().min(0).optional() })),
      /** Good pieces received when the order was closed (R9). */
      pieces: z.number().min(0).optional(),
      closedBy: z.string(),
      closedAt: z.string(),
    })
    .optional(),
  /** Set once, when the order is written off as a loss (E19); the status is then closed. */
  writeOff: z
    .object({
      reason: z.string().min(1),
      toLocationId: z.string().min(1),
      back: z.array(z.object({ materialId: z.string().min(1), qty: z.number().min(0) })),
      written: z.array(z.object({ materialId: z.string().min(1), qty: z.number().min(0) })),
      by: z.string(),
      at: z.string(),
    })
    .optional(),
  history: z.array(HistoryEntrySchema),
});
export type ProductionOrder = z.infer<typeof ProductionOrderSchema>;

const NOT_ALLOWED = "Only sourcing or the founder can do that.";

// ---- size ratio ----

const sizeIndex = (s: string) => (STYLE_SIZES as readonly string[]).indexOf(s);

/** Splits `total` pieces over the sizes by their parts, largest remainder; ties go to the earlier size (XS first). Sums to `total` exactly. */
export function piecesFromRatio(
  parts: readonly { size: StyleSize; parts: number }[],
  total: number,
  styleSizes: readonly StyleSize[] = STYLE_SIZES,
): Result<{ size: StyleSize; qty: number }[]> {
  if (!Number.isInteger(total) || total <= 0) return { ok: false, error: "The total must be a whole number above zero." };
  for (const p of parts) {
    if (sizeIndex(p.size) < 0 || !styleSizes.includes(p.size)) return { ok: false, error: `Size ${p.size} is not one of this style's sizes.` };
    if (!Number.isFinite(p.parts) || p.parts < 0) return { ok: false, error: "Parts cannot be negative." };
  }
  if (new Set(parts.map((p) => p.size)).size !== parts.length) return { ok: false, error: "Each size can appear only once." };
  const sum = parts.reduce((s, p) => s + p.parts, 0);
  if (sum <= 0) return { ok: false, error: "Give at least one size some parts." };
  const rows = parts
    .map((p) => {
      const exact = (p.parts * total) / sum;
      return { size: p.size, qty: Math.floor(exact + 1e-9), rem: exact - Math.floor(exact + 1e-9) };
    })
    .sort((a, b) => sizeIndex(a.size) - sizeIndex(b.size));
  let left = total - rows.reduce((s, r) => s + r.qty, 0);
  const byRemainder = [...rows].sort((a, b) => b.rem - a.rem || sizeIndex(a.size) - sizeIndex(b.size));
  for (const r of byRemainder) {
    if (left <= 0) break;
    if (r.rem > 1e-9) {
      r.qty += 1;
      left -= 1;
    }
  }
  // Float noise guard: hand any leftover to the earliest sizes that have parts.
  for (const r of rows) {
    if (left <= 0) break;
    if (parts.find((p) => p.size === r.size)!.parts > 0) {
      r.qty += 1;
      left -= 1;
    }
  }
  return { ok: true, patch: rows.map(({ size, qty }) => ({ size, qty })) };
}

// ---- plan (T&A) ----

/** Days before ex-factory for the Standard stages and the final inspection (ADR-048). */
const PLAN_OFFSETS: Record<string, number> = { cut: 21, stitch: 10, finish: 7, pack: 3, final: 2 };

function localShift(day: string, days: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const t = new Date(y, m - 1, d - days);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
}

/** The time-and-action plan counted back from the ex-factory date. Standard keeps the ADR-048 offsets; another list spreads its stages evenly from 21 to 3 days before. Throws one sentence for an unreal date. */
export function defaultPlan(exFactory: string, stages: readonly StageDef[] = STANDARD_STAGES): Plan {
  if (!isRealDate(exFactory)) throw new Error("Give the ex-factory date as a real date, YYYY-MM-DD.");
  const n = stages.length;
  const plan: Record<string, string> = {};
  stages.forEach((s, k) => {
    const days = isStandard(stages) ? PLAN_OFFSETS[s.name] : n === 1 ? 3 : Math.round(21 - (18 * k) / (n - 1));
    plan[s.name] = localShift(exFactory, days);
  });
  return { ...plan, final: localShift(exFactory, PLAN_OFFSETS.final), exFactory };
}

/** Every problem with a plan, one sentence each; empty when fine. */
export function planProblems(plan: Plan, stages: readonly StageDef[] = STANDARD_STAGES): string[] {
  const keys = [...stages.map((s) => s.name), "final", "exFactory"];
  const label = (k: string) => (k === "final" ? "Final inspection" : k === "exFactory" ? "Ex-factory" : stageLabel(k));
  const out: string[] = [];
  for (const k of keys) if (!isRealDate(plan[k])) out.push(`${label(k)} date is not a real date.`);
  for (let i = 1; i < keys.length; i++) {
    const [a, b] = [keys[i - 1], keys[i]];
    if (isRealDate(plan[a]) && isRealDate(plan[b]) && plan[a] > plan[b]) out.push(`${label(a)} cannot be after ${label(b).toLowerCase()}.`);
  }
  return out;
}

// ---- create ----

export type NewProductionOrderInput = {
  po: Pick<PurchaseOrder, "id" | "kind" | "status" | "lines" | "components" | "number">;
  poLineId: string;
  material: Pick<Material, "kind" | "styleCode" | "colourCode">;
  style: { id: string; code: string; sizes: readonly StyleSize[]; stages?: readonly StageDef[]; altStages?: { name: string; stages: readonly StageDef[] } };
  /** Which of the style's stage lists the order follows; Standard when absent. */
  stageList?: StageListKey;
  techPack: { id: string; version: number; status: string };
  bulkSampleApproved: boolean;
  /** Made to order or to stock; to stock when absent. */
  supply?: SupplyMode;
  /** The customer order a to-order run is made for; ignored for to-stock. */
  salesOrder?: Pick<Order, "id" | "number" | "lines">;
  fabricBy: FabricBy;
  /** Pieces per size. */
  sizeRatio: readonly { size: StyleSize; qty: number }[];
  plan: Plan;
  /** Orders already made, to refuse a second one for the same line. */
  existing: readonly Pick<ProductionOrder, "poId" | "poLineId" | "number">[];
};

const BLOCKED_PO: Partial<Record<PurchaseOrder["status"], string>> = {
  draft: "is still a draft",
  "pending-approval": "is waiting for approval",
  cancelled: "was cancelled",
  received: "is already received",
  closed: "is closed",
};

export function createProductionOrder(input: NewProductionOrderInput, ctx: Ctx): Result<Omit<ProductionOrder, "id" | "createdAt" | "updatedAt">> {
  if (!can(ctx.user, "production.manage")) return { ok: false, error: NOT_ALLOWED };
  const { po, material, style, techPack } = input;
  if (!isJobWork(po)) return { ok: false, error: `${po.number} is not a job-work order, so it cannot be planned for production.` };
  const blocked = BLOCKED_PO[po.status];
  if (blocked) return { ok: false, error: `${po.number} ${blocked}, so it cannot be planned for production.` };
  const line = po.lines.find((l) => l.id === input.poLineId);
  if (!line) return { ok: false, error: `${po.number} has no such line.` };
  if (material.kind !== "garment" || !material.styleCode || !material.colourCode || material.styleCode !== style.code) {
    return { ok: false, error: "This line is not a garment linked to a style." };
  }
  if (techPack.status !== "approved") return { ok: false, error: "The tech pack has to be approved first." };
  if (!input.bulkSampleApproved) return { ok: false, error: "There is no approved bulk sample for this tech pack version yet." };
  if (input.existing.some((o) => o.poId === po.id && o.poLineId === line.id)) return { ok: false, error: "This line already has a production order." };

  const seen = new Set<string>();
  let total = 0;
  for (const r of input.sizeRatio) {
    if (!style.sizes.includes(r.size)) return { ok: false, error: `Size ${r.size} is not one of this style's sizes.` };
    if (seen.has(r.size)) return { ok: false, error: "Each size can appear only once." };
    seen.add(r.size);
    if (!Number.isInteger(r.qty) || r.qty < 0) return { ok: false, error: "Pieces per size must be whole numbers, zero or more." };
    total += r.qty;
  }
  if (input.sizeRatio.length === 0 || total !== line.qty) return { ok: false, error: `The sizes add up to ${total}, but the order line is for ${line.qty}.` };

  const list = styleStageLists(style).find((l) => l.key === (input.stageList ?? "standard"));
  if (!list) return { ok: false, error: "This style has no alternate stage list." };

  const toOrder = input.supply === "to-order";
  const so = input.salesOrder;
  if (toOrder) {
    if (!so) return { ok: false, error: "Choose the customer order this is made for." };
    const open = so.lines.some((l) => {
      const sku = parseSkuId(l.skuId);
      return sku?.styleCode === style.code && sku.colourCode === material.colourCode && l.qty - l.cancelledQty - l.shippedQty > 0;
    });
    if (!open) return { ok: false, error: `${so.number} has no open pieces of this style and colour.` };
  }

  const problems = planProblems(input.plan, list.stages);
  if (problems.length) return { ok: false, error: problems[0] };

  if (input.fabricBy !== "factory" && !po.components?.length) {
    return { ok: false, error: "Fabric supplied by ENZI needs at least one material component on the order." };
  }
  if (input.fabricBy === "factory" && po.components?.length) {
    return { ok: false, error: "The factory buys the fabric, but this order lists materials ENZI supplies. Choose ENZI or mixed, or remove the components." };
  }

  const number = nextNumber("PRD", input.existing.map((o) => o.number));
  return {
    ok: true,
    patch: {
      number,
      poId: po.id,
      poLineId: line.id,
      styleId: style.id,
      colourCode: material.colourCode,
      techPackId: techPack.id,
      techPackVersion: techPack.version,
      fabricBy: input.fabricBy,
      sizeRatio: input.sizeRatio.map((r) => ({ size: r.size, qty: r.qty })),
      stages: list.stages.map((s) => ({ ...s })),
      supply: toOrder ? "to-order" : "to-stock",
      ...(toOrder ? { salesOrderId: so!.id } : {}),
      plan: Object.fromEntries([...list.stages.map((x) => x.name), "final", "exFactory"].map((k) => [k, input.plan[k]])) as Plan,
      reports: [],
      lateReasons: {},
      status: "planned",
      history: [historyEntry(ctx, `${ctx.user.name} planned production ${number} for ${po.number}${toOrder ? `, made to order for ${so!.number}` : ""}.`)],
    },
  };
}

// ---- stage reports ----

export type StageReportInput = { stage: Stage; on: string; in: number; good: number; rejected: number; done?: boolean; note?: string };
export type StageReportPatch = Pick<ProductionOrder, "reports" | "status" | "history">;

const sum = (order: Pick<ProductionOrder, "reports">, stage: Stage, key: "in" | "good" | "rejected") =>
  order.reports.filter((r) => r.stage === stage).reduce((s, r) => s + r[key], 0);

export const stageDone = (order: Pick<ProductionOrder, "reports">, stage: Stage) => order.reports.some((r) => r.stage === stage && r.done);

/** Appends a stage report. `tolerance` is a fraction (0.02 = 2 %) allowed over the PO line quantity when cutting. The first report ever also asks the caller to move the PO to in-production. */
export function addStageReport(
  order: ProductionOrder,
  report: StageReportInput,
  ctx: Ctx,
  today: string,
  tolerance = 0,
): Result<StageReportPatch & { movePoToInProduction: boolean }> {
  if (!can(ctx.user, "production.manage")) return { ok: false, error: NOT_ALLOWED };
  if (order.status === "closed") return { ok: false, error: `${order.number} is closed, so nothing more can be reported.` };
  const names = stagesOf(order).map((s) => s.name);
  if (!names.includes(report.stage)) {
    const choices = names.length > 1 ? `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}` : names[0];
    return { ok: false, error: `Choose ${choices}.` };
  }
  if (![report.in, report.good, report.rejected].every((n) => Number.isInteger(n) && n >= 0)) return { ok: false, error: "Quantities must be whole numbers, zero or more." };
  if (!isRealDate(report.on)) return { ok: false, error: "Give the day as a real date, YYYY-MM-DD." };
  if (report.on > today) return { ok: false, error: "A report cannot be dated in the future." };
  if (stageDone(order, report.stage)) return { ok: false, error: `The ${report.stage} stage is already marked done.` };
  if (report.done) {
    const stillOut = stageOut(order, report.stage);
    if (stillOut > 0) {
      const name = stageLabel(report.stage).toLowerCase();
      return { ok: false, error: `${stillOut.toLocaleString("en-IN")} ${name} pieces are still out with jobbers; receive them or close the jobs short before marking ${name} done.` };
    }
  }
  if (report.good + report.rejected > report.in) return { ok: false, error: "Good plus rejected cannot be more than what went in." };

  const totalIn = sum(order, report.stage, "in") + report.in;
  const at = names.indexOf(report.stage);
  const out = stageOut(order, report.stage);
  if (at === 0) {
    const planned = order.sizeRatio.reduce((s, r) => s + r.qty, 0);
    const cap = Math.floor(planned * (1 + tolerance) + 1e-9);
    if (totalIn + out > cap) return { ok: false, error: `${report.stage === "cut" ? "Cutting" : `${stageLabel(report.stage)} taking in`} ${totalIn + out} pieces is more than the ${cap} allowed for this order.` };
  } else {
    const prev = names[at - 1];
    const available = sum(order, prev, "good");
    if (totalIn + out > available) {
      const n = (x: number) => x.toLocaleString("en-IN");
      return {
        ok: false,
        error: out > 0
          ? `Only ${n(available)} good pieces came out of ${prev} and ${n(out)} are out with jobbers, so ${report.stage} cannot take in ${n(totalIn)}.`
          : `Only ${available} good pieces came out of ${prev}, so ${report.stage} cannot take in ${totalIn}.`,
      };
    }
  }

  const entry: StageReport = {
    stage: report.stage,
    on: report.on,
    in: report.in,
    good: report.good,
    rejected: report.rejected,
    ...(report.done ? { done: true } : {}),
    note: report.note?.trim() ?? "",
    by: ctx.user.name,
    at: ctx.at,
  };
  const text = `${ctx.user.name} reported ${report.stage}: ${report.good} good, ${report.rejected} rejected of ${report.in}${report.done ? "; stage done" : ""}.`;
  return {
    ok: true,
    patch: {
      reports: [...order.reports, entry],
      status: "in-production",
      history: [...order.history, historyEntry(ctx, text)],
      movePoToInProduction: order.reports.length === 0,
    },
  };
}

/** In, good and rejected pieces per stage of the order's list, every stage always present. */
export function wipByStage(order: Pick<ProductionOrder, "reports" | "stages">): Record<Stage, { in: number; good: number; rejected: number }> {
  const out: Record<Stage, { in: number; good: number; rejected: number }> = {};
  for (const { name: s } of stagesOf(order)) out[s] = { in: sum(order, s, "in"), good: sum(order, s, "good"), rejected: sum(order, s, "rejected") };
  return out;
}

// ---- finish date ----

/** The finish date in force: the last revision, else the plan. */
export const exFactoryNow = (o: Pick<ProductionOrder, "plan" | "revisions">): string => o.revisions?.at(-1)?.exFactory ?? o.plan.exFactory;

/** Records a new finish date with a late reason (R6). Refused on a closed order. */
export function reviseFinish(
  o: ProductionOrder,
  i: { exFactory: string; reason: StageLateReason["reason"]; note?: string },
  ctx: Ctx,
  today: string,
): Result<Pick<ProductionOrder, "revisions" | "history">> {
  if (!can(ctx.user, "production.manage")) return { ok: false, error: NOT_ALLOWED };
  if (o.status === "closed") return { ok: false, error: `${o.number} is closed, so its finish date cannot change.` };
  const from = exFactoryNow(o);
  if (!isRealDate(i.exFactory)) return { ok: false, error: "Give the new finish date as a real date, YYYY-MM-DD." };
  if (i.exFactory < today) return { ok: false, error: "The new finish date cannot be before today." };
  if (i.exFactory === from) return { ok: false, error: "That is already the finish date." };
  if ((isoDayMs(i.exFactory) - isoDayMs(o.plan.exFactory)) / 86_400_000 > 365) {
    return { ok: false, error: "The new finish date can be at most 365 days after the first one." };
  }
  if (!(LATE_REASONS as readonly string[]).includes(i.reason)) return { ok: false, error: "Choose one of the listed reasons." };
  const note = i.note?.trim() || undefined;
  if (i.reason === "other" && !note) return { ok: false, error: "Say what the reason is when you choose Other." };
  const text = `New finish date ${i.exFactory}, was ${from}: ${LATE_REASON_LABELS[i.reason]}${note ? ` (${note})` : ""}`;
  return {
    ok: true,
    patch: {
      revisions: [...(o.revisions ?? []), { exFactory: i.exFactory, from, reason: i.reason, ...(note ? { note } : {}), by: ctx.user.name, at: ctx.at }],
      history: [...o.history, historyEntry(ctx, text)],
    },
  };
}

// ---- late ----

/** Stages of the order's list past their planned day and not done, plus ex-factory past the date in force; a closed order has none. */
export function lateStages(order: Pick<ProductionOrder, "plan" | "revisions" | "reports" | "status" | "stages">, today: string): { stage: DueStage; due: string; daysLate: number }[] {
  const out: { stage: DueStage; due: string; daysLate: number }[] = [];
  if (order.status === "closed") return out;
  const check = (stage: DueStage) => {
    const due = stage === "exFactory" ? exFactoryNow(order) : order.plan[stage];
    if (isRealDate(due) && due < today) out.push({ stage, due, daysLate: daysPast(due, today) });
  };
  for (const { name: s } of stagesOf(order)) if (!stageDone(order, s)) check(s);
  check("exFactory");
  return out;
}

export function recordStageLateReason(
  order: ProductionOrder,
  stage: DueStage,
  input: { reason: StageLateReason["reason"]; note?: string },
  ctx: Ctx,
  today: string,
): Result<Pick<ProductionOrder, "lateReasons" | "history">> {
  if (!can(ctx.user, "production.manage")) return { ok: false, error: NOT_ALLOWED };
  if (order.status === "closed") return { ok: false, error: `${order.number} is closed, so there is no late reason to record.` };
  if (!lateStages(order, today).some((l) => l.stage === stage)) return { ok: false, error: `${stage === "exFactory" ? "Ex-factory" : `The ${stage} stage`} is not late, so there is no reason to record.` };
  if (!(LATE_REASONS as readonly string[]).includes(input.reason)) return { ok: false, error: "Choose one of the listed reasons." };
  const note = input.note?.trim() || undefined;
  if (input.reason === "other" && !note) return { ok: false, error: "Say what the reason is when you choose Other." };
  const text = `Late ${stage}: ${LATE_REASON_LABELS[input.reason]}${note ? ` (${note})` : ""}`;
  return {
    ok: true,
    patch: {
      lateReasons: { ...order.lateReasons, [stage]: { reason: input.reason, ...(note ? { note } : {}), by: ctx.user.name, at: ctx.at } },
      history: [...order.history, historyEntry(ctx, text)],
    },
  };
}
