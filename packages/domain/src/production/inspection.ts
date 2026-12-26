import { z } from "zod";

import { can } from "../access";
import { isRealDate } from "../dates";
import { nextNumber } from "../masters";
import { AttachmentSchema } from "../procurement/attachment";
import {
  HistoryEntrySchema,
  historyEntry,
  isoDate,
  recordFields,
  type Ctx,
  type Result,
} from "../procurement/requisition";
import { measurementOk, type Pom } from "./tech-pack";

export const INSPECTION_KINDS = ["mill", "incoming", "inline", "final", "warehouse"] as const;
export const INSPECTION_STATUSES = ["planned", "passed", "failed"] as const;
export const INSPECTION_OUTCOMES = ["rework", "send-back"] as const;
export const DEFECT_CLASSES = ["minor", "major", "critical"] as const;

export const DefectSchema = z.object({
  /** The shared defect type (E32.3). Optional only so that old inspections still open; a new result needs it. */
  typeId: z.string().min(1).optional(),
  class: z.enum(DEFECT_CLASSES),
  description: z.string(),
  qty: z.number().int().min(1),
  photo: AttachmentSchema.optional(),
});
export type Defect = z.infer<typeof DefectSchema>;

export const MeasurementSchema = z.object({
  pomCode: z.string().min(1),
  size: z.string().min(1),
  measured: z.number(),
});
export type Measurement = z.infer<typeof MeasurementSchema>;

export const InspectionSchema = z.object({
  ...recordFields,
  number: z.string().regex(/^INS-/),
  kind: z.enum(INSPECTION_KINDS),
  locationId: z.string().min(1),
  productionOrderId: z.string().min(1).optional(),
  poId: z.string().min(1).optional(),
  plannedOn: isoDate,
  lotSize: z.number().int().min(1),
  round: z.number().int().min(1),
  previousId: z.string().min(1).optional(),
  status: z.enum(INSPECTION_STATUSES),
  outcome: z.enum(INSPECTION_OUTCOMES).optional(),
  defects: z.array(DefectSchema),
  measurements: z.array(MeasurementSchema),
  evidence: z.array(AttachmentSchema),
  history: z.array(HistoryEntrySchema),
});
export type Inspection = z.infer<typeof InspectionSchema>;
export type NewInspection = Omit<Inspection, "id" | "createdAt" | "updatedAt">;
export type InspectionPatch = Pick<Inspection, "status" | "outcome" | "defects" | "measurements" | "evidence" | "history">;

export type AqlPlan = { codeLetter: string; sampleSize: number; accept: number; reject: number };

/** ISO 2859-1 general level II: lot range upper bound -> code letter. */
const CODE_LETTERS: readonly (readonly [number, string])[] = [
  [8, "A"], [15, "B"], [25, "C"], [50, "D"], [90, "E"], [150, "F"], [280, "G"], [500, "H"],
  [1200, "J"], [3200, "K"], [10000, "L"], [35000, "M"], [150000, "N"], [500000, "P"], [Infinity, "Q"],
];

/**
 * Normal single sampling, AQL 4.0, arrows resolved (ISO 2859-1 Table II-A; ADR-049 addendum 1).
 * A, B, C use n 3 (0/1); D, E use n 13 (1/2); N, P, Q follow the arrow up to M (n 315, 21/22).
 */
const AQL_4_0: Record<string, readonly [n: number, ac: number, re: number]> = {
  A: [3, 0, 1], B: [3, 0, 1], C: [3, 0, 1], D: [13, 1, 2], E: [13, 1, 2], F: [20, 2, 3], G: [32, 3, 4],
  H: [50, 5, 6], J: [80, 7, 8], K: [125, 10, 11], L: [200, 14, 15], M: [315, 21, 22],
  N: [315, 21, 22], P: [315, 21, 22], Q: [315, 21, 22],
};

/** The sampling plan for a lot, or null when the lot size is not a whole number above 0. */
export function aqlPlan(lotSize: number): AqlPlan | null {
  if (!Number.isInteger(lotSize) || lotSize <= 0) return null;
  const codeLetter = CODE_LETTERS.find(([max]) => lotSize <= max)![1];
  const [n, accept, reject] = AQL_4_0[codeLetter]!;
  return { codeLetter, sampleSize: Math.min(n, lotSize), accept, reject };
}

export type InspectionInput = Pick<
  Inspection,
  "kind" | "locationId" | "productionOrderId" | "poId" | "plannedOn" | "lotSize"
>;

export function planInspection(
  input: InspectionInput,
  ctx: Ctx,
  all: readonly Pick<Inspection, "number">[],
): Result<NewInspection> {
  if (!can(ctx.user, "inspection.manage")) return { ok: false, error: "You cannot plan inspections." };
  if (!input.productionOrderId && !input.poId) return { ok: false, error: "Pick the production order or purchase order to inspect." };
  if (!aqlPlan(input.lotSize)) return { ok: false, error: "The lot size must be a whole number above 0." };
  if (!isoDate.safeParse(input.plannedOn).success || !isRealDate(input.plannedOn)) return { ok: false, error: "Pick a date." };
  if (!input.locationId.trim()) return { ok: false, error: "Pick where the inspection happens." };
  return {
    ok: true,
    patch: {
      number: nextNumber("INS", all.map((i) => i.number)),
      kind: input.kind,
      locationId: input.locationId,
      productionOrderId: input.productionOrderId,
      poId: input.poId,
      plannedOn: input.plannedOn,
      lotSize: input.lotSize,
      round: 1,
      status: "planned",
      defects: [],
      measurements: [],
      evidence: [],
      history: [historyEntry(ctx, `${ctx.user.name} planned the inspection.`)],
    },
  };
}

export type InspectionResultInput = {
  defects: Defect[];
  measurements: Measurement[];
  evidence: Inspection["evidence"];
  outcome?: Inspection["outcome"];
};

export type DefectCounts = { critical: number; major: number; minor: number };
type JudgementInput = Pick<InspectionResultInput, "defects" | "measurements">;

/** Defect units per class; every out-of-tolerance measurement adds 1 to major. Measurements of unknown POMs are ignored. */
export function defectCounts(
  defects: readonly Defect[],
  measurements: readonly Measurement[],
  poms: readonly Pom[],
): DefectCounts {
  const sum = (c: Defect["class"]) => defects.filter((d) => d.class === c).reduce((s, d) => s + d.qty, 0);
  let outOfTolerance = 0;
  for (const m of measurements) {
    const pom = poms.find((p) => p.code === m.pomCode);
    if (pom && !measurementOk(pom, m.size, m.measured)) outOfTolerance += 1;
  }
  return { critical: sum("critical"), major: sum("major") + outOfTolerance, minor: sum("minor") };
}

/** The result the AQL plan gives for what is entered so far. A lot size with no plan is suggested as failed. */
export function suggestResult(
  insp: Pick<Inspection, "lotSize">,
  input: JudgementInput,
  poms: readonly Pom[],
): "passed" | "failed" {
  const plan = aqlPlan(insp.lotSize);
  if (!plan) return "failed";
  const c = defectCounts(input.defects, input.measurements, poms);
  return c.critical > 0 || c.major > plan.accept || c.minor > plan.accept ? "failed" : "passed";
}

/** One sentence per defect with no type, naming it by its place in the list (E32.3 R1). */
const untypedDefects = (defects: readonly Defect[]) =>
  defects.flatMap((d, i) => (d.typeId ? [] : [`Pick the type of defect ${i + 1}.`]));

/** Plain sentences for what still blocks recording the result. Empty = ready. */
export function missingForRecord(
  insp: Pick<Inspection, "lotSize">,
  input: JudgementInput & Pick<InspectionResultInput, "evidence" | "outcome">,
  poms: readonly Pom[],
): string[] {
  const out: string[] = [];
  if (input.evidence.length < 1) out.push("Attach at least one photo or document as evidence.");
  out.push(...untypedDefects(input.defects));
  const bare = input.defects.filter((d) => d.class !== "minor" && !d.photo).length;
  if (bare > 0) out.push(`${bare === 1 ? "A major or critical defect needs" : `${bare} major or critical defects need`} a photo.`);
  for (const pom of poms) {
    if (!input.measurements.some((m) => m.pomCode === pom.code)) out.push(`Measure ${pom.name} (${pom.code}).`);
  }
  const failed = suggestResult(insp, input, poms) === "failed";
  if (failed && !input.outcome) out.push("Pick an outcome for the failed inspection: rework or send back.");
  if (!failed && input.outcome) out.push("A passed inspection takes no outcome; clear it.");
  const unknown = [...new Set(input.measurements.map((m) => m.pomCode))].filter((c) => !poms.some((p) => p.code === c));
  for (const code of unknown) out.push(`Measurement ${code} is not on the tech pack.`);
  return out;
}

export function recordResult(
  insp: Inspection,
  input: InspectionResultInput,
  poms: readonly Pom[],
  ctx: Ctx,
): Result<InspectionPatch> {
  if (!can(ctx.user, "inspection.record")) return { ok: false, error: "You cannot record inspection results." };
  if (insp.round >= 2 && !can(ctx.user, "inspection.reinspect")) return { ok: false, error: "Only quality control can record a re-inspection." };
  if (insp.status !== "planned") return { ok: false, error: "Only a planned inspection can take a result." };
  const plan = aqlPlan(insp.lotSize);
  if (!plan) return { ok: false, error: "The lot size must be a whole number above 0." };
  if (input.defects.some((d) => !Number.isInteger(d.qty) || d.qty < 1)) return { ok: false, error: "Defect quantities must be whole numbers of 1 or more." };
  if (input.measurements.some((m) => !Number.isFinite(m.measured))) return { ok: false, error: "Every measurement needs a number." };
  if (input.evidence.length < 1) return { ok: false, error: "Attach at least one photo or document as evidence." };
  const [untyped] = untypedDefects(input.defects);
  if (untyped) return { ok: false, error: untyped };
  if (input.defects.some((d) => d.class !== "minor" && !d.photo)) return { ok: false, error: "Every major or critical defect needs a photo." };
  for (const pom of poms) {
    if (!input.measurements.some((m) => m.pomCode === pom.code)) return { ok: false, error: `Measure ${pom.name} (${pom.code}).` };
  }
  for (const m of input.measurements) {
    if (!poms.some((p) => p.code === m.pomCode)) return { ok: false, error: `Measurement ${m.pomCode} is not on the tech pack.` };
  }
  const failed = suggestResult(insp, input, poms) === "failed";

  if (failed && !input.outcome) return { ok: false, error: "A failed inspection needs an outcome: rework or send back." };
  if (!failed && input.outcome) return { ok: false, error: "A passed inspection has no outcome." };
  return {
    ok: true,
    patch: {
      status: failed ? "failed" : "passed",
      outcome: failed ? input.outcome : undefined,
      defects: input.defects,
      measurements: input.measurements,
      evidence: input.evidence,
      history: [
        ...insp.history,
        historyEntry(ctx, `${ctx.user.name} recorded the result: ${failed ? `failed, ${input.outcome}` : "passed"}.`),
      ],
    },
  };
}

/** Round + 1 of a failed inspection sent to rework. Refused when a later round already exists. */
export function newReinspection(
  failed: Inspection,
  ctx: Ctx,
  plannedOn: string,
  all: readonly Pick<Inspection, "number" | "previousId">[],
): Result<NewInspection> {
  if (!can(ctx.user, "inspection.reinspect")) return { ok: false, error: "Only quality control can start a re-inspection." };
  if (failed.status !== "failed" || failed.outcome !== "rework") return { ok: false, error: "Only a failed inspection sent to rework can be inspected again." };
  if (all.some((i) => i.previousId === failed.id)) return { ok: false, error: "This inspection already has a later round." };
  if (!isoDate.safeParse(plannedOn).success || !isRealDate(plannedOn)) return { ok: false, error: "Pick a date." };
  return {
    ok: true,
    patch: {
      number: nextNumber("INS", all.map((i) => i.number)),
      kind: failed.kind,
      locationId: failed.locationId,
      productionOrderId: failed.productionOrderId,
      poId: failed.poId,
      plannedOn,
      lotSize: failed.lotSize,
      round: failed.round + 1,
      previousId: failed.id,
      status: "planned",
      defects: [],
      measurements: [],
      evidence: [],
      history: [historyEntry(ctx, `${ctx.user.name} planned round ${failed.round + 1}.`)],
    },
  };
}

/** Garments passed in final inspection for an order; each chain of rounds counts once, by its latest round. */
export function finalPassedQty(
  productionOrderId: string,
  inspections: readonly Pick<Inspection, "id" | "kind" | "productionOrderId" | "previousId" | "status" | "lotSize">[],
): number {
  const finals = inspections.filter((i) => i.kind === "final" && i.productionOrderId === productionOrderId);
  const superseded = new Set(finals.map((i) => i.previousId).filter(Boolean));
  return finals.filter((i) => !superseded.has(i.id) && i.status === "passed").reduce((s, i) => s + i.lotSize, 0);
}
