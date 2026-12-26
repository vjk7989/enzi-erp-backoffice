"use client";

import { STATE_LABEL } from "../overview/views";
import { canRelease, receiptStock, RELEASE_TARGETS, type DecisionReason, type ReleaseInput, type ReleaseTo } from "@enzi/domain/stock/receipt-stock";
import { balances, isMaterialSku, onHand, type BalanceRow, type Movement } from "@enzi/domain/stock/ledger";
import { Button, Card, CardContent, CardHeader, CardTitle, EmptyState, formatDate, Input, Skeleton, toast } from "@enzi/ui";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { useSession } from "@/src/data/session";
import { receiptHooks } from "../../buying/receipts/data";
import { useMasters } from "@/src/modules/buying/masters";
import { PageHeader } from "@/src/shell/page-header";
import { recordHref } from "@/src/shell/links";
import { useMovements } from "../ledger/data";
import { ALL as ALL_STYLES, skuLabel, stylesHooks } from "../styles/data";
import { transferHooks } from "../transfers/data";
import { useRelease } from "./data";
import { DefectDialog, ReasonLine } from "./defect-dialog";

const ACTIONS: { to: ReleaseTo; label: string }[] = [
  { to: "ready", label: "Pass" },
  { to: "held", label: "Hold" },
  { to: "rejected", label: "Reject" },
];

function Row({ source, row, skuName, place, owner, why }: { source: ReleaseInput["source"]; row: BalanceRow; skuName: string; place: string; owner: string; why?: ReactNode }) {
  const { user } = useSession();
  const release = useRelease();
  const [qty, setQty] = useState(String(row.qty));
  const [busy, setBusy] = useState(false);
  /** The hold or reject waiting for its reason. */
  const [asking, setAsking] = useState<ReleaseTo>();
  const from = row.state as "awaiting-inspection" | "held";
  const n = Number(qty);
  const valid = Number.isInteger(n) && n > 0 && n <= row.qty;
  const save = (to: ReleaseTo, reason?: DecisionReason) => release([{ source, skuId: row.skuId, locationId: row.locationId, ownerId: row.ownerId, from, to, qty: n, ...reason }]);
  const pass = async () => {
    setBusy(true);
    const err = await save("ready");
    setBusy(false);
    if (err) toast(err);
  };
  return (
    <tr>
      <th scope="row" className="text-left font-medium">{skuName}</th>
      <td>{place}</td>
      <td>{owner}</td>
      <td>
        {STATE_LABEL[row.state]}
        {why}
      </td>
      <td className="text-right">{row.qty}</td>
      <td>
        {canRelease(user) ? (
          <span className="flex items-center gap-2">
            <Input aria-label={`Pieces to release, ${skuName} ${STATE_LABEL[row.state]}`} className="w-20" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} />
            {ACTIONS.filter((a) => RELEASE_TARGETS[from].includes(a.to)).map((a) => (
              <Button key={a.to} size="sm" variant="outline" loading={busy} disabled={!valid} aria-label={`${a.label} ${skuName} ${STATE_LABEL[row.state]}`} onClick={() => (a.to === "ready" ? void pass() : setAsking(a.to))}>
                {a.label}
              </Button>
            ))}
          </span>
        ) : (
          <span className="text-muted-foreground">View only</span>
        )}
        {asking && <DefectDialog title={`${asking === "held" ? "Hold" : "Reject"} ${n} × ${skuName}`} onSave={(reason) => save(asking, reason)} onClose={() => setAsking(undefined)} />}
      </td>
    </tr>
  );
}

const toDecide = (rows: readonly BalanceRow[]) => rows.filter((x) => !isMaterialSku(x.skuId) && (x.state === "awaiting-inspection" || x.state === "held"));

/**
 * What one transfer still has to be decided. Putaway moves carry another reference, so the transfer's own balance stays
 * put; it is capped by what the place really holds in that state.
 */
const transferStock = (movements: readonly Movement[], transferId: string): BalanceRow[] =>
  toDecide(balances(movements.filter((m) => m.refType === "transfer" && m.refId === transferId)))
    .map((r) => ({ ...r, qty: Math.min(r.qty, onHand(movements, { skuId: r.skuId, locationId: r.locationId, state: r.state, ownerId: r.ownerId })) }))
    .filter((r) => r.qty > 0);

/** Garments waiting to be checked or on hold, from the ledger, grouped by the receipt or transfer they came in on. */
export function InspectionQueue() {
  const m = useMasters();
  const { data: receipts, isPending } = receiptHooks.useList({ pageSize: 10_000 });
  const { data: movements, isPending: loadingMoves } = useMovements();
  const { data: transfers, isPending: loadingTransfers } = transferHooks.useList({ pageSize: 10_000 });
  const { data: styles } = stylesHooks.useList(ALL_STYLES);

  if (m.loading || isPending || loadingMoves || loadingTransfers) return <Skeleton className="h-64 w-full" aria-busy />;
  const groups = [
    ...(receipts?.items ?? [])
      .filter((r) => r.status === "posted")
      .map((r) => ({
        source: { type: "receipt" as const, id: r.id },
        number: r.number,
        href: recordHref("receipts", r.id),
        note: "",
        rows: toDecide(receiptStock(movements ?? [], r.id)),
      })),
    ...(transfers?.items ?? []).map((t) => ({
      source: { type: "transfer" as const, id: t.id },
      number: t.number,
      href: recordHref("transfers", t.id),
      note: `From ${m.location(t.fromLocationId)?.name ?? t.fromLocationId}${t.receivedAt ? ` · received ${formatDate(t.receivedAt.slice(0, 10))}` : ""}`,
      rows: transferStock(movements ?? [], t.id),
    })),
  ].filter((g) => g.rows.length > 0);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Stock" title="Inspection" subtitle="Garments waiting for a quality check, or on hold. Passing moves them to ready to sell." back={{ label: "Stock", href: "/stock" }} />
      {groups.length === 0 ? (
        <EmptyState title="Nothing is waiting for inspection." />
      ) : (
        groups.map(({ source, number, href, note, rows }) => (
          <Card key={source.id}>
            <CardHeader>
              <CardTitle>
                <h2>
                  <Link href={href} className="font-mono text-primary-text underline">
                    {number}
                  </Link>
                </h2>
              </CardTitle>
              {note && <p className="text-sm text-muted-foreground">{note}</p>}
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-sm">
                <caption className="sr-only">Stock waiting on {number}</caption>
                <thead>
                  <tr className="text-left">
                    <th scope="col">Item</th>
                    <th scope="col">Place</th>
                    <th scope="col">Owner</th>
                    <th scope="col">State</th>
                    <th scope="col" className="text-right">Pieces</th>
                    <th scope="col">Decide</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <Row
                      key={`${row.skuId}|${row.locationId}|${row.state}|${row.ownerId}|${row.qty}`}
                      source={source}
                      row={row}
                      why={row.state === "held" && <ReasonLine movements={movements ?? []} source={source} skuId={row.skuId} lotId={row.lotId} state={row.state} />}
                      skuName={skuLabel(row.skuId, styles?.items ?? [])}
                      place={m.location(row.locationId)?.name ?? row.locationId}
                      owner={m.companies.find((c) => c.id === row.ownerId)?.name ?? row.ownerId}
                    />
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        ))
      )}
    </div>
  );
}
