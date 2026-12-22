import { z } from "zod";

import { can } from "../access";
import { isRealDate } from "../dates";
import { TdsSchema } from "../finance/tds";
import { nextNumber } from "../masters";
import { round2 } from "./purchase-order";
import { HistoryEntrySchema, historyEntry, isoDate, recordFields, type Ctx, type Result } from "./requisition";

export const JOBBER_BILL_TAX_PCT = 5;

/** A job with good pieces received, as the bill screen sees it. */
export type BillableJob = {
  orderId: string;
  orderNumber: string;
  jobId: string;
  challan: string;
  stage: string;
  jobberId: string;
  companyId: string;
  good: number;
  rate: number;
};

export const JobberBillLineSchema = z.object({
  orderId: z.string().min(1),
  orderNumber: z.string().min(1),
  jobId: z.string().min(1),
  challan: z.string().min(1),
  stage: z.string().min(1),
  qty: z.number().int().min(1),
  rate: z.number().min(0),
});
export type JobberBillLine = z.infer<typeof JobberBillLineSchema>;

export const JobberBillSchema = z.object({
  ...recordFields,
  number: z.string().min(1),
  supplierId: z.string().min(1),
  companyId: z.string().min(1),
  /** The number printed on the jobber's bill. */
  supplierRef: z.string().min(1),
  billDate: isoDate,
  taxPct: z.number(),
  lines: z.array(JobberBillLineSchema).min(1),
  status: z.enum(["recorded", "approved"]),
  history: z.array(HistoryEntrySchema),
  /** Frozen at approval. */
  tds: TdsSchema.optional(),
  /** Number of the payment run that paid the bill. */
  paidIn: z.string().optional(),
});
export type JobberBill = z.infer<typeof JobberBillSchema>;

const sameJob = (a: { orderId: string; jobId: string }, b: { orderId: string; jobId: string }) => a.orderId === b.orderId && a.jobId === b.jobId;

/** R21: per job, good received less good already on bills; jobs with nothing left are dropped. */
export function unbilled(jobs: readonly BillableJob[], bills: readonly Pick<JobberBill, "lines">[]): BillableJob[] {
  return jobs
    .map((j) => ({ ...j, good: j.good - bills.flatMap((b) => b.lines).filter((l) => sameJob(l, j)).reduce((s, l) => s + l.qty, 0) }))
    .filter((j) => j.good > 0);
}

/** R23: line amount = round2(qty × rate); net is their sum; GST on the net; total. */
export function billTotals(bill: Pick<JobberBill, "lines" | "taxPct">): { net: number; gst: number; total: number } {
  const net = round2(bill.lines.reduce((s, l) => s + round2(l.qty * l.rate), 0));
  const gst = round2((net * bill.taxPct) / 100);
  return { net, gst, total: round2(net + gst) };
}

export type RecordBillInput = { tick: readonly { orderId: string; jobId: string }[]; supplierRef: string; billDate: string };
export type RecordBillContext = {
  /** Every job with good pieces received. */
  jobs: readonly BillableJob[];
  bills: readonly JobberBill[];
  jobbers: readonly { id: string; name: string }[];
  ctx: Ctx;
  today: string;
};

const norm = (s: string) => s.trim().toLowerCase();

export function recordJobberBill(input: RecordBillInput, c: RecordBillContext): Result<JobberBill> {
  const { ctx } = c;
  const tick = input.tick.filter((t, i) => input.tick.findIndex((x) => sameJob(x, t)) === i);
  if (!can(ctx.user, "invoice.match")) return { ok: false, error: "Only sourcing, finance or the founder can record a jobber bill." };
  const ticked = c.jobs.filter((j) => tick.some((t) => sameJob(t, j)));
  if (tick.length === 0) return { ok: false, error: "Tick at least one job to bill." };
  if (new Set(ticked.map((j) => j.jobberId)).size > 1) return { ok: false, error: "Tick jobs of one jobber only." };
  if (new Set(ticked.map((j) => j.companyId)).size > 1) return { ok: false, error: "Bill jobs of one company at a time." };
  const ref = input.supplierRef.trim();
  if (!ref) return { ok: false, error: "Enter the number on the jobber's bill." };
  if (!isRealDate(input.billDate)) return { ok: false, error: "Give the bill date as a real date." };
  if (input.billDate > c.today) return { ok: false, error: "A bill cannot be dated in the future." };
  const first = ticked[0];
  if (first) {
    const dup = c.bills.find((b) => b.supplierId === first.jobberId && norm(b.supplierRef) === norm(ref));
    if (dup) {
      const name = c.jobbers.find((j) => j.id === first.jobberId)?.name ?? first.jobberId;
      return { ok: false, error: `${name} bill ${ref} is already recorded as ${dup.number}.` };
    }
  }
  const left = unbilled(c.jobs, c.bills);
  const lines: JobberBillLine[] = [];
  for (const t of tick) {
    const job = left.find((j) => sameJob(j, t));
    if (!job) {
      const challan = c.jobs.find((j) => sameJob(j, t))?.challan ?? t.jobId;
      return { ok: false, error: `${challan} has nothing left to bill.` };
    }
    lines.push({ orderId: job.orderId, orderNumber: job.orderNumber, jobId: job.jobId, challan: job.challan, stage: job.stage, qty: job.good, rate: job.rate });
  }
  const number = nextNumber("JB", c.bills.map((b) => b.number));
  const bill: JobberBill = {
    id: `jb-${c.bills.length + 1}`,
    createdAt: ctx.at,
    updatedAt: ctx.at,
    number,
    supplierId: first!.jobberId,
    companyId: first!.companyId,
    supplierRef: ref,
    billDate: input.billDate,
    taxPct: JOBBER_BILL_TAX_PCT,
    lines,
    status: "recorded",
    history: [],
  };
  const text = `${ctx.user.name} recorded jobber bill ${number} (${ref}).`;
  return { ok: true, patch: { ...bill, history: [historyEntry(ctx, text)] } };
}

export type BillApproval = Pick<JobberBill, "status" | "history" | "tds" | "paidIn">;

export function approveJobberBill(bill: JobberBill, ctx: Ctx): Result<BillApproval> {
  if (!can(ctx.user, "invoice.decide")) return { ok: false, error: "Only finance or the founder can approve a jobber bill." };
  if (bill.status === "approved") return { ok: false, error: `${bill.number} is already approved.` };
  return { ok: true, patch: { status: "approved", history: [...bill.history, historyEntry(ctx, `${ctx.user.name} approved jobber bill ${bill.number}.`)] } };
}

/** An approved bill paid by a payment run. */
export function payJobberBill(bill: JobberBill, run: string, ctx: Ctx): Result<BillApproval> {
  if (!can(ctx.user, "invoice.decide")) return { ok: false, error: "Only finance or the founder can pay a jobber bill." };
  if (bill.status !== "approved") return { ok: false, error: `${bill.number} is not approved for payment.` };
  if (bill.paidIn) return { ok: false, error: `${bill.number} is already paid in ${bill.paidIn}.` };
  return { ok: true, patch: { status: "approved", paidIn: run, history: [...bill.history, historyEntry(ctx, `Paid in ${run}.`)] } };
}
