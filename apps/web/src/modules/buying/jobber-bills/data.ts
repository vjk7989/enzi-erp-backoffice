import { JobberBillSchema, approveJobberBill, recordJobberBill, unbilled, type BillableJob, type JobberBill, type RecordBillInput } from "@enzi/domain/procurement/jobber-bill";
import type { Ctx, Result } from "@enzi/domain/procurement/requisition";
import { stageBoard } from "@enzi/domain/production/stage-jobs";
import { useQuery } from "@tanstack/react-query";

import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";

import { productionOrderRepo } from "../../making/production-orders/data";
import { serial } from "../../making/tech-packs/data";
import { poRepo } from "../purchase-orders/data";
import { supplierRepo } from "../suppliers/data";
import { tdsAtApproval } from "../tds";

export const jobberBillRepo = createLocalRepository<JobberBill>({
  name: "jobber-bills",
  schema: JobberBillSchema,
  seed: [],
  version: 1,
  idPrefix: "jb",
});
export const jobberBillHooks = createEntityHooks("jobber-bills", jobberBillRepo);

const ALL = { pageSize: Number.MAX_SAFE_INTEGER };

/** Every job with good pieces received, with the company of its purchase order. */
export async function billableJobs(): Promise<BillableJob[]> {
  const [orders, pos] = await Promise.all([productionOrderRepo.list(ALL), poRepo.list(ALL)]);
  return orders.items.flatMap((order) => {
    const po = pos.items.find((p) => p.id === order.poId);
    if (!po) return [];
    const tolerance = (po.lines.find((l) => l.id === order.poLineId)?.tolerancePct ?? 0) / 100;
    return stageBoard(order, tolerance).flatMap((s) =>
      s.jobs.filter((j) => j.good > 0).map((j) => ({ orderId: order.id, orderNumber: order.number, jobId: j.id, challan: j.challan, stage: s.label, jobberId: j.jobberId, companyId: po.companyId, good: j.good, rate: j.rate })),
    );
  });
}

/** What is still to bill, by job. */
export function useBillable() {
  const bills = jobberBillHooks.useList(ALL);
  return useQuery({
    queryKey: ["jobber-bills", "billable", bills.data?.items.map((b) => `${b.id}:${b.lines.length}`).join(",")],
    enabled: !bills.isPending,
    queryFn: async () => unbilled(await billableJobs(), bills.data?.items ?? []),
  });
}

/** Records a bill from ticked jobs: one write. */
export function recordBill(input: RecordBillInput, ctx: Ctx, today: string): Promise<Result<JobberBill>> {
  return serial(async () => {
    const [jobs, bills, suppliers] = await Promise.all([billableJobs(), jobberBillRepo.list(ALL), supplierRepo.list(ALL)]);
    const r = recordJobberBill(input, { jobs, bills: bills.items, jobbers: suppliers.items, ctx, today });
    if (!r.ok) return r;
    const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = r.patch;
    return { ok: true, patch: await jobberBillRepo.create(rest) };
  });
}

/** Approves a recorded bill: one write. */
export function approveBill(id: string, ctx: Ctx): Promise<Result<JobberBill>> {
  return serial(async () => {
    const bill = await jobberBillRepo.get(id);
    if (!bill) return { ok: false, error: "That bill is no longer there." };
    const r = approveJobberBill(bill, ctx);
    if (!r.ok) return r;
    const tds = bill.tds ?? (await tdsAtApproval("jobber-bill", id));
    return { ok: true, patch: await jobberBillRepo.update(id, { ...r.patch, ...(tds && { tds }) }) };
  });
}
