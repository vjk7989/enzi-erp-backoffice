"use client";

import { STATE_LABEL } from "../overview/views";
import { canRelease, receiptStock, RELEASE_TARGETS, type DecisionReason, type ReleaseInput, type ReleaseTo } from "@enzi/domain/stock/receipt-stock";
import { receiptRolls } from "@enzi/domain/stock/roll";
import { stockUomOf } from "@enzi/domain/procurement/receipt";
import { balances, isMaterialSku, onHand, type BalanceRow, type Movement } from "@enzi/domain/stock/ledger";
import { Button, Card, CardContent, CardHeader, CardTitle, EmptyState, formatDate, formatQty, Input, Skeleton, toast } from "@enzi/ui";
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
import { canRaiseReturn, rejectedLines, rejectedStock } from "@enzi/domain/procurement/return-note";
import { returnHooks, ALL_ROWS as RETURN_ROWS } from "../../buying/returns/data";
import { ALL as ALL_TYPES, defectTypeHooks } from "../../making/defects/data";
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
  const { data: returns, isPending: loadingReturns } = returnHooks.useList(RETURN_ROWS);
  const { data: types } = defectTypeHooks.useList(ALL_TYPES);
  const { user } = useSession();

  if (m.loading || isPending || loadingMoves || loadingTransfers || loadingReturns) return <Skeleton className="h-64 w-full" aria-busy />;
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

  // One row per document; only goods that came from a supplier can be sent back to one.
  const rejected = [
    ...(receipts?.items ?? [])
      .filter((r) => r.status === "posted")
      .map((r) => ({
        number: r.number,
        href: recordHref("receipts", r.id),
        stock: rejectedStock({ type: "receipt", id: r.id }, movements ?? [], returns?.items ?? []).map((s) => {
          // as it went into stock: the roll's line, else the item's line
          const line = r.lines.find((l) => l.materialId === s.skuId);
          return { ...s, uom: receiptRolls(r).find((x) => x.code === s.lotId)?.stockUom ?? (line ? stockUomOf(line) : (m.material(s.skuId)?.uom ?? "pcs")) };
        }),
        send: canRaiseReturn(user) && rejectedLines(r, movements ?? [], m.materials, returns?.items ?? []).length > 0 ? `/buying/returns/new?receipt=${r.id}&kind=rejected` : undefined,
      })),
    ...(transfers?.items ?? []).map((t) => ({
      number: t.number,
      href: recordHref("transfers", t.id),
      stock: rejectedStock({ type: "transfer", id: t.id }, movements ?? []).map((s) => ({ ...s, uom: m.material(s.skuId)?.uom ?? "pcs" })),
      send: undefined,
    })),
  ].filter((g) => g.stock.length > 0);
  /** One total per unit; different units are never added together. */
  const amount = (stock: (typeof rejected)[number]["stock"]) =>
    [...new Set(stock.map((s) => s.uom))].map((uom) => formatQty(stock.filter((s) => s.uom === uom).reduce((n, s) => n + s.qty, 0), uom)).join(", ");
  const reason = (stock: (typeof rejected)[number]["stock"]) =>
    [...new Set(stock.flatMap((s) => s.defectTypeIds))].flatMap((id) => types?.items.find((t) => t.id === id)?.name ?? []).join(", ") || "No reason recorded";

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Stock" title="Inspection" subtitle="Garments waiting for a quality check or on hold, and rejected goods still here. Passing moves garments to ready to sell." back={{ label: "Stock", href: "/stock" }} />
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
      {rejected.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Rejected, still here</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full text-sm">
              <caption className="sr-only">Rejected, still here</caption>
              <thead>
                <tr className="text-left">
                  <th scope="col">From</th>
                  <th scope="col" className="text-right">Quantity</th>
                  <th scope="col">Reason</th>
                  <th scope="col">Next</th>
                </tr>
              </thead>
              <tbody>
                {rejected.map((g) => (
                  <tr key={g.href}>
                    <th scope="row" className="text-left">
                      <Link href={g.href} className="font-mono text-primary-text underline">
                        {g.number}
                      </Link>
                    </th>
                    <td className="text-right">{amount(g.stock)}</td>
                    <td>{reason(g.stock)}</td>
                    <td>
                      {g.send && (
                        <Button asChild size="sm" variant="outline">
                          <Link href={g.send} aria-label={`Send back ${g.number}`}>Send back</Link>
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
