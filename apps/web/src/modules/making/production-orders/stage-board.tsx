"use client";

import type { ProductionOrder } from "@enzi/domain/production/order";
import { stageBoard, type SendInput, type StageBoardRow } from "@enzi/domain/production/stage-jobs";
import { Button, Card, DataTable, formatDate, toast } from "@enzi/ui";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { useSession } from "@/src/data/session";

import { useMasters } from "../../buying/masters";
import type { Columns } from "../../buying/purchase-orders/ui";
import { useActor } from "../../buying/requisitions/ctx";
import { closeJob, productionOrderHooks, receiveJob, sendJob } from "./data";
import { ReceiveJobDialog, SendJobDialog, type ReceiveChoice } from "./job-dialogs";

const n = (x: number) => x.toLocaleString("en-IN");
const link = "font-mono text-primary-text underline";

type JobRow = StageBoardRow["jobs"][number];

/** One card per stage of the order; job-work stages also list their jobs and offer Send and Receive. */
export function StageBoard({ order, today, tolerance }: { order: ProductionOrder; today: string; tolerance: number }) {
  const { can } = useSession();
  const { ctx } = useActor();
  const m = useMasters();
  const qc = useQueryClient();
  const orders = productionOrderHooks.useList({ pageSize: 10_000 }).data?.items ?? [];
  const [sending, setSending] = useState<StageBoardRow | null>(null);
  const [receiving, setReceiving] = useState<string | null>(null);

  const rows = stageBoard(order, tolerance);
  const allowed = can("production.manage") && order.status !== "closed";
  const jobbers = m.suppliers.filter((s) => s.kind === "factory" && s.currency === "INR" && s.status !== "on-hold");
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ["production-orders"] }), qc.invalidateQueries({ queryKey: ["purchase-orders"] })]);
  const jobberName = (id: string) => m.supplier(id)?.name ?? id;
  const withPo = (text: string, poProblem?: string) => toast(poProblem ? `${text} ${poProblem}` : text);

  const send = async (input: SendInput) => {
    const r = await sendJob(order.id, input, ctx(), today);
    await refresh();
    if (!r.ok) return r.error;
    const job = (r.patch.jobs ?? []).at(-1);
    setSending(null);
    withPo(`${job?.challan}: ${n(input.qty)} pieces sent to ${jobberName(input.jobberId)}.`, r.poProblem);
    return null;
  };

  const receive = (jobId: string) => async (c: ReceiveChoice) => {
    const job = (order.jobs ?? []).find((j) => j.id === jobId);
    if (!job) return "That job is not on this order.";
    const left = job.qty - job.receipts.reduce((s, x) => s + x.good + x.rejected, 0) - (c.good + c.rejected);
    const closing = c.kind === "close" && left > 0;
    const r =
      c.kind === "close" && c.good + c.rejected === 0
        ? await closeJob(order.id, jobId, c.reason, ctx(), today)
        : await receiveJob(order.id, jobId, { on: c.on, good: c.good, rejected: c.rejected, done: c.kind === "receive" ? c.done : undefined }, ctx(), today, c.kind === "close" ? c.reason : undefined);
    await refresh();
    if (!r.ok) return r.error;
    setReceiving(null);
    withPo(closing ? `${job.challan} is closed: ${n(left)} ${left === 1 ? "piece" : "pieces"} lost.` : `Received ${n(c.good)} good and ${n(c.rejected)} rejected on ${job.challan}.`, r.poProblem);
    return null;
  };

  const columns: Columns<JobRow> = [
    {
      id: "challan",
      header: "Challan",
      accessorFn: (j) => j.challan,
      cell: ({ row: { original: j } }) => (
        <Link href={`/making/job-work/challan?order=${order.id}&job=${j.id}`} className={link}>
          {j.challan}
        </Link>
      ),
    },
    { id: "jobber", header: "Jobber", accessorFn: (j) => jobberName(j.jobberId) },
    { id: "sentOn", header: "Sent on", accessorFn: (j) => j.sentOn, cell: ({ row }) => formatDate(row.original.sentOn) },
    { id: "sent", header: "Sent", accessorFn: (j) => j.qty, cell: ({ row }) => n(row.original.qty), meta: { numeric: true } },
    { id: "good", header: "Good", accessorFn: (j) => j.good, cell: ({ row }) => n(row.original.good), meta: { numeric: true } },
    { id: "rejected", header: "Rejected", accessorFn: (j) => j.rejected, cell: ({ row }) => n(row.original.rejected), meta: { numeric: true } },
    { id: "lost", header: "Lost", accessorFn: (j) => j.lost, cell: ({ row }) => n(row.original.lost), meta: { numeric: true } },
    { id: "out", header: "Out", accessorFn: (j) => j.out, cell: ({ row }) => n(row.original.out), meta: { numeric: true } },
    { id: "rate", header: "Rate", accessorFn: (j) => j.rate, cell: ({ row }) => `₹${row.original.rate}`, meta: { numeric: true } },
    {
      id: "receive",
      header: "",
      enableSorting: false,
      accessorFn: () => "",
      cell: ({ row: { original: j } }) =>
        allowed && j.out > 0 ? (
          <Button size="sm" variant="outline" onClick={() => setReceiving(j.id)}>
            Receive {j.challan}
          </Button>
        ) : null,
    },
  ];

  const receivingJob = (order.jobs ?? []).find((j) => j.id === receiving);

  return (
    <section className="flex flex-col gap-2" aria-label="Stage board">
      <h2 className="font-display text-base font-semibold">Stage board</h2>
      <div className="grid gap-3 md:grid-cols-2">
        {rows.map((r) => (
          <Card key={r.name} className="gap-2 px-5 py-4" aria-label={`${r.label} stage`}>
            <h3 className="text-[13px] font-semibold">{r.label}</h3>
            <p className="text-sm" data-numeric>
              Ready: {n(r.ready)}
            </p>
            {r.mode === "job-work" ? (
              <>
                <p className="text-sm" data-numeric>
                  Out with jobbers: {n(r.out)}
                </p>
                {r.jobs.length > 0 ? <DataTable caption={`Jobs for ${r.name}`} data={r.jobs} columns={columns} /> : null}
                {allowed ? (
                  <div>
                    <Button size="sm" variant="outline" aria-label={`Send ${r.name} pieces to a jobber`} onClick={() => setSending(r)}>
                      Send to jobber
                    </Button>
                  </div>
                ) : null}
              </>
            ) : null}
          </Card>
        ))}
      </div>
      {sending ? (
        <SendJobDialog
          stage={sending.name}
          ready={sending.ready}
          jobbers={jobbers}
          orders={orders}
          today={today}
          onSubmit={send}
          onClose={() => setSending(null)}
        />
      ) : null}
      {receivingJob ? <ReceiveJobDialog job={receivingJob} today={today} onSubmit={receive(receivingJob.id)} onClose={() => setReceiving(null)} /> : null}
    </section>
  );
}
