"use client";

import { type RollRow, type RollState, ROLL_STATE_LABELS } from "@enzi/domain/stock/roll";
import type { ReleaseTo } from "@enzi/domain/stock/receipt-stock";
import { Button, DataTable, EmptyState, FieldError, FilterChips, Skeleton, StatusPill, formatDate, formatQty, toast } from "@enzi/ui";
import Link from "next/link";
import { useState, type ComponentProps } from "react";
import { useSession } from "@/src/data/session";
import { useMasters } from "@/src/modules/buying/masters";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { rollHref, rollsText, useRollDecision, useRolls } from "./data";

const STATE_TONE: Record<RollState, "neutral" | "green" | "amber" | "red"> = {
  "awaiting-inspection": "neutral",
  ready: "green",
  held: "amber",
  rejected: "red",
  "used-up": "neutral",
};

export function RollStatePill({ state }: { state: RollState }) {
  return (
    <StatusPill tone={STATE_TONE[state]} className={state === "used-up" ? "opacity-60" : undefined}>
      {ROLL_STATE_LABELS[state]}
    </StatusPill>
  );
}

const CHIPS = [
  { value: "stock", label: "In stock" },
  { value: "awaiting-inspection", label: "Waiting for inspection" },
  { value: "held", label: "On hold" },
  { value: "rejected", label: "Rejected" },
  { value: "used-up", label: "Used up" },
  { value: "all", label: "All" },
];

export const R6_SENTENCE = "Only quality control or the founder can pass, hold or reject rolls.";

const ACTIONS: { to: ReleaseTo; label: string }[] = [
  { to: "ready", label: "Pass" },
  { to: "held", label: "Hold" },
  { to: "rejected", label: "Reject" },
];

const decidable = (r: RollRow) => r.state === "awaiting-inspection" || r.state === "held";

export function RollsPage() {
  const { can } = useSession();
  const m = useMasters();
  const { rows, loading } = useRolls();
  const decide = useRollDecision();
  const [filter, setFilter] = useState("stock");
  const [picked, setPicked] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const mayRelease = can("stock.release");

  const shown = rows.filter((r) => (filter === "all" ? true : filter === "stock" ? r.state === "awaiting-inspection" || r.state === "ready" || r.state === "held" : r.state === filter));
  const chosen = rows.filter((r) => picked.includes(r.code));
  const n = chosen.length;
  const run = async (to: ReleaseTo) => {
    setBusy(true);
    const problem = await decide(chosen, to);
    setBusy(false);
    setError(problem ?? "");
    if (problem) return toast(problem);
    setPicked([]);
    toast(`${rollsText(n, to)}.`);
  };

  const columns: ComponentProps<typeof DataTable<RollRow>>["columns"] = [
    {
      id: "code",
      header: "Roll",
      accessorFn: (r) => r.code,
      cell: ({ row: { original: r } }) => (
        <Link href={rollHref(r.code)} className="font-mono text-[13px] font-semibold text-primary-text underline">
          {r.code}
        </Link>
      ),
    },
    { id: "material", header: "Material", accessorFn: (r) => `${m.material(r.materialId)?.code ?? r.materialId} · ${m.materialLabel(r.materialId)}` },
    { id: "dyeLot", header: "Dye lot", accessorFn: (r) => r.dyeLot },
    { id: "shade", header: "Shade", accessorFn: (r) => r.shade ?? "Not set" },
    { id: "left", header: "Left", meta: { numeric: true }, accessorFn: (r) => r.left, cell: ({ row: { original: r } }) => formatQty(r.left, r.uom) },
    { id: "received", header: "Received", meta: { numeric: true }, accessorFn: (r) => r.received, cell: ({ row: { original: r } }) => formatQty(r.received, r.uom) },
    { id: "state", header: "State", accessorFn: (r) => ROLL_STATE_LABELS[r.state], cell: ({ row: { original: r } }) => <RollStatePill state={r.state} /> },
    { id: "place", header: "Place", accessorFn: (r) => m.location(r.locationId)?.name ?? r.locationId },
    {
      id: "receipt",
      header: "Receipt",
      accessorFn: (r) => r.receiptNumber,
      cell: ({ row: { original: r } }) => (
        <Link href={recordHref("receipts", r.receiptId)} className="font-mono text-[13px] text-primary-text underline">
          {r.receiptNumber}
        </Link>
      ),
    },
    { id: "receivedOn", header: "Received on", accessorFn: (r) => r.receivedOn, cell: ({ row: { original: r } }) => formatDate(r.receivedOn) },
  ];

  if (loading || m.loading) return <Skeleton className="h-64 w-full" aria-busy />;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Stock"
        title="Fabric rolls"
        subtitle="Every fabric roll received, with its dye lot, shade and quality check. Only passed rolls can be issued to a factory."
        back={{ label: "Stock", href: "/stock" }}
      />
      {!mayRelease && <p className="text-sm text-muted-foreground">{R6_SENTENCE}</p>}
      <FilterChips aria-label="Roll state" options={CHIPS} value={filter} onValueChange={setFilter} />
      {mayRelease && n > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {ACTIONS.map((a) => (
            <Button key={a.to} variant="outline" loading={busy} onClick={() => void run(a.to)}>
              {`${a.label} ${n} ${n === 1 ? "roll" : "rolls"}`}
            </Button>
          ))}
        </div>
      )}
      {error && <FieldError>{error}</FieldError>}
      {rows.length === 0 ? (
        <EmptyState title="No fabric rolls yet. Record rolls on a fabric receipt line." />
      ) : (
        <DataTable
          data={shown}
          columns={columns}
          caption="Fabric rolls"
          searchable
          emptyText="No roll matches this filter."
          selection={
            mayRelease
              ? { selected: picked, onChange: setPicked, rowId: (r) => r.code, label: (r) => `Select roll ${r.code}`, canSelect: decidable }
              : undefined
          }
        />
      )}
    </div>
  );
}
