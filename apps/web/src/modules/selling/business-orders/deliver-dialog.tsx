"use client";

import { can } from "@enzi/domain/access";
import { fromMinor } from "@enzi/domain/finance/money";
import { overLimitMinor, type BusinessOrder } from "@enzi/domain/sales/business-order";
import type { Style } from "@enzi/domain/product/style";
import { TRANSFER_DOC_THRESHOLD } from "@enzi/domain/warehouse/transfer-doc";
import { Button, Dialog, DialogContent, DialogDescription, DialogTitle, Field, Input } from "@enzi/ui";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRef, useState } from "react";
import { useSession } from "@/src/data/session";
import { skuLabel } from "@/src/modules/stock/styles/data";
import { taxInvoicePrintHref } from "@/src/shell/links";
import { toastFailure } from "@/src/shell/toast-failure";
import { readDelivery, useDeliver } from "./data";
import { money2 } from "../tax-invoices/format";

/** Deliver all or part of what is set aside: the bins, the money against the limit and, above ₹50,000, the e-way bill. */
export function DeliverDialog({ order, styles, onClose }: { order: BusinessOrder; styles: Style[]; onClose: () => void }) {
  const { user } = useSession();
  const deliver = useDeliver();
  const [toDeliver] = useState(() => order.lines.filter((l) => l.reservedQty > 0));
  const [qty, setQty] = useState(() => Object.fromEntries(toDeliver.map((l) => [l.skuId, String(l.reservedQty)])));
  const [ewb, setEwb] = useState({ vehicleNo: "", distanceKm: "", ewbNo: "" });
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [invoiceId, setInvoiceId] = useState("");
  const [busy, setBusy] = useState(false);
  const working = useRef(false);

  const lines = toDeliver.map((l) => ({ skuId: l.skuId, qty: Number(qty[l.skuId]) })).filter((l) => l.qty !== 0);
  const { data, refetch } = useQuery({
    queryKey: ["delivery", order.id, lines],
    queryFn: () => readDelivery(order.id, lines, new Date().toISOString()),
    enabled: !invoiceId,
    gcTime: 0,
  });
  const now = typeof data === "string" ? undefined : data;
  const limit = now?.customer.creditLimit ?? 0;
  const owed = now ? fromMinor(now.owedMinor, "INR") : 0;
  const total = now ? fromMinor(now.totalMinor, "INR") : 0;
  const over = now ? overLimitMinor(limit, now.owedMinor, now.totalMinor) : undefined;

  const save = async () => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    try {
      // The e-way fields only show above the limit; what was typed before the total fell is not sent.
      const sent = total > TRANSFER_DOC_THRESHOLD ? ewb : { vehicleNo: "", distanceKm: "", ewbNo: "" };
      const res = await deliver(order.id, { lines, ewb: sent, overLimitReason: reason });
      if (!res.ok) {
        setError(res.error);
        await refetch(); // the figures may have changed since they were read
        return;
      }
      setInvoiceId(res.invoiceId);
    } catch (e) {
      toastFailure(e);
    } finally {
      working.current = false;
      setBusy(false);
    }
  };

  const ewbField = (key: keyof typeof ewb, label: string) => (
    <Field label={label} htmlFor={`deliver-${key}`}>
      <Input id={`deliver-${key}`} value={ewb[key]} onChange={(e) => (setEwb({ ...ewb, [key]: e.target.value }), setError(""))} />
    </Field>
  );
  const problem = error || (typeof data === "string" ? data : now?.error);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogTitle className="font-display text-base font-semibold">Deliver {order.number}</DialogTitle>
        {invoiceId ? (
          <>
            <DialogDescription className="text-sm text-muted-foreground">Delivered. The tax invoice is made.</DialogDescription>
            <div>
              <Button asChild>
                <Link href={taxInvoicePrintHref(invoiceId)}>Print tax invoice</Link>
              </Button>
            </div>
          </>
        ) : (
          <>
            <DialogDescription className="text-sm text-muted-foreground">The pieces leave stock and the tax invoice is made, dated today.</DialogDescription>
            {toDeliver.map((l) => (
              <Field key={l.skuId} label={`Pieces of ${skuLabel(l.skuId, styles)}`} htmlFor={`deliver-qty-${l.skuId}`} hint={`${l.reservedQty} set aside`}>
                <Input
                  id={`deliver-qty-${l.skuId}`}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={l.reservedQty}
                  value={qty[l.skuId] ?? ""}
                  onChange={(e) => (setQty({ ...qty, [l.skuId]: e.target.value }), setError(""))}
                />
              </Field>
            ))}
            {now?.picks && now.picks.length > 0 && (
              <ul aria-label="Bins to take from" className="text-sm">
                {now.picks.map((p, i) => (
                  <li key={i}>
                    Take {p.qty} × {skuLabel(p.skuId, styles)} from {p.binId ?? "no bin"}
                  </li>
                ))}
              </ul>
            )}
            {now && (
              <dl className="grid grid-cols-2 gap-1 text-sm">
                <dt>Total with GST</dt>
                <dd className="text-right">{money2(total)}</dd>
                <dt>Owed now</dt>
                <dd className="text-right">{money2(owed)}</dd>
                <dt>Credit limit</dt>
                <dd className="text-right">{money2(limit)}</dd>
                <dt>Left of the limit</dt>
                <dd className="text-right">{money2(limit - owed)}</dd>
              </dl>
            )}
            {total > TRANSFER_DOC_THRESHOLD && (
              <>
                {ewbField("vehicleNo", "Vehicle number")}
                {ewbField("distanceKm", "Distance (km)")}
                {ewbField("ewbNo", "E-way bill number")}
              </>
            )}
            {over !== undefined && can(user, "policy.manage") && (
              <Field label="Reason for going over the limit" htmlFor="deliver-reason">
                <Input id="deliver-reason" value={reason} onChange={(e) => (setReason(e.target.value), setError(""))} />
              </Field>
            )}
            {problem && (
              <p role="alert" className="text-sm text-destructive">
                {problem}
              </p>
            )}
            <div>
              <Button loading={busy} disabled={!now} onClick={() => void save()}>
                Deliver
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
