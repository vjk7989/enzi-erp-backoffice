"use client";

/** Money › Claims: every claim on a carrier, insurer or courier, newest first. Money is recorded on the claimed record. */
import { canSee } from "@enzi/domain/access";
import { localToday } from "@enzi/domain/dates";
import type { Claim } from "@enzi/domain/finance/claim";
import { advanceMoney } from "@enzi/domain/finance/supplier-advance";
import { Button, EmptyState, FilterChips, StatusPill } from "@enzi/ui";
import Link from "next/link";
import { useState, type ComponentProps } from "react";

import { useSession } from "@/src/data/session";
import { AccessDenied } from "@/src/shell/access-denied";
import { recordHref } from "@/src/shell/links";
import { ListScreen } from "@/src/shell/list-screen";

import { receiptHooks } from "../../buying/receipts/data";
import { incomingHooks } from "../../buying/shipments/data";
import { downloadCsv, toCsv } from "../../buying/reports/csv";
import { shipmentHooks } from "../../selling/shipments/data";
import { BANK_NOTE } from "./claim-card";
import { claimHooks } from "./data";

const ALL = { pageSize: 10_000 } as const;
const STATUSES = [
  { value: "all", label: "All" },
  { value: "open", label: "Open" },
  { value: "recovered", label: "Recovered" },
  { value: "closed", label: "Closed" },
];
const LABELS = { open: "Open", recovered: "Recovered", closed: "Closed" } as const;
const TONES = { open: "amber", recovered: "green", closed: "neutral" } as const;

type Row = Claim & { sourceText: string; href: string; age: number | "" };

/** Whole days since the claim was raised. */
const daysSince = (at: string) => Math.round((Date.parse(localToday()) - Date.parse(localToday(new Date(at)))) / 86_400_000);

/** "€400.00, S$20.00": one total per currency, never added across currencies. */
const perCurrency = (amounts: readonly { currency: string; amount: number }[]) => {
  const totals = new Map<string, number>();
  for (const a of amounts) totals.set(a.currency, (totals.get(a.currency) ?? 0) + a.amount);
  return [...totals].map(([currency, amount]) => advanceMoney(amount, currency)).join(", ");
};

const columns: ComponentProps<typeof ListScreen<Row>>["columns"] = [
  { id: "number", header: "Number", accessorFn: (r) => r.number },
  { id: "against", header: "Against", accessorFn: (r) => r.against },
  {
    id: "source",
    header: "Source",
    accessorFn: (r) => r.sourceText,
    cell: ({ row }) => (
      <Link href={row.original.href} className="font-semibold text-primary-text underline">
        {row.original.sourceText}
      </Link>
    ),
  },
  { id: "value", header: "Value", accessorFn: (r) => r.value, cell: ({ row: { original: r } }) => advanceMoney(r.value, r.currency), meta: { numeric: true } },
  {
    id: "recovered",
    header: "Recovered",
    accessorFn: (r) => r.recovered?.amount ?? 0,
    cell: ({ row: { original: r } }) => (r.recovered ? advanceMoney(r.recovered.amount, r.currency) : "—"),
    meta: { numeric: true },
  },
  { id: "age", header: "Age (days)", accessorFn: (r) => r.age, meta: { numeric: true } },
  { id: "status", header: "Status", accessorFn: (r) => LABELS[r.status], cell: ({ row }) => <StatusPill tone={TONES[row.original.status]}>{LABELS[row.original.status]}</StatusPill> },
];

export function ClaimList() {
  const { user } = useSession();
  const claims = claimHooks.useList(ALL);
  const receipts = receiptHooks.useList(ALL);
  const parcels = shipmentHooks.useList(ALL);
  const incoming = incomingHooks.useList(ALL);
  const [status, setStatus] = useState("all");

  if (!canSee(user, "money")) return <AccessDenied area="Money" />;

  const sourceOf = ({ type, id }: Claim["source"]) => {
    if (type === "receipt") return { sourceText: `Receipt ${receipts.data?.items.find((r) => r.id === id)?.number ?? id}`, href: recordHref("receipts", id) };
    if (type === "parcel") return { sourceText: `Parcel ${parcels.data?.items.find((s) => s.id === id)?.number ?? id}`, href: recordHref("shipments", id) };
    const number = incoming.data?.items.find((s) => s.id === id)?.number;
    return { sourceText: number ? `Shipment ${number}` : "Incoming shipment", href: recordHref("incoming-shipments", id) };
  };
  const all = claims.data?.items ?? [];
  const rows: Row[] = all
    .filter((c) => status === "all" || c.status === status)
    .sort((a, b) => b.number.localeCompare(a.number))
    .map((c) => ({ ...c, ...sourceOf(c.source), age: c.status === "open" ? daysSince(c.createdAt) : ("" as const) }));
  const claimed = perCurrency(rows.map((r) => ({ currency: r.currency, amount: r.value })));
  const recovered = perCurrency(rows.flatMap((r) => (r.recovered ? [{ currency: r.currency, amount: r.recovered.amount }] : [])));
  const exportCsv = () =>
    downloadCsv(
      "claims.csv",
      toCsv(
        ["Number", "Against", "Source", "Currency", "Value", "Recovered", "Age (days)", "Status"],
        rows.map((r) => [r.number, r.against, r.sourceText, r.currency, r.value, r.recovered?.amount ?? "", r.age, LABELS[r.status]]),
      ),
    );

  return (
    <ListScreen
      eyebrow="Money"
      title="Claims"
      subtitle={all.some((c) => c.status === "recovered") ? BANK_NOTE : "Claims on carriers, insurers and couriers for goods lost or damaged."}
      actions={
        rows.length > 0 ? (
          <Button variant="outline" onClick={exportCsv}>
            Download as CSV
          </Button>
        ) : undefined
      }
      filters={<FilterChips aria-label="Status" options={STATUSES} value={status} onValueChange={setStatus} />}
      rows={rows}
      total={all.length}
      noun="claims"
      caption={[`${rows.length} of ${all.length} claims`, claimed && `claimed ${claimed}`, recovered && `recovered ${recovered}`].filter(Boolean).join(" · ")}
      columns={columns}
      searchable
      loading={claims.isPending}
      error={claims.isError ? "The claims could not be loaded." : undefined}
      onRetry={() => void claims.refetch()}
      emptyText="No claim matches this filter."
      empty={<EmptyState title="No claims yet." description="Raise one from a receipt, a lost shipment or a lost parcel." />}
    />
  );
}
