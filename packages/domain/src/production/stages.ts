import { z } from "zod";

export const STAGE_MODES = ["in-house", "job-work"] as const;

const STAGE_NAME = /^[a-z][a-z0-9 -]{0,29}$/;
const MAX_STAGES = 10;

export const StageDefSchema = z.object({
  name: z.string().regex(STAGE_NAME),
  mode: z.enum(STAGE_MODES),
  /** Standard minutes; stored and shown, not costed. */
  minutes: z.number().positive().finite().optional(),
});
export type StageDef = z.infer<typeof StageDefSchema>;

export const STANDARD_STAGES: readonly Readonly<StageDef>[] = Object.freeze(
  ["cut", "stitch", "finish", "pack"].map((name) => Object.freeze({ name, mode: "in-house" as const })),
);

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date");
const count = z.number().int().min(0);

/** Pieces of one stage sent to a jobber on a challan (E18). The pieces stay outside the stock ledger. */
export const StageJobSchema = z.object({
  id: z.string().min(1),
  challan: z.string().min(1),
  stage: z.string().min(1),
  jobberId: z.string().min(1),
  sentOn: day,
  qty: z.number().int().min(1),
  rate: z.number().positive().finite(),
  receipts: z.array(z.object({ on: day, good: count, rejected: count, by: z.string(), at: z.string() })),
  /** Set when the job is closed short: the pieces that never came back. */
  closed: z.object({ lost: count, reason: z.string() }).optional(),
  by: z.string(),
  at: z.string(),
});
export type StageJob = z.infer<typeof StageJobSchema>;

/** Good, rejected, lost and still-out pieces of one job; a job closed short has nothing out. */
export function jobFigures(job: StageJob): { good: number; rejected: number; lost: number; out: number } {
  const good = job.receipts.reduce((s, r) => s + r.good, 0);
  const rejected = job.receipts.reduce((s, r) => s + r.rejected, 0);
  return { good, rejected, lost: job.closed?.lost ?? 0, out: job.closed ? 0 : job.qty - good - rejected };
}

/** Pieces of a stage that are out with jobbers right now. */
export function stageOut(order: { jobs?: readonly StageJob[] }, stage: string): number {
  return (order.jobs ?? []).filter((j) => j.stage === stage).reduce((s, j) => s + jobFigures(j).out, 0);
}

/** The stage name with its first letter capitalised. */
export function stageLabel(name: string): string {
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** The stage list of a style or an order; absent means Standard. */
export function stagesOf(x: { stages?: readonly StageDef[] }): readonly Readonly<StageDef>[] {
  return x.stages ?? STANDARD_STAGES;
}

export function isStandard(list: readonly StageDef[]): boolean {
  return (
    list.length === STANDARD_STAGES.length &&
    list.every((s, i) => s.name === STANDARD_STAGES[i].name && s.mode === STANDARD_STAGES[i].mode && s.minutes === undefined)
  );
}

/** Plain sentences for everything wrong with a stage list; empty when it is fine. */
export function stageListProblems(list: readonly StageDef[]): string[] {
  if (list.length === 0) return ["Add at least one stage."];
  const problems: string[] = [];
  if (list.length > MAX_STAGES) problems.push("A stage list can have at most 10 stages.");
  const seen = new Set<string>();
  const twice = new Set<string>();
  for (const s of list) {
    if (!STAGE_NAME.test(s.name)) {
      problems.push("Stage names use lower-case letters, digits, spaces and hyphens, and start with a letter.");
      continue;
    }
    if (s.name === "final") problems.push("final is kept for the final inspection; choose another name.");
    if (seen.has(s.name) && !twice.has(s.name)) {
      twice.add(s.name);
      problems.push(`${stageLabel(s.name)} is in the list twice.`);
    }
    seen.add(s.name);
    if (s.minutes !== undefined && !(Number.isFinite(s.minutes) && s.minutes > 0)) {
      problems.push(`Standard minutes for ${stageLabel(s.name)} must be above 0.`);
    }
  }
  return [...new Set(problems)];
}

export type StageListKey = "standard" | "alternate";
export type StyleStageList = { key: StageListKey; name: string; stages: readonly Readonly<StageDef>[] };
type StyleStages = { stages?: readonly StageDef[]; altStages?: { name: string; stages: readonly StageDef[] } };

/** The lists an order of this style can pick from: Standard first, then the alternate if any. */
export function styleStageLists(style: StyleStages): StyleStageList[] {
  const lists: StyleStageList[] = [{ key: "standard", name: "Standard", stages: stagesOf(style) }];
  if (style.altStages) lists.push({ key: "alternate", name: style.altStages.name, stages: style.altStages.stages });
  return lists;
}

export function styleStageProblems(style: StyleStages): string[] {
  const problems = styleStageLists(style).flatMap((l) => stageListProblems(l.stages));
  if (style.altStages) {
    const alt = style.altStages.name.trim();
    if (alt.length < 1 || alt.length > 40) problems.push("Name the alternate list in 1 to 40 characters.");
    else if (alt.toLowerCase() === "standard") problems.push("The alternate list needs a name other than Standard.");
  }
  return [...new Set(problems)];
}
