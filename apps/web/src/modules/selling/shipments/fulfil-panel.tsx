"use client";

import { localToday } from "@enzi/domain";
import type { Order } from "@enzi/domain/sales/order";
import { pickList, type Shipment } from "@enzi/domain/sales/shipment";
import type { Movement } from "@enzi/domain/stock/ledger";
import { Button, Card, CardContent, CardHeader, CardTitle, Field, Input, StatusPill, statusTone, toast } from "@enzi/ui";
import Link from "next/link";
import { useRef, useState } from "react";
import { recordHref } from "@/src/shell/links";
import { useShipmentAction, type ShipmentOp } from "./data";
import { SHIPMENT_STATUS } from "./shipments-list";

const OPEN = ["pick", "picked", "packed"];
const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

/** Create, pick, pack and ship the order's parcels (`order.fulfil`). */
export function FulfilPanel({ order, shipments, movements, label }: { order: Order; shipments: readonly Shipment[]; movements: readonly Movement[]; label: (skuId: string) => string }) {
  const act = useShipmentAction();
  const working = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [qty, setQty] = useState<Record<string, string>>({});
  const [ship, setShip] = useState<Record<string, { carrier?: string; trackingNo?: string; shippedAt?: string }>>({});

  const run = async (op: ShipmentOp, done: string) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    try {
      const res = await act(op);
      if (!res.ok) {
        setError(res.error);
        toast(res.error);
        return;
      }
      setError("");
      if (op.kind === "create") setQty({});
      toast(done);
    } finally {
      working.current = false;
      setBusy(false);
    }
  };

  const skus = [...new Set(order.lines.map((l) => l.skuId))];
  const free = (skuId: string) =>
    sum(order.lines.filter((l) => l.skuId === skuId).map((l) => l.reservedQty)) -
    sum(shipments.filter((s) => OPEN.includes(s.status)).flatMap((s) => s.lines.filter((l) => l.skuId === skuId).map((l) => l.qty)));
  const lines = skus.flatMap((skuId) => (Number(qty[skuId]) > 0 ? [{ skuId, qty: Number(qty[skuId]) }] : []));
  const sorted = [...shipments].sort((a, b) => a.number.localeCompare(b.number));

  if (sorted.length === 0 && !skus.some((k) => free(k) > 0)) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Fulfilment</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {skus.some((k) => free(k) > 0) && (
          <div className="flex flex-col gap-3">
            {skus.filter((k) => free(k) > 0).map((k) => (
              <Field key={k} label={`Pieces of ${label(k)} to ship (${free(k)} free)`} htmlFor={`shp-qty-${k}`} className="w-72">
                <Input id={`shp-qty-${k}`} type="number" inputMode="numeric" min={0} max={free(k)} value={qty[k] ?? ""} onChange={(e) => setQty({ ...qty, [k]: e.target.value })} />
              </Field>
            ))}
            <div>
              <Button type="button" variant="outline" disabled={busy || lines.length === 0} onClick={() => run({ kind: "create", orderId: order.id, lines }, "The shipment is created.")}>
                Create shipment
              </Button>
            </div>
          </div>
        )}
        {sorted.map((s) => {
          const f = ship[s.id] ?? {};
          const rows = s.status === "pick" ? pickList(order, s.lines, movements) : null;
          return (
            <section key={s.id} aria-label={s.number} className="flex flex-col gap-3 border-t pt-4">
              <div className="flex flex-wrap items-center gap-3">
                <Link href={recordHref("shipments", s.id)} className="font-mono text-[13px] font-semibold text-primary-text underline">
                  {s.number}
                </Link>
                <StatusPill tone={statusTone(SHIPMENT_STATUS[s.status].state)}>{SHIPMENT_STATUS[s.status].label}</StatusPill>
                <span className="text-sm text-muted-foreground">{s.lines.map((l) => `${l.qty} × ${label(l.skuId)}`).join(", ")}</span>
                {s.invoiceId && (
                  <Link href={recordHref("tax-invoices", s.invoiceId)} className="text-sm text-primary-text underline">
                    Open invoice
                  </Link>
                )}
              </div>
              {s.status === "pick" && (
                <>
                  <table className="text-sm" aria-label={`Pick list for ${s.number}`}>
                    <thead>
                      <tr className="text-left">
                        <th className="pr-6">Item</th>
                        <th className="pr-6">Bin</th>
                        <th>Pieces</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(rows ?? []).map((r, i) => (
                        <tr key={i}>
                          <td className="pr-6">{label(r.skuId)}</td>
                          <td className="pr-6">{r.binId ?? "No bin"}</td>
                          <td>{r.qty}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div className="flex gap-3">
                    <Button type="button" variant="outline" onClick={() => window.print()}>
                      Print pick list
                    </Button>
                    <Button type="button" loading={busy} onClick={() => run({ kind: "pick", id: s.id }, "Marked picked.")}>
                      Mark picked
                    </Button>
                  </div>
                </>
              )}
              {s.status === "picked" && (
                <div>
                  <Button type="button" loading={busy} onClick={() => run({ kind: "pack", id: s.id }, "Packed and invoiced.")}>
                    Pack and invoice
                  </Button>
                </div>
              )}
              {s.status === "packed" && (
                <div className="flex flex-wrap items-end gap-4">
                  <Field label={`Carrier for ${s.number}`} htmlFor={`shp-carrier-${s.id}`} className="w-48">
                    <Input id={`shp-carrier-${s.id}`} value={f.carrier ?? ""} onChange={(e) => setShip({ ...ship, [s.id]: { ...f, carrier: e.target.value } })} />
                  </Field>
                  <Field label={`Tracking no. for ${s.number}`} htmlFor={`shp-track-${s.id}`} className="w-48">
                    <Input id={`shp-track-${s.id}`} value={f.trackingNo ?? ""} onChange={(e) => setShip({ ...ship, [s.id]: { ...f, trackingNo: e.target.value } })} />
                  </Field>
                  <Field label={`Shipping date for ${s.number}`} htmlFor={`shp-date-${s.id}`} className="w-44">
                    <Input id={`shp-date-${s.id}`} type="date" value={f.shippedAt ?? localToday()} onChange={(e) => setShip({ ...ship, [s.id]: { ...f, shippedAt: e.target.value } })} />
                  </Field>
                  <Button
                    type="button"
                    loading={busy}
                    onClick={() => run({ kind: "ship", id: s.id, carrier: f.carrier ?? "", trackingNo: f.trackingNo ?? "", shippedAt: f.shippedAt ?? localToday() }, "Shipped.")}
                  >
                    Ship
                  </Button>
                </div>
              )}
            </section>
          );
        })}
      </CardContent>
    </Card>
  );
}
