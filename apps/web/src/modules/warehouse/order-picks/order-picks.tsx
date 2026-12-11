"use client";

import { can } from "@enzi/domain/access";
import { WEB_LOCATION_ID } from "@enzi/domain/sales/order";
import { Button, Card, CardContent, CardHeader, CardTitle, EmptyState, Input, toast } from "@enzi/ui";
import Link from "next/link";
import { useRef, useState } from "react";
import { useSession } from "@/src/data/session";
import { locationHooks } from "@/src/modules/buying/masters";
import { ALL as ALL_ORDERS, orderHooks } from "@/src/modules/selling/orders/data";
import { shipmentHooks, useShipmentAction } from "@/src/modules/selling/shipments/data";
import { useMovements } from "@/src/modules/stock/ledger/data";
import { ALL as ALL_STYLES, skuLabel, stylesHooks } from "@/src/modules/stock/styles/data";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { combinedPickList, ordersToPick, useConfirmPicked, useStartPicking, type ShortInput } from "./data";

type Mark = "picked" | "short";

export function OrderPicks() {
  const { user } = useSession();
  const { data: orders } = orderHooks.useList(ALL_ORDERS);
  const { data: shipments } = shipmentHooks.useList(ALL_ORDERS);
  const { data: movements } = useMovements();
  const { data: styles } = stylesHooks.useList(ALL_STYLES);
  const { data: web } = locationHooks.useOne(WEB_LOCATION_ID);
  const start = useStartPicking();
  const confirm = useConfirmPicked();
  const act = useShipmentAction();
  const working = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [chosen, setChosen] = useState<string[]>([]);
  const [marks, setMarks] = useState<Record<string, Mark>>({});
  const [reasons, setReasons] = useState<Record<string, string>>({});

  if (!can(user, "order.fulfil")) {
    return <EmptyState title="You can view this but not change it." description="Only the warehouse or the founder can pick and pack online orders." />;
  }

  const orderList = orders?.items ?? [];
  const shipList = shipments?.items ?? [];
  const label = (skuId: string) => skuLabel(skuId, styles?.items ?? []);
  const zoneOf = (binId: string) => web?.bins?.find((b) => b.code === binId)?.zone;
  const toPick = ordersToPick(orderList, shipList);
  const rows = combinedPickList(shipList, orderList, movements ?? [], zoneOf);
  const toPack = shipList.filter((s) => s.status === "picked").sort((a, b) => a.number.localeCompare(b.number));

  const run = async (go: () => Promise<{ ok: boolean; error?: string }>, done: string, after?: () => void) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    try {
      const res = await go();
      if (!res.ok) {
        setError(res.error ?? "");
        toast(res.error ?? "");
        return;
      }
      setError("");
      after?.();
      toast(done);
    } finally {
      working.current = false;
      setBusy(false);
    }
  };

  const confirmPicked = () => {
    const byShipment = new Map<string, typeof rows>();
    for (const r of rows) byShipment.set(r.shipmentId, [...(byShipment.get(r.shipmentId) ?? []), r]);
    const ready: string[] = [];
    const shorts: ShortInput[] = [];
    for (const [id, rs] of byShipment) {
      if (rs.every((r) => marks[r.key] === "picked")) ready.push(id);
      for (const r of rs.filter((x) => marks[x.key] === "short")) shorts.push({ shipmentId: id, skuId: r.skuId, ...(r.binId ? { binId: r.binId } : {}), qty: r.qty, reason: reasons[r.key] ?? "" });
    }
    return run(() => confirm({ confirm: ready, shorts }), "Pick list confirmed.", () => setMarks({}));
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Warehouse" title="Online order picks" subtitle="Pick web orders in one walk, then pack them." />
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Orders to pick</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {toPick.length === 0 ? (
            <p className="text-sm text-muted-foreground">No paid orders are waiting to be picked.</p>
          ) : (
            <>
              <ul className="flex flex-col gap-2">
                {toPick.map(({ order, lines }) => (
                  <li key={order.id} className="flex items-center gap-3 text-sm">
                    <input
                      type="checkbox"
                      aria-label={`Pick ${order.number}`}
                      checked={chosen.includes(order.id)}
                      onChange={(e) => setChosen(e.target.checked ? [...chosen, order.id] : chosen.filter((x) => x !== order.id))}
                    />
                    <Link href={recordHref("orders", order.id)} className="font-mono font-semibold text-primary-text underline">
                      {order.number}
                    </Link>
                    <span className="text-muted-foreground">{lines.map((l) => `${l.qty} × ${label(l.skuId)}`).join(", ")}</span>
                  </li>
                ))}
              </ul>
              <div>
                <Button type="button" loading={busy} disabled={chosen.length === 0} onClick={() => run(() => start(chosen), "Picking started.", () => setChosen([]))}>
                  Start picking
                </Button>
              </div>
            </>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Pick list</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing to pick right now.</p>
          ) : (
            <>
              <table className="text-sm" aria-label="Combined pick list">
                <thead>
                  <tr className="text-left">
                    <th className="pr-6">Bin</th>
                    <th className="pr-6">Item</th>
                    <th className="pr-6">Pieces</th>
                    <th className="pr-6">Shipment</th>
                    <th className="pr-6">Order</th>
                    <th>Picked</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.key}>
                      <td className="pr-6">{r.binId ?? "No bin"}</td>
                      <td className="pr-6">{label(r.skuId)}</td>
                      <td className="pr-6">{r.qty}</td>
                      <td className="pr-6 font-mono">{r.shipmentNumber}</td>
                      <td className="pr-6 font-mono">{r.orderNumber}</td>
                      <td>
                        <div className="flex items-center gap-2">
                          <Button type="button" size="sm" variant={marks[r.key] === "picked" ? "primary" : "outline"} aria-pressed={marks[r.key] === "picked"} onClick={() => setMarks({ ...marks, [r.key]: "picked" })}>
                            Picked {r.shipmentNumber} {r.binId ?? "no bin"} {r.skuId}
                          </Button>
                          <Button type="button" size="sm" variant={marks[r.key] === "short" ? "destructive" : "outline"} aria-pressed={marks[r.key] === "short"} onClick={() => setMarks({ ...marks, [r.key]: "short" })}>
                            Short {r.shipmentNumber} {r.binId ?? "no bin"} {r.skuId}
                          </Button>
                          {marks[r.key] === "short" && (
                            <Input aria-label={`Reason, ${r.shipmentNumber} ${r.skuId}`} className="w-48" placeholder="Reason" value={reasons[r.key] ?? ""} onChange={(e) => setReasons({ ...reasons, [r.key]: e.target.value })} />
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div>
                <Button type="button" loading={busy} disabled={Object.keys(marks).length === 0} onClick={confirmPicked}>
                  Confirm picked
                </Button>
              </div>
            </>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>To pack</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {toPack.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing is waiting to be packed.</p>
          ) : (
            toPack.map((s) => (
              <div key={s.id} className="flex items-center gap-3 text-sm">
                <Link href={recordHref("shipments", s.id)} className="font-mono font-semibold text-primary-text underline">
                  {s.number}
                </Link>
                <span className="text-muted-foreground">{s.lines.map((l) => `${l.qty} × ${label(l.skuId)}`).join(", ")}</span>
                <Button type="button" size="sm" loading={busy} aria-label={`Pack ${s.number}`} onClick={() => run(() => act({ kind: "pack", id: s.id }), "Packed and invoiced.")}>
                  Pack
                </Button>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
