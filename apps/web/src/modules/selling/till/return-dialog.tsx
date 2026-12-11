"use client";

import { skusOf } from "@enzi/domain/product/style";
import { normalisePhone, type Customer } from "@enzi/domain/sales/customer";
import { RETURN_REASONS, RETURN_REASON_LABELS, returnableQty, type ReturnReason } from "@enzi/domain/sales/customer-return";
import { Button, Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, Field, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@enzi/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { recordHref } from "@/src/shell/links";
import { skuLabel, stylesHooks, ALL as STYLES } from "@/src/modules/stock/styles/data";
import { customerHooks, ALL as PEOPLE } from "../customers/data";
import { EnrolDialog } from "../customers/enrol-dialog";
import { customerReturnHooks } from "../customer-returns/data";
import type { SaleRow } from "./data";
import { returnedQtyOf, useCounterReturn, useExchange, type CounterReturnOutcome } from "./returns";

const money = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
type Draft = { reason?: ReturnReason; ready: string; rework: string; rejected: string };
const blank: Draft = { ready: "", rework: "", rejected: "" };
const n = (s: string) => (s.trim() === "" ? 0 : Number(s));

/** Return items at the counter: reasons, a result per piece, the customer, then the refund as store credit and an optional exchange. */
export function ReturnDialog({ sale, open, onOpenChange }: { sale: SaleRow; open: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter();
  const run = useCounterReturn();
  const exchange = useExchange();
  const { data: styles } = stylesHooks.useList(STYLES);
  const { data: people } = customerHooks.useList(PEOPLE);
  const { data: returns } = customerReturnHooks.useList(PEOPLE);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [phone, setPhone] = useState("");
  const [picked, setPicked] = useState<Customer>();
  const [enrolOpen, setEnrolOpen] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Extract<CounterReturnOutcome, { ok: true }>>();
  const [swapping, setSwapping] = useState(false);
  const [code, setCode] = useState("");
  const [qty, setQty] = useState("1");
  const [method, setMethod] = useState<"cash" | "card">("cash");

  const returned = returnedQtyOf(sale.id, returns?.items ?? []);
  const rows = sale.lines.map((l) => ({ ...l, left: returnableQty({ shippedQty: l.qty, returnedQty: returned.get(l.skuId) ?? 0 }) }));
  const draft = (skuId: string) => drafts[skuId] ?? blank;
  const set = (skuId: string, patch: Partial<Draft>) => setDrafts({ ...drafts, [skuId]: { ...draft(skuId), ...patch } });
  const customer = sale.customerId ? (people?.items ?? []).find((c) => c.id === sale.customerId) : picked;
  const skus = (styles?.items ?? []).flatMap(skusOf);

  const find = () => {
    const p = normalisePhone(phone);
    if (!p) return setError("Enter a 10-digit Indian mobile number");
    const hit = (people?.items ?? []).find((c) => c.phone === p);
    setError(hit ? "" : "No customer with that number. Enrol them.");
    setPicked(hit);
  };

  const submit = async () => {
    setBusy(true);
    try {
      const res = await run({
        saleId: sale.id,
        ...(customer ? { customer } : {}),
        lines: rows.map((r) => ({ skuId: r.skuId, reason: draft(r.skuId).reason, ready: n(draft(r.skuId).ready), rework: n(draft(r.skuId).rework), rejected: n(draft(r.skuId).rejected) })),
      });
      if (!res.ok) return setError(res.error);
      setError("");
      setDone(res);
    } finally {
      setBusy(false);
    }
  };

  const swap = async () => {
    if (!done) return;
    const c = code.trim().toUpperCase();
    const hit = skus.find((k) => k.code === c || k.id.toUpperCase() === c);
    if (!hit) return setError(`No item with the code ${code.trim() || "(empty)"}`);
    setBusy(true);
    try {
      const res = await exchange(done.ret, { skuId: hit.id, qty: n(qty), method });
      if (!res.ok) return setError(res.error);
      onOpenChange(false);
      router.push(recordHref("sales", res.sale.id));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle className="font-display text-base font-semibold">Return items</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">Receipt {sale.number}. The refund is store credit, with a credit note.</DialogDescription>
        {done ? (
          <div className="flex flex-col gap-3 text-sm">
            <p role="status">
              Refunded {money(done.amount)} as store credit. Credit note{" "}
              <Link href={recordHref("credit-notes", done.creditNote.id)} className="font-mono text-primary-text underline">
                {done.creditNote.number}
              </Link>
              .
            </p>
            {swapping ? (
              <>
                <Field label="Exchange for SKU code" htmlFor="swap-code" hint="Paid from the store credit first, then the other payment.">
                  <Input id="swap-code" value={code} onChange={(e) => setCode(e.target.value)} />
                </Field>
                <Field label="Pieces" htmlFor="swap-qty">
                  <Input id="swap-qty" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} />
                </Field>
                <div className="flex gap-2">
                  <Button variant={method === "cash" ? "primary" : "outline"} onClick={() => setMethod("cash")}>Rest in cash</Button>
                  <Button variant={method === "card" ? "primary" : "outline"} onClick={() => setMethod("card")}>Rest by card</Button>
                </div>
              </>
            ) : null}
            {error && <p role="alert" className="text-destructive">{error}</p>}
            <div className="flex justify-end gap-2">
              <DialogClose asChild>
                <Button variant="outline">Done</Button>
              </DialogClose>
              {swapping ? (
                <Button loading={busy} onClick={swap}>Complete exchange</Button>
              ) : (
                <Button onClick={() => { setError(""); setSwapping(true); }}>Exchange</Button>
              )}
            </div>
          </div>
        ) : (
          <>
            {rows.map((r) => (
              <fieldset key={r.skuId} className="flex flex-col gap-2 border-b border-border pb-2" aria-label={skuLabel(r.skuId, styles?.items ?? [])}>
                <p className="text-sm font-medium">
                  {skuLabel(r.skuId, styles?.items ?? [])} · {r.left} can be returned
                </p>
                {r.left > 0 && (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <Field label="Reason" htmlFor={`reason-${r.skuId}`}>
                      <Select value={draft(r.skuId).reason ?? ""} onValueChange={(v) => set(r.skuId, { reason: v as ReturnReason })}>
                        <SelectTrigger id={`reason-${r.skuId}`}>
                          <SelectValue placeholder="Choose a reason" />
                        </SelectTrigger>
                        <SelectContent>
                          {RETURN_REASONS.map((x) => (
                            <SelectItem key={x} value={x}>{RETURN_REASON_LABELS[x]}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Field>
                    {(["ready", "rework", "rejected"] as const).map((k) => (
                      <Field key={k} label={`${k[0].toUpperCase()}${k.slice(1)} (${r.skuId})`} htmlFor={`${k}-${r.skuId}`}>
                        <Input id={`${k}-${r.skuId}`} inputMode="numeric" value={draft(r.skuId)[k]} onChange={(e) => set(r.skuId, { [k]: e.target.value })} />
                      </Field>
                    ))}
                  </div>
                )}
              </fieldset>
            ))}
            {sale.customerId ? (
              <p className="text-sm">Customer: {customer?.name ?? customer?.phone ?? sale.customerId}</p>
            ) : (
              <div className="flex flex-col gap-2">
                <Field label="Customer phone" htmlFor="return-phone" hint="The refund is store credit, so the customer is needed.">
                  <Input id="return-phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
                </Field>
                <div className="flex gap-2">
                  <Button variant="outline" onClick={find}>Find customer</Button>
                  <Button variant="outline" onClick={() => setEnrolOpen(true)}>Enrol by phone</Button>
                </div>
                {picked && <p className="text-sm">Customer: {picked.name ?? picked.phone}</p>}
                <EnrolDialog open={enrolOpen} onOpenChange={setEnrolOpen} via="store" onEnrolled={(c) => { setPicked(c); setPhone(c.phone); setError(""); }} />
              </div>
            )}
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <div className="flex justify-end gap-2">
              <DialogClose asChild>
                <Button variant="outline">Cancel</Button>
              </DialogClose>
              <Button loading={busy} onClick={submit}>Refund as store credit</Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
