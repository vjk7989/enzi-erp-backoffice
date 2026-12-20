"use client";

import { localToday } from "@enzi/domain/dates";
import { formatMinor } from "@enzi/domain/finance/money";
import { paymentsDue } from "@enzi/domain/finance/payables";
import type { RunStatus } from "@enzi/domain/finance/payment-run";
import { Button, DataTable, ErrorState, StatusPill, formatDate, type StatusTone } from "@enzi/ui";
import { Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { useSession } from "@/src/data/session";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";

import { invoiceHooks } from "../../buying/invoices/data";
import { useMasters } from "../../buying/masters";
import { poHooks } from "../../buying/purchase-orders/data";
import { runHooks, toPayableInvoice, useOpenCredits } from "./data";
import { MakeDialog } from "./make-dialog";

const ALL = { pageSize: 10_000 } as const;

export const RUN_LABEL: Record<RunStatus, string> = { draft: "Draft", approved: "Approved", "file-generated": "Bank list made", paid: "Paid", cancelled: "Cancelled" };
export const RUN_TONE: Record<RunStatus, StatusTone> = { draft: "amber", approved: "blue", "file-generated": "blue", paid: "green", cancelled: "neutral" };

/** Money › Payment runs: Singapore pays all suppliers, in batches that a second person approves. */
export function RunList() {
  const router = useRouter();
  const m = useMasters();
  const { can } = useSession();
  const runs = runHooks.useList(ALL);
  const invoices = invoiceHooks.useList(ALL);
  const pos = poHooks.useList(ALL);
  const [making, setMaking] = useState(false);
  const today = localToday();

  const runList = useMemo(() => runs.data?.items ?? [], [runs.data]);
  const { credits, isError: creditsFailed } = useOpenCredits(runList);
  const queries = [runs, invoices, pos];
  const failed = creditsFailed || queries.some((q) => q.isError);
  const rows = useMemo(() => [...(runs.data?.items ?? [])].sort((a, b) => b.number.localeCompare(a.number)), [runs.data]);
  const open = useMemo(() => {
    const poList = pos.data?.items ?? [];
    const payInvoices = (invoices.data?.items ?? []).flatMap((i) => {
      const po = poList.find((p) => p.id === i.poId);
      return po ? [toPayableInvoice(i, po)] : [];
    });
    return { due: paymentsDue(payInvoices, runList, today), credits };
  }, [invoices.data, pos.data, runList, credits, today]);

  return (
    <>
      <PageHeader
        eyebrow="Money"
        title="Payment runs"
        subtitle="Singapore pays all suppliers. One person makes a run, another approves it."
        actions={
          can("payment.prepare") && (
            <Button onClick={() => setMaking(true)}>
              <Plus aria-hidden strokeWidth={1.75} />
              Make a payment run
            </Button>
          )
        }
      />
      <div className="mt-6">
        {failed ? (
          <ErrorState message="Payment runs could not be loaded." onRetry={() => queries.forEach((q) => void q.refetch())} />
        ) : (
          <DataTable
            caption="Payment runs, newest first"
            data={rows}
            loading={queries.some((q) => q.isPending)}
            emptyText="No payment run yet."
            onRowClick={(r) => router.push(recordHref("payment-runs", r.id))}
            columns={[
              {
                id: "number",
                header: "Run",
                accessorFn: (r) => r.number,
                cell: ({ row: { original: r } }) => (
                  <Link href={recordHref("payment-runs", r.id)} className="font-mono font-semibold text-primary-text underline">
                    {r.number}
                  </Link>
                ),
              },
              { id: "payDate", header: "Pay date", accessorFn: (r) => r.payDate, cell: ({ row: { original: r } }) => formatDate(r.payDate) },
              { id: "suppliers", header: "Suppliers", accessorFn: (r) => r.items.length, meta: { numeric: true } },
              {
                id: "total",
                header: "Total",
                accessorFn: (r) => r.items.reduce((s, i) => s + i.amountMinor, 0),
                cell: ({ row: { original: r } }) => `${formatMinor(r.items.reduce((s, i) => s + i.amountMinor, 0), r.currency)} ${r.currency}`,
                meta: { numeric: true },
              },
              { id: "status", header: "Status", accessorFn: (r) => RUN_LABEL[r.status], cell: ({ row: { original: r } }) => <StatusPill tone={RUN_TONE[r.status]}>{RUN_LABEL[r.status]}</StatusPill> },
            ]}
          />
        )}
      </div>
      {making && <MakeDialog due={open.due} credits={open.credits} supplierName={m.supplierName} onClose={() => setMaking(false)} onMade={(id) => router.push(recordHref("payment-runs", id))} />}
    </>
  );
}
