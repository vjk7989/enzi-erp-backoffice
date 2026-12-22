"use client";

import { localToday } from "@enzi/domain/dates";
import { formatMinor, fromMinor, type RateRow } from "@enzi/domain/finance/money";
import { advanceMoney } from "@enzi/domain/finance/supplier-advance";
import { Button, Dialog, DialogContent, DialogDescription, DialogTitle, DataTable, DetailPanel, EmptyState, Field, HistoryTimeline, Input, Skeleton, StatusPill, formatDate, formatDateTime, toast } from "@enzi/ui";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";

import { invoiceHooks } from "../../buying/invoices/data";
import { useMasters } from "../../buying/masters";
import { poHooks } from "../../buying/purchase-orders/data";
import { useActor } from "../../buying/requisitions/ctx";
import { returnHooks } from "../../buying/returns/data";
import { advanceHooks } from "../advances/data";
import { approveRunNow, bankListNow, cancelRunNow, lessTds, markPaidNow, runHooks, toPayableInvoice } from "./data";
import { RUN_LABEL, RUN_TONE } from "./list";

const ALL = { pageSize: 10_000 } as const;
const KEYS = ["money-payment-runs", "money-journals", "supplier-invoices", "returns"];

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export function RunDetail({ id }: { id: string }) {
  const m = useMasters();
  const { can } = useSession();
  const { user, ctx } = useActor();
  const qc = useQueryClient();
  const q = runHooks.useOne(id);
  const invoices = invoiceHooks.useList(ALL);
  const pos = poHooks.useList(ALL);
  const notes = returnHooks.useList(ALL);
  const advances = advanceHooks.useList(ALL);
  const [paying, setPaying] = useState(false);
  const [payDate, setPayDate] = useState(localToday());
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (q.isPending || invoices.isPending || pos.isPending || notes.isPending || advances.isPending || m.loading) return <Skeleton className="h-40 w-full" />;
  const run = q.data;
  if (!run) {
    return (
      <EmptyState
        title="We could not find that payment run."
        description="It may have been removed when the demo data was reset."
        action={
          <Button asChild variant="outline">
            <Link href="/money/payment-runs">Back to payment runs</Link>
          </Button>
        }
      />
    );
  }

  const refresh = () => Promise.all(KEYS.map((k) => qc.invalidateQueries({ queryKey: [k] })));
  /** Runs an action; a refusal is shown, success refreshes every store it touched. */
  const act = async (work: () => Promise<{ ok: true } | { ok: false; error: string }>, message: string) => {
    setBusy(true);
    try {
      const r = await work();
      if (!r.ok) return toast(r.error);
      await refresh();
      toast(message);
    } finally {
      setBusy(false);
    }
  };
  const numberOf = (list: { id: string; number: string }[] | undefined, key: string) => list?.find((x) => x.id === key)?.number ?? key;
  const total = run.items.reduce((s, i) => s + i.amountMinor, 0);
  const amount = (minor: number) => `${formatMinor(minor, run.currency)} ${run.currency}`;
  const maker = user.id === run.madeBy.id;
  /** The item's invoices that had TDS deducted. */
  const withTds = (ids: readonly string[]) =>
    ids.flatMap((x) => {
      const inv = invoices.data?.items.find((v) => v.id === x);
      const po = pos.data?.items.find((p) => p.id === inv?.poId);
      const pay = inv && po ? toPayableInvoice(inv, po) : undefined;
      return pay?.tdsMinor ? [pay] : [];
    });
  const tdsOf = (ids: readonly string[]) => withTds(ids).reduce((s, p) => s + (p.tdsMinor ?? 0), 0);

  const bankList = () =>
    void act(async () => {
      const r = await bankListNow(run.id, ctx());
      if (r.ok) download(`${run.number}.csv`, r.csv);
      return r;
    }, "The bank list is downloaded. It can be made once.");

  const confirmPaid = async () => {
    setBusy(true);
    setError("");
    try {
      const r = await markPaidNow(run.id, payDate, m.fx as RateRow[], ctx());
      if (!r.ok) return setError(r.error);
      await refresh();
      toast(`${run.number} is paid.`);
      setPaying(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        eyebrow="Money"
        title={run.number}
        subtitle={`Singapore pays ${run.items.length} supplier${run.items.length === 1 ? "" : "s"}, ${amount(total)}, on ${formatDate(run.payDate)}.`}
        back={{ label: "Payment runs", href: "/money/payment-runs" }}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {run.status === "draft" && can("payment.approve") && !maker && (
              <Button loading={busy} onClick={() => void act(() => approveRunNow(run.id, ctx()), `${run.number} is approved.`)}>
                Approve
              </Button>
            )}
            {run.status === "draft" && maker && <span className="text-sm text-muted-foreground">Waiting for someone else to approve</span>}
            {run.status === "approved" && can("payment.prepare") && (
              <Button loading={busy} onClick={bankList}>
                Download bank list (CSV)
              </Button>
            )}
            {run.status === "file-generated" && can("payment.approve") && <Button onClick={() => setPaying(true)}>Mark paid</Button>}
            {(run.status === "draft" || run.status === "approved") && can("payment.prepare") && (
              <Button variant="outline" loading={busy} onClick={() => void act(() => cancelRunNow(run.id, ctx()), `${run.number} is cancelled.`)}>
                Cancel run
              </Button>
            )}
          </div>
        }
      />
      <div className="mt-6 flex flex-col gap-6">
        <DetailPanel
          title="Run"
          items={[
            { label: "Status", value: <StatusPill tone={RUN_TONE[run.status]}>{RUN_LABEL[run.status]}</StatusPill> },
            { label: "Pay date", value: formatDate(run.payDate) },
            { label: "Currency", value: run.currency },
            { label: "Made by", value: run.madeBy.name },
            ...(run.approvedBy ? [{ label: "Approved by", value: run.approvedBy.name }] : []),
            ...(run.generatedAt ? [{ label: "Bank list", value: `Generated by ${run.generatedBy ?? "someone"} at ${formatDateTime(run.generatedAt)}` }] : []),
            ...(run.paidOn ? [{ label: "Paid on", value: formatDate(run.paidOn) }] : []),
          ]}
        />
        <DataTable
          caption="Suppliers in this run"
          data={run.items}
          emptyText="No supplier."
          columns={[
            { id: "supplier", header: "Supplier", accessorFn: (i) => m.supplierName(i.supplierId) },
            { id: "ref", header: "Reference", accessorFn: (i) => i.reference },
            {
              id: "invoices",
              header: "Invoices",
              accessorFn: (i) => i.invoiceIds.map((x) => numberOf(invoices.data?.items, x)).join(", "),
              cell: ({ row: { original: i }, getValue }) => (
                <>
                  {getValue<string>()}
                  {withTds(i.invoiceIds).map((p) => (
                    <span key={p.id} className="block text-xs text-muted-foreground">
                      {p.number}: {lessTds(p)}
                    </span>
                  ))}
                </>
              ),
            },
            { id: "credits", header: "Credits", accessorFn: (i) => i.creditNoteIds.map((x) => numberOf([...(notes.data?.items ?? []), ...(advances.data?.items ?? [])], x)).join(", ") },
            { id: "tds", header: "TDS", accessorFn: (i) => tdsOf(i.invoiceIds), cell: ({ row: { original: i } }) => (tdsOf(i.invoiceIds) ? advanceMoney(fromMinor(tdsOf(i.invoiceIds), run.currency), run.currency) : ""), meta: { numeric: true } },
            { id: "amount", header: "To pay", accessorFn: (i) => i.amountMinor, cell: ({ row: { original: i } }) => amount(i.amountMinor), meta: { numeric: true } },
          ]}
        />
        <HistoryTimeline entries={[...run.history].reverse().map((h) => ({ at: formatDateTime(h.at), text: h.text }))} />
      </div>
      <Dialog open={paying} onOpenChange={(o) => !o && setPaying(false)}>
        <DialogContent>
          <DialogTitle className="font-display text-base font-semibold">Mark {run.number} paid?</DialogTitle>
          <DialogDescription className="text-sm text-muted-foreground">
            This posts a payment journal for each supplier and marks the invoices paid and the credits settled. It cannot be undone.
          </DialogDescription>
          <Field label="Pay date" htmlFor="pay-date">
            <Input id="pay-date" type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} />
          </Field>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="mt-2 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setPaying(false)}>
              Not yet
            </Button>
            <Button loading={busy} disabled={payDate === ""} onClick={() => void confirmPaid()}>
              Mark paid
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
