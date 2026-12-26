"use client";

import { can } from "@enzi/domain/access";
import { localToday } from "@enzi/domain";
import { skusOf, STYLE_SIZES } from "@enzi/domain/product/style";
import { LOYALTY_RULES, normalisePhone } from "@enzi/domain/sales/customer";
import { STATE_ABBRS } from "@enzi/domain/sales/gst";
import { balance, usablePoints } from "@enzi/domain/sales/loyalty";
import { PAYMENT_METHODS, WEB_LOCATION_ID, WEB_OWNER_ID } from "@enzi/domain/sales/order";
import { priceFor } from "@enzi/domain/sales/pricing";
import { similarInStock } from "@enzi/domain/sales/similar";
import { creditBalance } from "@enzi/domain/sales/store-credit";
import { sellable } from "@enzi/domain/stock/ledger";
import {
  Button,
  Card,
  CardContent,
  EmptyState,
  Field,
  FieldError,
  formatINR,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  toast,
} from "@enzi/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { useSession } from "@/src/data/session";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { useMovements } from "@/src/modules/stock/ledger/data";
import { ALL as ALL_STYLES, stylesHooks } from "@/src/modules/stock/styles/data";
import { ALL, creditHooks, customerHooks, pointsHooks } from "../customers/data";
import { pointStartFrom, waitingText } from "../customers/points";
import { shipmentHooks } from "../shipments/data";
import { ALL as ALL_PROMOS, describePromotion, promotionHooks } from "../promotions/data";
import { codeProblem, launchProblem, orderHooks, priceWebLines, useCreateOrder } from "./data";

const back = { label: "Selling · Orders", href: "/selling/orders" };
const METHOD: Record<(typeof PAYMENT_METHODS)[number], string> = { upi: "UPI", card: "Card", netbanking: "Net banking", wallet: "Wallet" };
type Row = { styleId: string; colour: string; size: string; qty: string };
const blank: Row = { styleId: "", colour: "", size: "", qty: "1" };

function Pick({ id, label, value, onChange, options, placeholder }: { id: string; label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; placeholder: string }) {
  return (
    <Field label={label} htmlFor={id} className="min-w-40 flex-1">
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id}>
          <SelectValue placeholder={placeholder} />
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

/** What a copied order starts the form with; `note` says what could not be copied. */
type Start = { phone?: string; ship?: { name: string; line: string; city: string; stateCode: string; pin: string }; rows?: Row[]; note?: string };

/** A demo stand-in for the website and the payment gateway: records a paid web order on a customer's behalf. */
export function OrderForm({ copyId }: { copyId?: string }) {
  return copyId ? <CopiedOrderForm id={copyId} /> : <Form />;
}

/** Waits for the order being copied, then fills the form from it. Offer code, points, credit and payment stay blank; prices are today's. */
function CopiedOrderForm({ id }: { id: string }) {
  const { data: order, isPending } = orderHooks.useOne(id);
  const { data: customers } = customerHooks.useList(ALL);
  const { data: styles } = stylesHooks.useList(ALL_STYLES);
  if (isPending || !customers || !styles) return <Skeleton className="h-64 w-full" aria-busy />;
  if (!order) return <Form start={{ note: "We could not find this order." }} />;

  const skus = styles.items.filter((s) => s.status === "active").flatMap(skusOf);
  const rows = order.lines.flatMap((l) => {
    const sku = skus.find((k) => k.id === l.skuId);
    return sku ? [{ styleId: sku.styleId, colour: sku.colour.code, size: sku.size, qty: String(l.qty) }] : [];
  });
  const leftOut = order.lines.length - rows.length;
  const { name, line, city, stateCode, pin } = order.shipTo;
  return (
    <Form
      start={{
        phone: customers.items.find((c) => c.id === order.customerId)?.phone,
        ship: { name, line, city, stateCode, pin },
        rows: rows.length > 0 ? rows : [blank],
        note: leftOut === 0 ? undefined : leftOut === 1 ? "1 item is no longer sold and was left out." : `${leftOut} items are no longer sold and were left out.`,
      }}
    />
  );
}

function Form({ start }: { start?: Start }) {
  const router = useRouter();
  const { user } = useSession();
  const create = useCreateOrder();
  const { data: styles } = stylesHooks.useList(ALL_STYLES);
  const { data: customers } = customerHooks.useList(ALL);
  const { data: pts } = pointsHooks.useList(ALL);
  const { data: cr } = creditHooks.useList(ALL);
  const { data: orders } = orderHooks.useList(ALL);
  const { data: shipments } = shipmentHooks.useList(ALL);
  const { data: movements } = useMovements();
  const { data: promos } = promotionHooks.useList(ALL_PROMOS);
  const working = useRef(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [phone, setPhone] = useState(start?.phone ?? "");
  const [ship, setShip] = useState(start?.ship ?? { name: "", line: "", city: "", stateCode: "", pin: "" });
  const [rows, setRows] = useState<Row[]>(start?.rows ?? [blank]);
  const [method, setMethod] = useState<(typeof PAYMENT_METHODS)[number]>("upi");
  const [points, setPoints] = useState("");
  const [credit, setCredit] = useState("");
  const [code, setCode] = useState("");

  if (!can(user, "order.create")) {
    return (
      <EmptyState
        title="You can view this but not change it."
        description="Only the founder and customer service can record an order."
        action={
          <Button asChild variant="outline">
            <Link href={back.href}>Back to orders</Link>
          </Button>
        }
      />
    );
  }
  if (!styles || !customers || !pts || !cr || !movements || !promos || !orders || !shipments) return <Skeleton className="h-64 w-full" aria-busy />;

  const active = styles.items.filter((s) => s.status === "active");
  const normal = normalisePhone(phone);
  const customer = normal ? customers.items.find((c) => c.phone === normal) : undefined;
  const member = customer?.member !== undefined;
  const today = localToday();
  const havePoints = customer ? balance(pts.items, customer.id, today) : 0;
  const haveCredit = customer ? creditBalance(cr.items, customer.id) : 0;
  const startOf = pointStartFrom(orders.items, shipments.items);
  const usable = customer ? usablePoints(pts.items, customer.id, today, startOf) : 0;
  const waiting = customer ? waitingText(pts.items, customer.id, today, startOf) : "";

  const setRow = (i: number, patch: Partial<Row>) => setRows(rows.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const skuOf = (r: Row) => {
    const style = active.find((s) => s.id === r.styleId);
    return style && skusOf(style).find((k) => k.colour.code === r.colour && k.size === r.size);
  };
  const base = rows.map((r) => ({ sku: skuOf(r), qty: Number(r.qty), online: skuOf(r) ? sellable(movements, skuOf(r)!.id, WEB_LOCATION_ID, { channel: "online", ownerId: WEB_OWNER_ID }) : undefined }));
  const offerProblem = codeProblem(promos.items, code, today);
  const net = priceWebLines(
    base.flatMap((l) => (l.sku && Number.isFinite(l.qty) ? [{ skuId: l.sku.id, qty: l.qty }] : [])),
    active,
    promos.items,
    { today, member, ...(customer?.member?.birthday ? { birthday: customer.member.birthday } : {}), ...(code.trim() && !offerProblem ? { code: code.trim() } : {}) },
  );
  let at = 0;
  const priced = base.map((l) => {
    const n = l.sku && Number.isFinite(l.qty) ? net.lines[at++] : undefined;
    return { ...l, price: n?.unitPrice ?? 0, list: n?.listPrice ?? 0, offer: n?.promotionId ? promos.items.find((p) => p.id === n.promotionId) : undefined };
  });
  const total = priced.reduce((s, l) => s + (Number.isFinite(l.qty) ? l.qty : 0) * l.price, 0);
  const usePoints = Number(points) || 0;
  const useCredit = Number(credit) || 0;
  const toPay = Math.max(0, Math.round((total - usePoints - useCredit) * 100) / 100);

  const submit = async () => {
    if (working.current) return;
    working.current = true;
    setSaving(true);
    try {
      const res = await create({
        phone,
        shipTo: ship,
        lines: priced.flatMap((l) => (l.sku ? [{ skuId: l.sku.id, qty: l.qty }] : [])),
        method,
        points: usePoints,
        credit: useCredit,
        code,
      });
      if (!res.ok) return setError(res.error);
      setError("");
      toast("Payment succeeded (demo). The order is recorded.");
      router.push(recordHref("orders", res.id));
    } finally {
      working.current = false;
      setSaving(false);
    }
  };

  return (
    <form
      noValidate
      className="flex max-w-3xl flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <PageHeader eyebrow="Selling" title="Record a paid web order (demo)" subtitle="Stands in for the website and the payment gateway; nothing is really charged." back={back} />
      {start?.note && <p role="status" className="text-sm text-muted-foreground">{start.note}</p>}
      <Card>
        <CardContent className="flex flex-col gap-4 pt-4">
          <Field label="Customer mobile number" htmlFor="ord-phone" className="max-w-xs">
            <Input id="ord-phone" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </Field>
          {normal && (
            <p role="status" className="text-sm text-muted-foreground">
              {customer
                ? member
                  ? `${customer.name ?? customer.phone}, member: member prices apply. ${havePoints} points and ${formatINR(haveCredit)} store credit.`
                  : `${customer.name ?? customer.phone}, guest: MRP applies. ${formatINR(haveCredit)} store credit.`
                : "New customer: saved as a guest, MRP applies."}
            </p>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardContent className="grid gap-4 pt-4 sm:grid-cols-2">
          <Field label="Ship to: name" htmlFor="ord-name">
            <Input id="ord-name" value={ship.name} onChange={(e) => setShip({ ...ship, name: e.target.value })} />
          </Field>
          <Field label="Address line" htmlFor="ord-line">
            <Input id="ord-line" value={ship.line} onChange={(e) => setShip({ ...ship, line: e.target.value })} />
          </Field>
          <Field label="City" htmlFor="ord-city">
            <Input id="ord-city" value={ship.city} onChange={(e) => setShip({ ...ship, city: e.target.value })} />
          </Field>
          <Pick id="ord-state" label="State" value={ship.stateCode} onChange={(v) => setShip({ ...ship, stateCode: v })} options={STATE_ABBRS.map((s) => ({ value: s, label: s }))} placeholder="Choose a state" />
          <Field label="PIN code" htmlFor="ord-pin">
            <Input id="ord-pin" inputMode="numeric" maxLength={6} value={ship.pin} onChange={(e) => setShip({ ...ship, pin: e.target.value })} />
          </Field>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="flex flex-col gap-4 pt-4">
          {rows.map((r, i) => {
            const style = active.find((s) => s.id === r.styleId);
            const l = priced[i];
            const similar = l.sku && l.online === 0 ? similarInStock(l.sku.id, active, movements, WEB_LOCATION_ID, { channel: "online", ownerId: WEB_OWNER_ID, member, today }) : [];
            return (
              <div key={i} className="flex flex-wrap items-start gap-4">
                <Pick id={`ord-style-${i}`} label="Style" value={r.styleId} onChange={(v) => setRow(i, { styleId: v, colour: "", size: "" })} options={active.map((s) => ({ value: s.id, label: s.name }))} placeholder="Choose a style" />
                <Pick id={`ord-colour-${i}`} label="Colour" value={r.colour} onChange={(v) => setRow(i, { colour: v })} options={(style?.colours ?? []).map((c) => ({ value: c.code, label: c.name }))} placeholder="Choose a colour" />
                <Pick id={`ord-size-${i}`} label="Size" value={r.size} onChange={(v) => setRow(i, { size: v })} options={STYLE_SIZES.filter((s) => style?.sizes.includes(s)).map((s) => ({ value: s, label: s }))} placeholder="Choose a size" />
                {style && launchProblem(style, member, today) && (
                  <p role="alert" className="w-full text-sm text-destructive">
                    {launchProblem(style, member, today)}
                  </p>
                )}
                {similar.length > 0 && (
                  <div className="flex w-full flex-wrap items-center gap-2 text-sm">
                    <span>Sold out. Similar:</span>
                    {similar.map((o) => (
                      <Button key={o.sku.id} type="button" variant="outline" size="sm" onClick={() => setRow(i, { styleId: o.style.id, colour: o.sku.colour.code, size: o.sku.size })}>
                        {o.style.name} · {o.sku.colour.name} · {o.sku.size}, {formatINR(priceFor(o.style, { member }))}
                      </Button>
                    ))}
                  </div>
                )}
                <Field
                  label="Quantity"
                  htmlFor={`ord-qty-${i}`}
                  className="w-32"
                  hint={l.sku ? `${l.online} sellable online · ${formatINR(l.price)} each${l.offer ? ` (was ${formatINR(l.list)}, ${describePromotion(l.offer)})` : ""}${l.qty > (l.online ?? 0) ? " · the rest waits for stock" : ""}` : undefined}
                >
                  <Input id={`ord-qty-${i}`} type="number" inputMode="numeric" min={1} value={r.qty} onChange={(e) => setRow(i, { qty: e.target.value })} />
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
        </CardContent>
      </Card>
      <Card>
        <CardContent className="grid gap-4 pt-4 sm:grid-cols-2">
          {member && (
            <Field label="Points to redeem" htmlFor="ord-points" hint={`${usable} available, ${formatINR(LOYALTY_RULES.pointValue)} each${waiting && ` · ${waiting}`}`}>
              <Input id="ord-points" type="number" inputMode="numeric" min={0} value={points} onChange={(e) => setPoints(e.target.value)} />
            </Field>
          )}
          <Field label="Store credit to use" htmlFor="ord-credit" hint={`${formatINR(haveCredit)} available`}>
            <Input id="ord-credit" type="number" inputMode="decimal" min={0} value={credit} onChange={(e) => setCredit(e.target.value)} />
          </Field>
          <Field label="Offer code" htmlFor="ord-code" error={offerProblem ?? null}>
            <Input id="ord-code" value={code} onChange={(e) => setCode(e.target.value)} />
          </Field>
          <Pick id="ord-method" label="Payment method" value={method} onChange={(v) => setMethod(v as typeof method)} options={PAYMENT_METHODS.map((m) => ({ value: m, label: METHOD[m] }))} placeholder="Choose a method" />
        </CardContent>
      </Card>
      <p className="text-sm" data-numeric>
        Order total {formatINR(total)}{net.discount > 0 ? ` (you save ${formatINR(net.discount)})` : ""} · To pay {formatINR(toPay)}
      </p>
      {error && <FieldError>{error}</FieldError>}
      <div className="flex gap-2">
        <Button type="submit" loading={saving}>
          Payment succeeded (demo)
        </Button>
        <Button asChild variant="ghost">
          <Link href={back.href}>Cancel</Link>
        </Button>
      </div>
    </form>
  );
}
