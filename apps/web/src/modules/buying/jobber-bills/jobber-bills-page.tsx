"use client";

import { localToday } from "@enzi/domain/dates";
import { JOBBER_BILL_TAX_PCT, billTotals, type BillableJob, type JobberBill } from "@enzi/domain/procurement/jobber-bill";
import { Button, DataTable, Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, ErrorState, Field, FieldError, Input, StatusPill, formatDate, toast } from "@enzi/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";

import { useMasters } from "../masters";
import type { Columns } from "../purchase-orders/ui";
import { useActor } from "../requisitions/ctx";
import { approveBill, jobberBillHooks, recordBill, useBillable } from "./data";

const inr2 = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const rupees = (x: number) => `₹${inr2.format(x)}`;
const ALL = { pageSize: 10_000 };
const keyOf = (j: Pick<BillableJob, "orderId" | "jobId">) => `${j.orderId}|${j.jobId}`;

function RecordDialog({ jobs, onDone, onClose }: { jobs: readonly BillableJob[]; onDone: (bill: JobberBill) => void; onClose: () => void }) {
  const { ctx } = useActor();
  const [ref, setRef] = useState("");
  const [date, setDate] = useState(localToday());
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const totals = billTotals({ taxPct: JOBBER_BILL_TAX_PCT, lines: jobs.map((j) => ({ qty: j.good, rate: j.rate })) } as Pick<JobberBill, "lines" | "taxPct">);

  const submit = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const r = await recordBill({ tick: jobs.map((j) => ({ orderId: j.orderId, jobId: j.jobId })), supplierRef: ref, billDate: date }, ctx(), localToday());
      if (r.ok) onDone(r.patch);
      else setError(r.error);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogTitle className="font-display text-base font-semibold">Record a jobber bill</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">
          Net {rupees(totals.net)} · GST {JOBBER_BILL_TAX_PCT}% {rupees(totals.gst)} · Total {rupees(totals.total)}
        </DialogDescription>
        <Field label="Jobber's bill number" htmlFor="jb-ref">
          <Input
            id="jb-ref"
            value={ref}
            onChange={(e) => {
              setRef(e.target.value);
              setError(null);
            }}
          />
        </Field>
        <Field label="Bill date" htmlFor="jb-date">
          <Input
            id="jb-date"
            type="date"
            max={localToday()}
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
              setError(null);
            }}
          />
        </Field>
        {error ? <FieldError>{error}</FieldError> : null}
        <div className="flex justify-end gap-2">
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <Button onClick={() => void submit()} loading={saving}>
            Record bill
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function JobberBillsPage() {
  const m = useMasters();
  const qc = useQueryClient();
  const { can } = useSession();
  const { ctx } = useActor();
  const billable = useBillable();
  const bills = jobberBillHooks.useList(ALL);
  const [ticked, setTicked] = useState<string[]>([]);
  const [recording, setRecording] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);

  const match = can("invoice.match");
  const decide = can("invoice.decide");
  const jobs = billable.data ?? [];
  const jobRows = useMemo(() => (billable.data ?? []).map((j) => ({ ...j, id: keyOf(j) })), [billable.data]);
  const chosen = jobs.filter((j) => ticked.includes(keyOf(j)));
  const refresh = () => void qc.invalidateQueries({ queryKey: ["jobber-bills"] });

  const open = () => {
    if (chosen.length === 0) setRefusal("Tick at least one job to bill.");
    else {
      setRefusal(null);
      setRecording(true);
    }
  };

  const jobColumns: Columns<BillableJob> = [
    { id: "challan", header: "Challan", accessorFn: (j) => j.challan },
    { id: "order", header: "Order", accessorFn: (j) => j.orderNumber },
    { id: "stage", header: "Stage", accessorFn: (j) => j.stage },
    { id: "jobber", header: "Jobber", accessorFn: (j) => m.supplierName(j.jobberId) },
    { id: "good", header: "Good back", accessorFn: (j) => j.good, meta: { numeric: true } },
    { id: "rate", header: "Rate", accessorFn: (j) => j.rate, cell: ({ getValue }) => rupees(getValue<number>()), meta: { numeric: true } },
    { id: "amount", header: "Amount", accessorFn: (j) => Math.round(j.good * j.rate * 100) / 100, cell: ({ getValue }) => rupees(getValue<number>()), meta: { numeric: true } },
  ];

  const billColumns: Columns<JobberBill> = [
    { id: "number", header: "Bill", accessorFn: (b) => b.number },
    { id: "jobber", header: "Jobber", accessorFn: (b) => m.supplierName(b.supplierId) },
    { id: "ref", header: "Jobber's number", accessorFn: (b) => b.supplierRef },
    { id: "date", header: "Bill date", accessorFn: (b) => b.billDate, cell: ({ getValue }) => formatDate(getValue<string>()) },
    { id: "net", header: "Net", accessorFn: (b) => billTotals(b).net, cell: ({ getValue }) => rupees(getValue<number>()), meta: { numeric: true } },
    { id: "gst", header: "GST", accessorFn: (b) => billTotals(b).gst, cell: ({ getValue }) => rupees(getValue<number>()), meta: { numeric: true } },
    { id: "total", header: "Total", accessorFn: (b) => billTotals(b).total, cell: ({ getValue }) => rupees(getValue<number>()), meta: { numeric: true } },
    { id: "tds", header: "TDS", accessorFn: (b) => b.tds?.amount ?? 0, cell: ({ getValue }) => (getValue<number>() ? rupees(getValue<number>()) : ""), meta: { numeric: true } },
    {
      id: "status",
      header: "Status",
      accessorFn: (b) => (b.paidIn ? "Paid" : b.status === "approved" ? "Approved" : "Recorded"),
      cell: ({ row: { original: b }, getValue }) => <StatusPill tone={b.status === "approved" ? "green" : "amber"}>{getValue<string>()}</StatusPill>,
    },
    ...(decide
      ? [
          {
            id: "actions",
            header: "",
            enableSorting: false,
            cell: ({ row: { original: b } }: { row: { original: JobberBill } }) =>
              b.status === "recorded" ? (
                <Button
                  size="sm"
                  variant="outline"
                  aria-label={`Approve ${b.number}`}
                  onClick={async () => {
                    const r = await approveBill(b.id, ctx());
                    if (r.ok) {
                      toast(`${b.number} is approved. Post it from Money › Overview.`);
                      refresh();
                    } else toast(r.error);
                  }}
                >
                  Approve
                </Button>
              ) : null,
          },
        ]
      : []),
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Buying" title="Jobber bills" subtitle="Job work received back and not billed yet, and the bills from jobbers." />
      {billable.isError || bills.isError ? (
        <ErrorState message="The jobber bills could not be loaded." onRetry={() => void bills.refetch()} />
      ) : (
        <>
          {match ? (
            <div className="flex items-center gap-3">
              <Button onClick={open}>Record bill</Button>
              {refusal ? <FieldError>{refusal}</FieldError> : null}
            </div>
          ) : null}
          <DataTable
            caption="Not billed yet"
            data={jobRows}
            columns={jobColumns}
            loading={billable.isPending || m.loading}
            emptyText="Nothing to bill right now."
            selection={match ? { selected: ticked, onChange: (ids) => (setTicked(ids), setRefusal(null)), rowId: keyOf, label: (j) => `Select ${j.challan}` } : undefined}
          />
          <DataTable caption="Jobber bills" data={bills.data?.items ?? []} columns={billColumns} loading={bills.isPending || m.loading} emptyText="No jobber bills yet." />
        </>
      )}
      {recording && (
        <RecordDialog
          jobs={chosen}
          onClose={() => setRecording(false)}
          onDone={(bill) => {
            toast(`${bill.number} is recorded.`);
            setRecording(false);
            setTicked([]);
            refresh();
          }}
        />
      )}
    </div>
  );
}
