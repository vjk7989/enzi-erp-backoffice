"use client";

import { localToday } from "@enzi/domain/dates";
import { formatMinor } from "@enzi/domain/finance/money";
import { PAYING_COMPANY } from "@enzi/domain/finance/payment-run";
import { Button, DataTable, Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger, EmptyState, ErrorState, Skeleton, formatDate } from "@enzi/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { useSession } from "@/src/data/session";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";

import { useMasters } from "../../buying/masters";
import { useActor } from "../../buying/requisitions/ctx";
import { periodHooks } from "../data";
import { loadRevaluation, postRevaluation, type RevaluationView } from "./revaluation";

const TYPES = { "supplier-invoice": "Supplier invoice", "jobber-bill": "Jobber bill", "debit-note": "Debit note" } as const;
const numeric = { numeric: true };
const sgd = (minor: number) => formatMinor(minor, "SGD");

/** Money › month-end revaluation of one Singapore month; without `periodId`, the oldest open month that has ended. */
export function RevaluationPage({ periodId }: { periodId: string | undefined }) {
  const periods = periodHooks.useList({ pageSize: 10_000 });
  const id =
    periodId ??
    periods.data?.items
      .filter((p) => p.companyId === PAYING_COMPANY && p.status !== "closed" && p.end < localToday())
      .sort((a, b) => a.start.localeCompare(b.start))[0]?.id;
  const q = useQuery({ queryKey: ["money-revaluation", id], queryFn: () => loadRevaluation(id!), enabled: id !== undefined });

  if (periods.isError || q.isError) return <ErrorState message="The revaluation could not be loaded." />;
  if (periods.isPending || (id !== undefined && q.isPending)) return <Skeleton className="h-40 w-full" />;
  const back = id === undefined ? { label: "Back to periods", href: "/money/periods" } : { label: "Back to checklist", href: recordHref("periods", id) };

  return (
    <>
      <PageHeader eyebrow="Money" title="Revaluation" subtitle={q.data?.ok ? `${id} · open foreign payables at ${formatDate(q.data.view.date)}` : id} back={back} />
      <div className="mt-6 flex flex-col gap-4">
        {!q.data ? (
          <EmptyState title="No month to revalue." description="No open Singapore month has ended." />
        ) : q.data.ok ? (
          <Figures key={id} view={q.data.view} />
        ) : (
          <p role="alert" className="text-sm text-destructive">
            {q.data.error}
          </p>
        )}
      </div>
    </>
  );
}

function Figures({ view }: { view: RevaluationView }) {
  const { can } = useSession();
  const { supplierName } = useMasters();
  const { ctx } = useActor();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [written, setWritten] = useState<string[]>([]);

  const show = (next: boolean) => {
    setOpen(next);
    setError("");
  };
  const post = async () => {
    setBusy(true);
    try {
      const r = await postRevaluation(view.period.id, ctx());
      if (!r.ok) return setError(r.error);
      setWritten([...r.posted, ...r.reversed]);
      await qc.invalidateQueries();
      show(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <DataTable<RevaluationView["currencies"][number]>
        caption="Revaluation by currency"
        data={view.currencies}
        emptyText="No open foreign payables."
        columns={[
          { id: "currency", header: "Currency", accessorFn: (c) => c.currency },
          { id: "owed", header: "Owed", accessorFn: (c) => formatMinor(c.foreignMinor, c.currency), meta: numeric },
          { id: "booked", header: "Booked (SGD)", accessorFn: (c) => sgd(c.bookedMinor), meta: numeric },
          { id: "rate", header: "Rate", accessorFn: (c) => (c.rate === undefined ? "" : Number(c.rate.toFixed(6))), meta: numeric },
          { id: "rateDate", header: "Rate date", accessorFn: (c) => c.rateDate ?? "", cell: ({ row: { original: c } }) => (c.rateDate ? formatDate(c.rateDate) : "") },
          { id: "value", header: "Value at month end", accessorFn: (c) => sgd(c.valueMinor), meta: numeric },
          { id: "difference", header: "Difference", accessorFn: (c) => sgd(c.differenceMinor), meta: numeric },
          { id: "posted", header: "Already posted", accessorFn: (c) => sgd(c.postedMinor), meta: numeric },
          { id: "toPost", header: "To post", accessorFn: (c) => sgd(c.toPostMinor), meta: numeric },
        ]}
      />
      <DataTable<RevaluationView["items"][number]>
        caption="Revalued documents"
        data={view.items}
        emptyText="No open documents."
        columns={[
          { id: "number", header: "Document", accessorFn: (i) => i.number },
          { id: "type", header: "Type", accessorFn: (i) => TYPES[i.type] },
          { id: "supplier", header: "Supplier", accessorFn: (i) => supplierName(i.supplierId) },
          { id: "owed", header: "Owed", accessorFn: (i) => `${formatMinor(i.foreignMinor, i.currency)} ${i.currency}`, meta: numeric },
          { id: "booked", header: "Booked (SGD)", accessorFn: (i) => sgd(i.bookedMinor), meta: numeric },
          { id: "value", header: "Value at month end", accessorFn: (i) => sgd(i.valueMinor), meta: numeric },
          { id: "difference", header: "Difference", accessorFn: (i) => sgd(i.differenceMinor), meta: numeric },
        ]}
      />
      {written.length > 0 ? (
        <p role="status" className="text-sm">
          Posted:{" "}
          {written.map((n) => (
            <Link key={n} className="mr-3 underline" href={recordHref("journals", n)}>
              {n}
            </Link>
          ))}
        </p>
      ) : view.done ? (
        <p className="text-sm">Nothing to post.</p>
      ) : (
        can("money.post") && (
          <Dialog open={open} onOpenChange={show}>
            <div>
              <DialogTrigger asChild>
                <Button>Post revaluation</Button>
              </DialogTrigger>
            </div>
            <DialogContent>
              <DialogTitle className="font-display text-base font-semibold">Post the revaluation of {view.period.id}?</DialogTitle>
              <DialogDescription className="text-sm text-muted-foreground">
                The revaluation is dated {formatDate(view.date)} and its reversal {formatDate(view.reversalDate)}.
              </DialogDescription>
              {error && (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}
              <div className="mt-2 flex justify-end gap-2">
                <Button variant="outline" onClick={() => show(false)}>
                  Cancel
                </Button>
                <Button loading={busy} onClick={() => void post()}>
                  Post
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        )
      )}
    </>
  );
}
