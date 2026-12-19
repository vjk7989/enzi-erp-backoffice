import { can } from "../access";
import { isRealDate } from "../dates";
import { nextNumber, type Supplier } from "../masters";
import { historyEntry, type Ctx, type Result } from "../procurement/requisition";
import { addStageReport, stageDone, type ProductionOrder } from "./order";
import { jobFigures, stageLabel, stagesOf, type StageDef, type StageJob } from "./stages";

const NOT_ALLOWED = "Only sourcing or the founder can do that.";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const n = (x: number) => x.toLocaleString("en-IN");
const rupees = (x: number) => `₹${Number.isInteger(x) ? x : x.toFixed(2)}`;
const longDay = (d: string) => `${Number(d.slice(8))} ${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;

export type Jobber = Pick<Supplier, "id" | "name" | "kind" | "currency" | "status">;
export type JobPatch = Pick<ProductionOrder, "reports" | "status" | "history"> & { jobs: StageJob[]; movePoToInProduction: boolean };

export type StageBoardRow = {
  name: string;
  label: string;
  mode: StageDef["mode"];
  ready: number;
  in: number;
  good: number;
  rejected: number;
  out: number;
  jobs: (StageJob & { good: number; rejected: number; lost: number; out: number })[];
};

const total = (order: Pick<ProductionOrder, "reports">, stage: string, key: "in" | "good") =>
  order.reports.filter((r) => r.stage === stage).reduce((s, r) => s + r[key], 0);

/** Pieces of a stage that can still be sent: first stage from planned plus tolerance, the others from the previous stage's good pieces, less what went in and what is out. */
function readyOf(order: ProductionOrder, stage: string, tolerance: number): number {
  const names = stagesOf(order).map((s) => s.name);
  const at = names.indexOf(stage);
  const jobs = (order.jobs ?? []).filter((j) => j.stage === stage);
  const out = jobs.reduce((s, j) => s + jobFigures(j).out, 0);
  const source =
    at === 0
      ? Math.floor(order.sizeRatio.reduce((s, r) => s + r.qty, 0) * (1 + tolerance) + 1e-9)
      : total(order, names[at - 1], "good");
  return Math.max(0, source - total(order, stage, "in") - out);
}

/** One row per stage of the order's list, with its jobs. */
export function stageBoard(order: ProductionOrder, tolerance = 0): StageBoardRow[] {
  return stagesOf(order).map((s) => {
    const jobs = (order.jobs ?? []).filter((j) => j.stage === s.name).map((j) => ({ ...j, ...jobFigures(j) }));
    return {
      name: s.name,
      label: stageLabel(s.name),
      mode: s.mode,
      ready: readyOf(order, s.name, tolerance),
      in: total(order, s.name, "in"),
      good: total(order, s.name, "good"),
      rejected: order.reports.filter((r) => r.stage === s.name).reduce((x, r) => x + r.rejected, 0),
      out: jobs.reduce((x, j) => x + j.out, 0),
      jobs,
    };
  });
}

/** Jobs of the order that still have pieces out. */
export function jobsOut(order: Pick<ProductionOrder, "jobs">): StageJob[] {
  return (order.jobs ?? []).filter((j) => jobFigures(j).out > 0);
}

/** The rate of the latest job for this jobber and stage on any order; undefined when there is none. */
export function lastJobRate(orders: readonly Pick<ProductionOrder, "jobs">[], jobberId: string, stage: string): number | undefined {
  let best: StageJob | undefined;
  for (const o of orders)
    for (const j of o.jobs ?? []) {
      if (j.jobberId !== jobberId || j.stage !== stage) continue;
      if (!best || j.sentOn > best.sentOn || (j.sentOn === best.sentOn && j.at >= best.at)) best = j;
    }
  return best?.rate;
}

export type SendInput = { stage: string; jobberId: string; qty: number; rate: number; on: string };
export type SendContext = {
  jobbers: readonly Jobber[];
  /** Every challan number on every order. */
  challans: readonly string[];
  ctx: Ctx;
  today: string;
  tolerance?: number;
};

export function sendToJobber(order: ProductionOrder, input: SendInput, c: SendContext): Result<JobPatch> {
  const { ctx, today } = c;
  if (!can(ctx.user, "production.manage")) return { ok: false, error: NOT_ALLOWED };
  if (order.status === "closed") return { ok: false, error: `${order.number} is closed, so nothing more can be sent.` };
  const defs = stagesOf(order);
  const names = defs.map((s) => s.name);
  const def = defs.find((s) => s.name === input.stage);
  if (!def) {
    const choices = names.length > 1 ? `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}` : names[0];
    return { ok: false, error: `Choose ${choices}.` };
  }
  if (def.mode !== "job-work") return { ok: false, error: `${stageLabel(def.name)} is done in-house; only job-work stages are sent to jobbers.` };
  if (stageDone(order, def.name)) return { ok: false, error: `The ${def.name} stage is already marked done.` };
  const jobber = c.jobbers.find((j) => j.id === input.jobberId && j.kind === "factory" && j.currency === "INR");
  if (!jobber) return { ok: false, error: "Choose a jobber." };
  if (jobber.status === "on-hold") return { ok: false, error: `${jobber.name} is on hold, so nothing can be sent to them.` };
  if (!Number.isInteger(input.qty) || input.qty <= 0) return { ok: false, error: "Enter the pieces to send, a whole number above zero." };
  if (!Number.isFinite(input.rate) || !(input.rate > 0)) return { ok: false, error: "Enter the rate per piece in rupees, above zero." };
  if (!isRealDate(input.on)) return { ok: false, error: "Give the day as a real date, YYYY-MM-DD." };
  if (input.on > today) return { ok: false, error: "A challan cannot be dated in the future." };
  const ready = readyOf(order, def.name, c.tolerance ?? 0);
  if (input.qty > ready) return { ok: false, error: `Only ${n(ready)} pieces are ready for ${def.name}, so ${n(input.qty)} cannot be sent.` };

  const jobs = order.jobs ?? [];
  const challan = nextNumber("JWC", [...c.challans, ...jobs.map((j) => j.challan)]);
  const job: StageJob = {
    id: `job-${jobs.length + 1}`,
    challan,
    stage: def.name,
    jobberId: jobber.id,
    sentOn: input.on,
    qty: input.qty,
    rate: input.rate,
    receipts: [],
    by: ctx.user.name,
    at: ctx.at,
  };
  const text = `${ctx.user.name} sent ${n(input.qty)} ${def.name} pieces to ${jobber.name} on ${challan} at ${rupees(input.rate)} a piece.`;
  return {
    ok: true,
    patch: { jobs: [...jobs, job], reports: order.reports, status: order.status, history: [...order.history, historyEntry(ctx, text)], movePoToInProduction: false },
  };
}

export type ReceiveInput = { on: string; good: number; rejected: number; done?: boolean };

const nameOf = (jobbers: readonly Pick<Jobber, "id" | "name">[], id: string) => jobbers.find((j) => j.id === id)?.name ?? id;

export function receiveFromJobber(
  order: ProductionOrder,
  jobId: string,
  input: ReceiveInput,
  ctx: Ctx,
  today: string,
  tolerance = 0,
  jobbers: readonly Pick<Jobber, "id" | "name">[] = [],
): Result<JobPatch> {
  if (!can(ctx.user, "production.manage")) return { ok: false, error: NOT_ALLOWED };
  if (order.status === "closed") return { ok: false, error: `${order.number} is closed, so nothing more can be received.` };
  const job = (order.jobs ?? []).find((j) => j.id === jobId);
  if (!job) return { ok: false, error: "That job is not on this order." };
  if (job.closed) return { ok: false, error: `${job.challan} is closed.` };
  if (![input.good, input.rejected].every((x) => Number.isInteger(x) && x >= 0)) return { ok: false, error: "Quantities must be whole numbers, zero or more." };
  if (input.good + input.rejected === 0) return { ok: false, error: "Enter the good or rejected pieces received." };
  const out = jobFigures(job).out;
  const back = input.good + input.rejected;
  if (back > out) return { ok: false, error: `Only ${n(out)} pieces are still out on ${job.challan}, so ${n(back)} cannot come back.` };
  if (!isRealDate(input.on)) return { ok: false, error: "Give the day as a real date, YYYY-MM-DD." };
  if (input.on > today) return { ok: false, error: "A report cannot be dated in the future." };
  if (input.on < job.sentOn) return { ok: false, error: `Pieces cannot come back before they were sent on ${longDay(job.sentOn)}.` };

  const updated: StageJob = { ...job, receipts: [...job.receipts, { on: input.on, good: input.good, rejected: input.rejected, by: ctx.user.name, at: ctx.at }] };
  const jobs = (order.jobs ?? []).map((j) => (j.id === job.id ? updated : j));
  if (input.done) {
    const still = jobs.find((j) => j.stage === job.stage && jobFigures(j).out > 0);
    if (still) return { ok: false, error: `${still.challan} is still out with ${nameOf(jobbers, still.jobberId)}; receive it before marking ${job.stage} done.` };
  }
  const who = nameOf(jobbers, job.jobberId);
  const r = addStageReport(
    { ...order, jobs },
    { stage: job.stage, on: input.on, in: back, good: input.good, rejected: input.rejected, done: input.done, note: `Received from ${who} on ${job.challan}` },
    ctx,
    today,
    tolerance,
  );
  if (!r.ok) return r;
  const text = `${ctx.user.name} received ${n(input.good)} good and ${n(input.rejected)} rejected ${job.stage} pieces from ${who} on ${job.challan}.`;
  return { ok: true, patch: { jobs, reports: r.patch.reports, status: r.patch.status, history: [...order.history, historyEntry(ctx, text)], movePoToInProduction: r.patch.movePoToInProduction } };
}

export function closeJobShort(
  order: ProductionOrder,
  jobId: string,
  reason: string,
  ctx: Ctx,
  today: string,
  tolerance = 0,
  jobbers: readonly Pick<Jobber, "id" | "name">[] = [],
): Result<JobPatch> {
  if (!can(ctx.user, "production.manage")) return { ok: false, error: NOT_ALLOWED };
  if (order.status === "closed") return { ok: false, error: `${order.number} is closed, so no job can be closed short.` };
  const job = (order.jobs ?? []).find((j) => j.id === jobId);
  if (!job) return { ok: false, error: "That job is not on this order." };
  const why = reason.trim();
  if (!why) return { ok: false, error: "Say why the pieces are missing." };
  const lost = jobFigures(job).out;
  if (lost <= 0) return { ok: false, error: `Nothing is out on ${job.challan}, so there is nothing to close.` };

  const jobs = (order.jobs ?? []).map((j) => (j.id === job.id ? { ...j, closed: { lost, reason: why } } : j));
  const r = addStageReport(
    { ...order, jobs },
    { stage: job.stage, on: today, in: lost, good: 0, rejected: lost, note: `Lost at ${nameOf(jobbers, job.jobberId)}: ${why}` },
    ctx,
    today,
    tolerance,
  );
  if (!r.ok) return r;
  const text = `${ctx.user.name} closed ${job.challan} short: ${n(lost)} piece${lost === 1 ? "" : "s"} lost (${why}).`;
  return { ok: true, patch: { jobs, reports: r.patch.reports, status: r.patch.status, history: [...order.history, historyEntry(ctx, text)], movePoToInProduction: r.patch.movePoToInProduction } };
}
