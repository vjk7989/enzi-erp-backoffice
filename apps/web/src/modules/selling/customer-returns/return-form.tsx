"use client";

import { can } from "@enzi/domain/access";
import { RETURN_REASONS, RETURN_REASON_LABELS, type ReturnLine, type ReturnReason } from "@enzi/domain/sales/customer-return";
import { Button, Card, CardContent, EmptyState, Field, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Skeleton, toast } from "@enzi/ui";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useRef, useState } from "react";
import { useSession } from "@/src/data/session";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { ALL as ALL_STYLES, skuLabel, stylesHooks } from "@/src/modules/stock/styles/data";
import { orderHooks } from "../orders/data";
import { useReturnAction } from "./actions";
import { policy } from "@enzi/domain/policy";
import { dayCount } from "@enzi/domain/procurement/contract";

const back = { label: "Selling · Customer returns", href: "/selling/customer-returns" };
type Draft = { qty: string; reason?: ReturnReason };

function Form({ orderId }: { orderId: string }) {
  const { user } = useSession();
  const router = useRouter();
  const act = useReturnAction();
  const working = useRef(false);
  const { data: order, isLoading } = orderHooks.useOne(orderId);
  const { data: styles } = stylesHooks.useList(ALL_STYLES);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (isLoading || !styles) return <Skeleton className="h-64 w-full" aria-busy />;
  if (!order) return <EmptyState title="We could not find this order." action={<Button asChild variant="outline"><Link href={back.href}>Back to returns</Link></Button>} />;
  if (!can(user, "salesReturn.manage")) return <EmptyState title="You cannot start a return." description="Customer service handles returns." />;

  const draft = (skuId: string): Draft => drafts[skuId] ?? { qty: "" };
  const set = (skuId: string, patch: Partial<Draft>) => setDrafts({ ...drafts, [skuId]: { ...draft(skuId), ...patch } });

  const submit = async () => {
    if (working.current) return;
    const lines = order.lines
      .map((l) => ({ skuId: l.skuId, qty: Number(draft(l.skuId).qty || 0), reason: draft(l.skuId).reason }))
      .filter((l) => l.qty !== 0);
    if (lines.length === 0) return setError("Choose what to return.");
    if (lines.some((l) => !l.reason)) return setError("Choose a reason for each item.");
    working.current = true;
    setBusy(true);
    try {
      const res = await act({ kind: "request", orderId: order.id, lines: lines as ReturnLine[] });
      if (!res.ok) return setError(res.error);
      toast("Return requested. Nothing has been sent to the customer yet.");
      router.push(recordHref("customer-returns", res.id));
    } finally {
      working.current = false;
      setBusy(false);
    }
  };

  return (
    <form
      noValidate
      className="flex max-w-4xl flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <PageHeader eyebrow="Selling" title={`Return from order ${order.number}`} subtitle={`${order.shipTo.name}. Returns are accepted for ${dayCount(policy("selling.returnWindowDays"))} after delivery.`} back={back} />
      <Card>
        <CardContent className="flex flex-col gap-4 pt-4">
          {order.lines.map((l) => (
            <div key={l.skuId} className="flex flex-wrap items-end gap-4">
              <div className="min-w-48 flex-1 text-sm">
                <p className="font-medium">{skuLabel(l.skuId, styles.items)}</p>
                <p className="text-muted-foreground">
                  Shipped {l.shippedQty} · Already returned {l.returnedQty}
                </p>
              </div>
              <Field label="Returning now" htmlFor={`ret-qty-${l.skuId}`} className="w-32">
                <Input id={`ret-qty-${l.skuId}`} inputMode="numeric" value={draft(l.skuId).qty} onChange={(e) => set(l.skuId, { qty: e.target.value })} />
              </Field>
              <Field label="Reason" htmlFor={`ret-reason-${l.skuId}`} className="w-56">
                <Select value={draft(l.skuId).reason ?? ""} onValueChange={(v) => set(l.skuId, { reason: v as ReturnReason })}>
                  <SelectTrigger id={`ret-reason-${l.skuId}`}>
                    <SelectValue placeholder="Choose a reason" />
                  </SelectTrigger>
                  <SelectContent>
                    {RETURN_REASONS.map((r) => (
                      <SelectItem key={r} value={r}>
                        {RETURN_REASON_LABELS[r]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>
          ))}
        </CardContent>
      </Card>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div>
        <Button type="submit" loading={busy}>
          Request return
        </Button>
      </div>
    </form>
  );
}

export function ReturnForm() {
  return (
    <Suspense fallback={<Skeleton className="h-64 w-full" />}>
      <Chosen />
    </Suspense>
  );
}

function Chosen() {
  const order = useSearchParams().get("order")?.trim();
  if (!order) return <EmptyState title="No order was chosen." description="Start a return from a delivered shipment." action={<Button asChild variant="outline"><Link href="/selling/shipments">Back to shipments</Link></Button>} />;
  return <Form orderId={order} />;
}
