"use client";

import { canSee } from "@enzi/domain/access";
import { trialBalance } from "@enzi/domain/finance/journal";
import { ageingOf } from "@enzi/domain/finance/payables";
import { owedMinor, receivableCheck, unusedMinor, type CustomerReceipt, type OpenInvoice } from "@enzi/domain/finance/receivables";
import { Button, DataTable, DetailPanel, ErrorState, FilterChips, KpiTile, SegmentedControl, StatusPill, formatDate, toast } from "@enzi/ui";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState, type ComponentProps } from "react";

import { useSession } from "@/src/data/session";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";

import { useActor } from "../../buying/requisitions/ctx";
import { useChart } from "../chart/data";
import { journalHooks } from "../data";
import { AgeingTables } from "../payables/ageing";
import { rupees, useReceivables, writeOff } from "./data";
import { ReasonDialog } from "./receipt-detail";

const TABS = [
  { value: "open", label: "Open invoices" },
  { value: "ageing", label: "Ageing" },
  { value: "receipts", label: "Receipts" },
  { value: "write-offs", label: "Write-offs" },
];
const total = <T,>(rows: readonly T[], of: (r: T) => number) => rows.reduce((s, r) => s + of(r), 0);
const statementHref = (customerId: string) => `/money/receivables/statement?customer=${encodeURIComponent(customerId)}`;
const link = "text-sm font-medium text-primary-text underline";

/** Owed (open invoices less money not used), and how much of the open invoices is past due. */
function figures(open: readonly OpenInvoice[], receipts: readonly CustomerReceipt[], today: string) {
  return {
    owed: total(open, (i) => i.openMinor) - total(receipts, unusedMinor),
    overdue: total(open.filter((i) => i.openMinor > 0 && i.dueOn < today), (i) => i.openMinor),
    unused: total(receipts, unusedMinor),
  };
}

/** 1200 in the India book against the open invoices less unused money. */
function BooksCheck({ open, receipts }: { open: readonly OpenInvoice[]; receipts: readonly CustomerReceipt[] }) {
  const journals = journalHooks.useList({ pageSize: 10_000 });
  const { chart, isPending } = useChart();
  if (journals.isError) return <ErrorState message="The books could not be loaded." onRetry={() => void journals.refetch()} />;
  if (journals.isPending || isPending) return null;
  const rows = trialBalance(journals.data.items, { companyId: "co-in", from: "0001-01-01", to: "9999-12-31" }, chart);
  const check = receivableCheck(rows, open, receipts);
  if (check.difference === 0) return <StatusPill tone="green">Books agree</StatusPill>;
  return (
    <p className="text-sm">
      <StatusPill tone="amber">Books differ by {rupees(Math.abs(check.difference))}</StatusPill> Account 1200 has {rupees(check.gl)}; the invoices and receipts give {rupees(check.subledger)}. Post new events on Money › Overview.
    </p>
  );
}

/** Money › Receivables: what business customers owe, how old it is, the money received and what was written off. */
export function Receivables() {
  const r = useReceivables();
  const { can } = useSession();
  const { ctx } = useActor();
  const qc = useQueryClient();
  const [tab, setTab] = useState("open");
  const [show, setShow] = useState("all");
  const [writing, setWriting] = useState<OpenInvoice | undefined>();

  const open = r.open.filter((i) => i.openMinor > 0);
  const shown = show === "all" ? open : open.filter((i) => i.dueOn < r.today);
  const sum = figures(r.open, r.receipts, r.today);
  const ageing = ageingOf(
    [
      ...open.map((i) => ({ partyId: i.customerId, currency: "INR", due: i.dueOn, minor: i.openMinor })),
      // Money not used yet counts against the customer, and is never "late".
      ...r.receipts.filter((x) => unusedMinor(x) > 0).map((x) => ({ partyId: x.customerId, currency: "INR", due: r.today, minor: -unusedMinor(x) })),
    ],
    r.today,
  );

  const receiptColumns = (kind: CustomerReceipt["kind"]): ComponentProps<typeof DataTable<CustomerReceipt>>["columns"] => [
    { id: "number", header: "Number", accessorFn: (x) => x.number, cell: ({ row: { original: x } }) => <Link href={recordHref("receivables", x.id)} className={link}>{x.number}</Link> },
    { id: "date", header: "Date", accessorFn: (x) => x.on, cell: ({ row: { original: x } }) => formatDate(x.on) },
    { id: "customer", header: "Customer", accessorFn: (x) => r.nameOf(x.customerId) },
    { id: "amount", header: "Amount", accessorFn: (x) => x.amountMinor, cell: ({ getValue }) => rupees(getValue<number>()), meta: { numeric: true } },
    kind === "receipt"
      ? { id: "unused", header: "Not used", accessorFn: (x) => unusedMinor(x), cell: ({ getValue }) => rupees(getValue<number>()), meta: { numeric: true } }
      : { id: "why", header: "Reason", accessorFn: (x) => x.note ?? "" },
    { id: "status", header: "Status", accessorFn: (x) => (x.cancelled ? "Cancelled" : ""), cell: ({ row: { original: x } }) => (x.cancelled ? <StatusPill tone="red">Cancelled</StatusPill> : null) },
  ];
  const receiptTable = (kind: CustomerReceipt["kind"], caption: string, emptyText: string) => (
    <DataTable
      key={kind}
      caption={caption}
      data={r.receipts.filter((x) => x.kind === kind).sort((a, b) => b.number.localeCompare(a.number))}
      columns={receiptColumns(kind)}
      loading={r.loading}
      emptyText={emptyText}
    />
  );

  return (
    <>
      <PageHeader
        eyebrow="Money"
        title="Receivables"
        subtitle="What business customers owe us."
        actions={
          <>
            <Button asChild variant="outline">
              <Link href="/money/receivables/statement">Statement</Link>
            </Button>
            {can("money.post") && (
              <Button asChild>
                <Link href="/money/receivables/new">Record a receipt</Link>
              </Button>
            )}
          </>
        }
      />
      <div className="mt-6 flex flex-col gap-4">
        {r.failed ? (
          <ErrorState message="Receivables could not be loaded." onRetry={r.refetch} />
        ) : (
          <>
            {!r.loading && (
              <>
                <div className="grid gap-4 sm:grid-cols-3">
                  <KpiTile label="Owed" value={rupees(sum.owed)} />
                  <KpiTile label="Overdue" value={rupees(sum.overdue)} />
                  <KpiTile label="Unused money" value={rupees(sum.unused)} />
                </div>
                <BooksCheck open={r.open} receipts={r.receipts} />
              </>
            )}
            <SegmentedControl aria-label="Receivables view" options={TABS} value={tab} onValueChange={setTab} />
            {tab === "open" ? (
              <>
                <FilterChips aria-label="Which invoices" options={[{ value: "all", label: "All open" }, { value: "overdue", label: "Overdue only" }]} value={show} onValueChange={setShow} />
                <DataTable
                  caption="Open invoices"
                  data={shown}
                  loading={r.loading}
                  emptyText="Nothing is open."
                  columns={[
                    { id: "customer", header: "Customer", accessorFn: (i) => r.nameOf(i.customerId) },
                    { id: "invoice", header: "Invoice", accessorFn: (i) => i.number, cell: ({ row: { original: i } }) => <Link href={recordHref("tax-invoices", i.id)} className={link}>{i.number}</Link> },
                    { id: "date", header: "Date", accessorFn: (i) => i.date, cell: ({ row: { original: i } }) => formatDate(i.date) },
                    { id: "due", header: "Due date", accessorFn: (i) => i.dueOn, cell: ({ row: { original: i } }) => formatDate(i.dueOn) },
                    { id: "total", header: "Total", accessorFn: (i) => i.totalMinor, cell: ({ getValue }) => rupees(getValue<number>()), meta: { numeric: true } },
                    { id: "open", header: "Open", accessorFn: (i) => i.openMinor, cell: ({ getValue }) => rupees(getValue<number>()), meta: { numeric: true } },
                    { id: "flag", header: "Status", accessorFn: (i) => (i.dueOn < r.today ? "Overdue" : "Not due"), cell: ({ row: { original: i } }) => (i.dueOn < r.today ? <StatusPill tone="red">Overdue</StatusPill> : null) },
                    { id: "statement", header: "Account", cell: ({ row: { original: i } }) => <Link href={statementHref(i.customerId)} className={link}>Statement</Link> },
                    ...(can("journal.control")
                      ? [
                          {
                            id: "actions",
                            header: "Actions",
                            cell: ({ row: { original: i } }: { row: { original: OpenInvoice } }) => (
                              <Button size="sm" variant="outline" onClick={() => setWriting(i)}>
                                Write off
                              </Button>
                            ),
                          },
                        ]
                      : []),
                  ]}
                />
              </>
            ) : tab === "ageing" ? (
              <AgeingTables ageing={ageing} partyName={r.nameOf} heading="Customer" caption="Receivables ageing" empty={{ title: "Nothing is owed", description: "No open business invoices and no unused money." }} />
            ) : tab === "receipts" ? (
              receiptTable("receipt", "Receipts", "No receipts yet.")
            ) : (
              receiptTable("write-off", "Write-offs", "Nothing has been written off.")
            )}
          </>
        )}
      </div>
      {writing && (
        <ReasonDialog
          title={`Write off ${rupees(writing.openMinor)} on ${writing.number}?`}
          description="The invoice is closed and the amount goes to bad debts. GST is not taken back."
          action="Write off"
          onClose={() => setWriting(undefined)}
          onSubmit={async (reason) => {
            const result = await writeOff(writing.id, reason, ctx());
            if (!result.ok) return result.error;
            await qc.invalidateQueries();
            toast(`${result.receipt.number} is written off.`);
          }}
        />
      )}
    </>
  );
}

/** The money part of a business customer's page. */
export function CustomerBalance({ customerId }: { customerId: string }) {
  const r = useReceivables();
  const { user } = useSession();
  if (r.failed) return <ErrorState message="What this customer owes could not be loaded." onRetry={r.refetch} />;
  if (r.loading) return null;
  const mine = r.open.filter((i) => i.customerId === customerId);
  const receipts = r.receipts.filter((x) => x.customerId === customerId);
  return (
    <section className="flex flex-col gap-2" aria-label="Money owed">
      <DetailPanel
        title="Money owed"
        items={[
          { label: "Owed now", value: rupees(owedMinor(customerId, r.open, r.receipts)) },
          { label: "Overdue", value: rupees(figures(mine, receipts, r.today).overdue) },
        ]}
      />
      {canSee(user, "money") && (
        <Link href={statementHref(customerId)} className={link}>
          Statement
        </Link>
      )}
    </section>
  );
}
