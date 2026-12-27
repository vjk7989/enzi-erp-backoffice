"use client";

import { RELEASE_TARGETS, reasonsFor, type DecisionReason, type ReleaseTo } from "@enzi/domain/stock/receipt-stock";
import { overFabricLimit } from "@enzi/domain/stock/fabric-score";
import type { Movement } from "@enzi/domain/stock/ledger";
import type { RollIssue } from "@enzi/domain/stock/roll";
import { Button, DataTable, DetailPanel, EmptyState, Skeleton, formatDate, formatDateTime, formatQty, toast } from "@enzi/ui";
import Link from "next/link";
import { useState, type ComponentProps } from "react";
import { usePolicies } from "@/src/data/policies";
import { useSession } from "@/src/data/session";
import { useMasters } from "@/src/modules/buying/masters";
import { newActionHref, recordHref } from "@/src/shell/links";
import { ALL as ALL_TYPES, defectTypeHooks } from "../../making/defects/data";
import { PageHeader } from "@/src/shell/page-header";
import { DefectDialog, ReasonLine } from "../inspection/defect-dialog";
import { STATE_LABEL } from "../overview/views";
import { rollsText, useRollDecision, useRolls } from "./data";
import { FabricCheck, PassNoteDialog } from "./fabric-check";
import { R6_SENTENCE, RollStatePill } from "./rolls-page";

const ACTIONS: { to: ReleaseTo; label: string }[] = [
  { to: "ready", label: "Pass" },
  { to: "held", label: "Hold" },
  { to: "rejected", label: "Reject" },
];

const kindLabel = (k: string) => k[0].toUpperCase() + k.slice(1).replace(/-/g, " ");
const back = { label: "Fabric rolls", href: "/stock/rolls" };

export function RollDetail({ id }: { id: string }) {
  const { can } = useSession();
  usePolicies(); // the advice follows the limit
  const { data: types } = defectTypeHooks.useList(ALL_TYPES);
  const m = useMasters();
  const { rows, ledger, pos, loading } = useRolls();
  const decide = useRollDecision();
  const [busy, setBusy] = useState(false);
  /** The hold or reject waiting for its reason. */
  const [asking, setAsking] = useState<ReleaseTo>();
  /** A pass over the fabric limit waiting for its note. */
  const [noting, setNoting] = useState(false);

  if (loading || m.loading) return <Skeleton className="h-64 w-full" aria-busy />;
  const roll = rows.find((r) => r.code === id);
  if (!roll) {
    return (
      <EmptyState
        title="That roll does not exist."
        action={
          <Button asChild variant="outline">
            <Link href={back.href}>Back to fabric rolls</Link>
          </Button>
        }
      />
    );
  }

  const material = `${m.material(roll.materialId)?.code ?? roll.materialId} · ${m.materialLabel(roll.materialId)}`;
  const targets = can("stock.release") ? ((RELEASE_TARGETS as Record<string, readonly ReleaseTo[] | undefined>)[roll.state] ?? []) : [];
  /** Set for a held or rejected roll: where "Open corrective action" goes. */
  let actionHref: string | undefined;
  if ((roll.state === "held" || roll.state === "rejected") && types && can("inspection.manage")) {
    const why = reasonsFor(ledger, { source: { type: "receipt", id: roll.receiptId }, skuId: roll.materialId, lotId: roll.code, state: roll.state })[0];
    const defect = types.items.find((x) => x.id === why?.defectTypeId)?.name;
    actionHref = newActionHref({ supplier: pos.find((p) => p.id === roll.poId)?.supplierId, problem: defect ? `Roll ${roll.code}: ${defect}` : `Roll ${roll.code}`, type: "roll", source: roll.code });
  }
  const history = ledger.filter((x) => x.lotId === roll.code);
  const save = async (to: ReleaseTo, why?: DecisionReason) => {
    const problem = await decide([roll], to, why);
    if (!problem) toast(`${rollsText(1, to)}.`);
    return problem;
  };
  const pass = async () => {
    setBusy(true);
    const problem = await save("ready");
    setBusy(false);
    if (problem) toast(problem);
  };

  // a converted roll shows all 3 decimals the ledger keeps; any other reads as every quantity does
  const qtyText = (qty: number) => (roll.measured ? `${qty.toLocaleString("en-IN")} ${roll.uom}` : formatQty(qty, roll.uom));
  const issueColumns: ComponentProps<typeof DataTable<RollIssue>>["columns"] = [
    {
      id: "po",
      header: "Work order",
      accessorFn: (i) => i.poNumber,
      cell: ({ row: { original: i } }) => (
        <Link href={recordHref("purchase-orders", i.poId)} className="font-mono text-[13px] text-primary-text underline">
          {i.poNumber}
        </Link>
      ),
    },
    { id: "qty", header: "Quantity", meta: { numeric: true }, accessorFn: (i) => i.qty, cell: ({ row: { original: i } }) => qtyText(i.qty) },
    { id: "at", header: "On", accessorFn: (i) => i.at, cell: ({ row: { original: i } }) => formatDateTime(i.at) },
    { id: "by", header: "By", accessorFn: (i) => i.by },
  ];
  const historyColumns: ComponentProps<typeof DataTable<Movement>>["columns"] = [
    { id: "at", header: "When", accessorFn: (x) => x.at, cell: ({ row: { original: x } }) => formatDateTime(x.at) },
    { id: "kind", header: "What", accessorFn: (x) => kindLabel(x.kind) },
    { id: "state", header: "State", accessorFn: (x) => STATE_LABEL[x.state] },
    { id: "qty", header: "Quantity", meta: { numeric: true }, accessorFn: (x) => x.qty, cell: ({ row: { original: x } }) => qtyText(x.qty) },
    { id: "by", header: "By", accessorFn: (x) => x.by },
    { id: "note", header: "Note", accessorFn: (x) => x.reason ?? "" },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Stock · Fabric rolls"
        title={`Roll ${roll.code}`}
        subtitle={material}
        back={back}
        actions={
          (targets.length > 0 || actionHref) && (
            <div className="flex gap-2">
              {actionHref && (
                <Button asChild variant="outline">
                  <Link href={actionHref}>Open corrective action</Link>
                </Button>
              )}
              {ACTIONS.filter((a) => targets.includes(a.to)).map((a) => (
                <Button key={a.to} variant="outline" loading={busy} onClick={() => (a.to !== "ready" ? setAsking(a.to) : overFabricLimit(roll.check) ? setNoting(true) : void pass())}>
                  {a.label}
                </Button>
              ))}
            </div>
          )
        }
      />
      {asking && <DefectDialog title={`${asking === "held" ? "Hold" : "Reject"} roll ${roll.code}`} onSave={(why) => save(asking, why)} onClose={() => setAsking(undefined)} />}
      {noting && <PassNoteDialog title={`Pass roll ${roll.code}`} rolls={[roll]} onSave={(note) => save("ready", { note })} onClose={() => setNoting(false)} />}
      {!can("stock.release") && <p className="text-sm text-muted-foreground">{R6_SENTENCE}</p>}
      <DetailPanel
        items={[
          { label: "State", value: <RollStatePill state={roll.state} /> },
          ...(roll.state === "held" || roll.state === "rejected"
            ? [{ label: "Reason", value: <ReasonLine movements={ledger} source={{ type: "receipt", id: roll.receiptId }} skuId={roll.materialId} lotId={roll.code} state={roll.state} /> }]
            : []),
          ...(roll.check
            ? [{ label: "Fabric score", value: `${roll.check.score.toFixed(2)} points per 100 m² (${roll.check.points} points, ${roll.check.lengthM} m × ${roll.check.widthCm} cm), ${roll.check.by}` }]
            : []),
          { label: "Left", value: qtyText(roll.left) },
          { label: "Received", value: roll.measured ? `${qtyText(roll.received)} (${formatQty(roll.measured.qty, roll.measured.uom)})` : qtyText(roll.received) },
          { label: "Dye lot", value: roll.dyeLot },
          { label: "Shade", value: roll.shade ?? "Not set" },
          { label: "Place", value: m.location(roll.locationId)?.name ?? roll.locationId },
          {
            label: "Receipt",
            value: (
              <Link href={recordHref("receipts", roll.receiptId)} className="font-mono text-primary-text underline">
                {roll.receiptNumber}
              </Link>
            ),
          },
          {
            label: "Purchase order",
            value: (
              <Link href={recordHref("purchase-orders", roll.poId)} className="font-mono text-primary-text underline">
                {pos.find((p) => p.id === roll.poId)?.number ?? roll.poId}
              </Link>
            ),
          },
          { label: "Received on", value: formatDate(roll.receivedOn) },
        ]}
      />
      {targets.length > 0 && <FabricCheck key={roll.code} roll={roll} />}
      <DataTable data={roll.issuedTo} columns={issueColumns} caption="Issued to work orders" emptyText="Not issued yet." />
      <DataTable data={history} columns={historyColumns} caption="Roll history" emptyText="No movements yet." />
    </div>
  );
}
