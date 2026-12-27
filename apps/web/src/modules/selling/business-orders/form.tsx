"use client";

import { localToday } from "@enzi/domain";
import { can } from "@enzi/domain/access";
import { rateForNet, ruleOn } from "@enzi/domain/product/hsn";
import { skusOf, STYLE_SIZES } from "@enzi/domain/product/style";
import { STATE_NAMES } from "@enzi/domain/sales/gst";
import { netLine } from "@enzi/domain/sales/invoice";
import { WEB_LOCATION_ID, WEB_OWNER_ID } from "@enzi/domain/sales/order";
import { sellable } from "@enzi/domain/stock/ledger";
import { Button, Field, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Skeleton, toast } from "@enzi/ui";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useSession } from "@/src/data/session";
import { useMovements } from "@/src/modules/stock/ledger/data";
import { ALL as ALL_STYLES, stylesHooks } from "@/src/modules/stock/styles/data";
import { useHsnCodes } from "@/src/modules/stock/tax/data";
import { FormScreen } from "@/src/shell/form-screen";
import { recordHref } from "@/src/shell/links";
import { gateFor } from "@/src/shell/record-gate";
import { toastFailure } from "@/src/shell/toast-failure";
import { businessHooks } from "../business-customers/data";
import { ALL, useCreateBusinessOrder } from "./data";
import { money2 } from "../tax-invoices/format";

const LIST = "/selling/business-orders";
/** Stock leaves Bhiwandi, so GST is split by comparing with its state (27). */
const HOME_STATE = "MH";
type Row = { styleId: string; colour: string; size: string; qty: string; price: string };
const blank: Row = { styleId: "", colour: "", size: "", qty: "1", price: "" };
const amount = (text: string) => Number(text.replaceAll(",", "").trim() || NaN);

function Pick({ id, label, value, onChange, options }: { id: string; label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) {
  return (
    <Field label={label} htmlFor={id} className="min-w-40 flex-1">
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id}>
          <SelectValue placeholder="Choose" />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

export function BusinessOrderForm() {
  const router = useRouter();
  const { user } = useSession();
  const create = useCreateBusinessOrder();
  const { data: customers } = businessHooks.useList(ALL);
  const { data: styles } = stylesHooks.useList(ALL_STYLES);
  const { data: movements } = useMovements();
  const { codes, isPending: codesPending } = useHsnCodes();
  const [customerId, setCustomerId] = useState("");
  const [poRef, setPoRef] = useState("");
  const [rows, setRows] = useState<Row[]>([blank]);
  const [error, setError] = useState("");

  const gate = gateFor({
    allowed: can(user, "order.create"),
    isPending: false,
    record: undefined,
    noun: "business order",
    back: { label: "Back to business orders", href: LIST },
    readOnlyText: "Only the founder and customer service take orders.",
  });
  if (gate) return gate;
  if (!customers || !styles || !movements || codesPending) return <Skeleton className="h-64 w-full" aria-busy />;

  const active = styles.items.filter((s) => s.status === "active");
  const customer = customers.items.find((c) => c.id === customerId);
  const inter = !!customer && customer.delivery.stateCode !== HOME_STATE;
  const today = localToday();
  const setRow = (i: number, patch: Partial<Row>) => setRows(rows.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const lines = rows.map((r) => {
    const style = active.find((s) => s.id === r.styleId);
    const sku = style && skusOf(style).find((k) => k.colour.code === r.colour && k.size === r.size);
    const qty = amount(r.qty);
    const price = amount(r.price);
    const code = codes.find((c) => c.code === style?.hsn.trim());
    const hit = code && ruleOn(code, today);
    const gst = hit && "rule" in hit && qty > 0 && price > 0 ? netLine(price, qty, rateForNet(hit.rule, price), inter) : undefined;
    return { style, sku, qty, price, gst, online: sku ? sellable(movements, sku.id, WEB_LOCATION_ID, { channel: "online", ownerId: WEB_OWNER_ID }) : 0 };
  });
  const sum = (k: "taxable" | "cgst" | "sgst" | "igst" | "total") => lines.reduce((s, l) => s + Math.round((l.gst?.[k] ?? 0) * 100), 0) / 100;

  const submit = async () => {
    setError("");
    try {
      const res = await create({ customerId, poRef, lines: lines.map((l) => ({ skuId: l.sku?.id ?? "", qty: l.qty, unitPrice: l.price })) });
      if (!res.ok) return setError(res.error);
      toast("The order is saved.");
      router.push(recordHref("business-orders", res.id));
    } catch (e) {
      toastFailure(e);
    }
  };

  return (
    <FormScreen
      eyebrow="Selling"
      title="New business order"
      subtitle="Prices are per piece without GST. Stock is set aside when you save."
      back={{ label: "Selling · Business orders", href: LIST }}
      onSubmit={submit}
      submitLabel="Save order"
      cancelHref={LIST}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Pick id="bo-customer" label="Business customer" value={customerId} onChange={setCustomerId} options={customers.items.filter((c) => c.active).map((c) => ({ value: c.id, label: c.name }))} />
        <Field label="Their order number (optional)" htmlFor="bo-po">
          <Input id="bo-po" value={poRef} onChange={(e) => setPoRef(e.target.value)} />
        </Field>
      </div>
      {customer && (
        <p role="status" className="text-sm text-muted-foreground">
          Credit limit {money2(customer.creditLimit)}, {customer.termsDays} days to pay. Delivery in {STATE_NAMES[customer.delivery.stateCode]}.
        </p>
      )}
      {rows.map((r, i) => {
        const l = lines[i]!;
        return (
          <div key={i} className="flex flex-wrap items-start gap-4">
            <Pick
              id={`bo-style-${i}`}
              label="Style"
              value={r.styleId}
              onChange={(v) => setRow(i, { styleId: v, colour: "", size: "", price: rows.find((x, j) => j !== i && x.styleId === v && x.price)?.price ?? r.price })}
              options={active.map((s) => ({ value: s.id, label: s.name }))}
            />
            <Pick id={`bo-colour-${i}`} label="Colour" value={r.colour} onChange={(v) => setRow(i, { colour: v })} options={(l.style?.colours ?? []).map((c) => ({ value: c.code, label: c.name }))} />
            <Pick id={`bo-size-${i}`} label="Size" value={r.size} onChange={(v) => setRow(i, { size: v })} options={STYLE_SIZES.filter((s) => l.style?.sizes.includes(s)).map((s) => ({ value: s, label: s }))} />
            <Field label="Quantity" htmlFor={`bo-qty-${i}`} className="w-32" hint={l.sku ? `${l.online} can be set aside now${l.qty > l.online ? " · the rest waits" : ""}` : undefined}>
              <Input id={`bo-qty-${i}`} type="number" inputMode="numeric" min={1} value={r.qty} onChange={(e) => setRow(i, { qty: e.target.value })} />
            </Field>
            <Field label="Price without GST (₹)" htmlFor={`bo-price-${i}`} className="w-40">
              <Input id={`bo-price-${i}`} inputMode="decimal" value={r.price} onChange={(e) => setRow(i, { price: e.target.value })} />
            </Field>
            {rows.length > 1 && (
              <Button type="button" variant="ghost" className="mt-6" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
                Remove
              </Button>
            )}
          </div>
        );
      })}
      <div>
        <Button type="button" variant="outline" onClick={() => setRows([...rows, blank])}>
          Add a line
        </Button>
      </div>
      <p className="text-sm" data-numeric>
        Taxable value {money2(sum("taxable"))} · {inter ? `IGST ${money2(sum("igst"))}` : `CGST ${money2(sum("cgst"))} · SGST ${money2(sum("sgst"))}`} · Total {money2(sum("total"))}
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </FormScreen>
  );
}
