"use client";

import { STATE_LABEL } from "../overview/views";
import { canRelease, receiptStock, RELEASE_TARGETS, type ReleaseTo } from "@enzi/domain/stock/receipt-stock";
import { isMaterialSku, type BalanceRow } from "@enzi/domain/stock/ledger";
import { Button, Card, CardContent, CardHeader, CardTitle, EmptyState, Input, Skeleton, toast } from "@enzi/ui";
import Link from "next/link";
import { useState } from "react";
import { useSession } from "@/src/data/session";
import { receiptHooks } from "../../buying/receipts/data";
import { useMasters } from "@/src/modules/buying/masters";
import { PageHeader } from "@/src/shell/page-header";
import { recordHref } from "@/src/shell/links";
import { useMovements } from "../ledger/data";
import { ALL as ALL_STYLES, skuLabel, stylesHooks } from "../styles/data";
import { useRelease } from "./data";

const ACTIONS: { to: ReleaseTo; label: string }[] = [
  { to: "ready", label: "Pass" },
  { to: "held", label: "Hold" },
  { to: "rejected", label: "Reject" },
];

function Row({ receiptId, row, skuName, place, owner }: { receiptId: string; row: BalanceRow; skuName: string; place: string; owner: string }) {
  const { user } = useSession();
  const release = useRelease();
  const [qty, setQty] = useState(String(row.qty));
  const [busy, setBusy] = useState(false);
  const from = row.state as "awaiting-inspection" | "held";
  const n = Number(qty);
  const valid = Number.isInteger(n) && n > 0 && n <= row.qty;
  const run = async (to: ReleaseTo) => {
    setBusy(true);
    const err = await release([{ receiptId, skuId: row.skuId, locationId: row.locationId, ownerId: row.ownerId, from, to, qty: n }]);
    setBusy(false);
    if (err) toast(err);
  };
  return (
    <tr>
      <th scope="row" className="text-left font-medium">{skuName}</th>
      <td>{place}</td>
      <td>{owner}</td>
      <td>{STATE_LABEL[row.state]}</td>
      <td className="text-right">{row.qty}</td>
      <td>
        {canRelease(user) ? (
          <span className="flex items-center gap-2">
            <Input aria-label={`Pieces to release, ${skuName} ${STATE_LABEL[row.state]}`} className="w-20" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} />
            {ACTIONS.filter((a) => RELEASE_TARGETS[from].includes(a.to)).map((a) => (
              <Button key={a.to} size="sm" variant="outline" loading={busy} disabled={!valid} aria-label={`${a.label} ${skuName} ${STATE_LABEL[row.state]}`} onClick={() => void run(a.to)}>
                {a.label}
              </Button>
            ))}
          </span>
        ) : (
          <span className="text-muted-foreground">View only</span>
        )}
      </td>
    </tr>
  );
}

/** Garments waiting to be checked or on hold, from the ledger, grouped by the receipt they came in on. */
export function InspectionQueue() {
  const m = useMasters();
  const { data: receipts, isPending } = receiptHooks.useList({ pageSize: 10_000 });
  const { data: movements, isPending: loadingMoves } = useMovements();
  const { data: styles } = stylesHooks.useList(ALL_STYLES);

  if (m.loading || isPending || loadingMoves) return <Skeleton className="h-64 w-full" aria-busy />;
  const groups = (receipts?.items ?? [])
    .filter((r) => r.status === "posted")
    .map((r) => ({ receipt: r, rows: receiptStock(movements ?? [], r.id).filter((x) => !isMaterialSku(x.skuId) && (x.state === "awaiting-inspection" || x.state === "held")) }))
    .filter((g) => g.rows.length > 0);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Stock" title="Inspection" subtitle="Garments waiting for a quality check, or on hold. Passing moves them to ready to sell." back={{ label: "Stock", href: "/stock" }} />
      {groups.length === 0 ? (
        <EmptyState title="Nothing is waiting for inspection." />
      ) : (
        groups.map(({ receipt, rows }) => (
          <Card key={receipt.id}>
            <CardHeader>
              <CardTitle>
                <h2>
                  <Link href={recordHref("receipts", receipt.id)} className="font-mono text-primary-text underline">
                    {receipt.number}
                  </Link>
                </h2>
              </CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-sm">
                <caption className="sr-only">Stock waiting on {receipt.number}</caption>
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
                      receiptId={receipt.id}
                      row={row}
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
