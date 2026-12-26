"use client";

import { type RollRow, type RollState, ROLL_STATE_LABELS } from "@enzi/domain/stock/roll";
import { overFabricLimit } from "@enzi/domain/stock/fabric-score";
import type { DecisionReason, ReleaseTo } from "@enzi/domain/stock/receipt-stock";
import { Button, DataTable, EmptyState, FieldError, FilterChips, Skeleton, StatusPill, formatDate, formatQty, toast } from "@enzi/ui";
import Link from "next/link";
import { useState, type ComponentProps } from "react";
import { usePolicies } from "@/src/data/policies";
import { useSession } from "@/src/data/session";
import { useMasters } from "@/src/modules/buying/masters";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { DefectDialog, ReasonLine } from "../inspection/defect-dialog";
import { rollHref, rollsText, useRollDecision, useRolls } from "./data";
import { PassNoteDialog } from "./fabric-check";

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
  usePolicies(); // the note rule follows the limit
  const m = useMasters();
  const { rows, ledger, loading } = useRolls();
  const decide = useRollDecision();
  const [filter, setFilter] = useState("stock");
  const [picked, setPicked] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  /** The hold or reject waiting for its reason. */
  const [asking, setAsking] = useState<ReleaseTo>();
  /** A pass over the fabric limit waiting for its note. */
  const [noting, setNoting] = useState(false);
  const mayRelease = can("stock.release");

  const shown = rows.filter((r) => (filter === "all" ? true : filter === "stock" ? r.state === "awaiting-inspection" || r.state === "ready" || r.state === "held" : r.state === filter));
  const chosen = rows.filter((r) => picked.includes(r.code));
  const n = chosen.length;
  const over = chosen.filter((r) => overFabricLimit(r.check));
  const save = async (to: ReleaseTo, why?: DecisionReason) => {
    const problem = await decide(chosen, to, why);
    if (!problem) {
      setError("");
      setPicked([]);
      toast(`${rollsText(n, to)}.`);
    }
    return problem;
  };
  const pass = async () => {
    setBusy(true);
    const problem = await save("ready");
    setBusy(false);
    setError(problem ?? "");
    if (problem) toast(problem);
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
    { id: "state", header: "State", accessorFn: (r) => ROLL_STATE_LABELS[r.state], cell: ({ row: { original: r } }) => (
        <span className="flex flex-col items-start gap-1">
          <RollStatePill state={r.state} />
          {(r.state === "held" || r.state === "rejected") && <ReasonLine movements={ledger} source={{ type: "receipt", id: r.receiptId }} skuId={r.materialId} lotId={r.code} state={r.state} />}
        </span>
      ),
    },
    { id: "score", header: "Score", meta: { numeric: true }, accessorFn: (r) => r.check?.score.toFixed(2) ?? "—" },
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
            <Button key={a.to} variant="outline" loading={busy} onClick={() => (a.to !== "ready" ? setAsking(a.to) : over.length > 0 ? setNoting(true) : void pass())}>
              {`${a.label} ${n} ${n === 1 ? "roll" : "rolls"}`}
            </Button>
          ))}
        </div>
      )}
      {asking && <DefectDialog title={`${asking === "held" ? "Hold" : "Reject"} ${n} ${n === 1 ? "roll" : "rolls"}`} onSave={(why) => save(asking, why)} onClose={() => setAsking(undefined)} />}
      {noting && <PassNoteDialog title={`Pass ${n} ${n === 1 ? "roll" : "rolls"}`} rolls={over} onSave={(note) => save("ready", { note })} onClose={() => setNoting(false)} />}
      {error && <FieldError>{error}</FieldError>}
      {rows.length === 0 ? (
        <EmptyState title="No fabric rolls yet. Record rolls on a fabric receipt line." />
      ) : (
        <DataTable
          data={shown.map((r) => ({ ...r, id: r.code }))}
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
