"use client";

import { localToday } from "@enzi/domain/dates";
import { bundleAvailable, type Bundle } from "@enzi/domain/product/bundle";
import { skusOf, type Style } from "@enzi/domain/product/style";
import { normalisePhone } from "@enzi/domain/sales/customer";
import { balance, usablePoints } from "@enzi/domain/sales/loyalty";
import { priceSaleLines, STORE_OWNER_ID } from "@enzi/domain/sales/pos-sale";
import { similarInStock } from "@enzi/domain/sales/similar";
import { creditBalance } from "@enzi/domain/sales/store-credit";
import { onHand } from "@enzi/domain/stock/ledger";
import { findSkuByScan } from "@enzi/domain/warehouse/scan";
import { Button, Card, CardContent, CardHeader, CardTitle, EmptyState, Field, FilterChips, Input, Skeleton } from "@enzi/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";
import { recordHref } from "@/src/shell/links";
import { bundleHooks } from "@/src/modules/stock/bundles/data";
import { locationHooks, ALL as PLACES } from "@/src/modules/stock/locations/data";
import { useMovements } from "@/src/modules/stock/ledger/data";
import { imagesHooks, pictureFor } from "@/src/modules/stock/images/data";
import { ItemImage } from "@/src/modules/stock/images/item-image";
import { skuLabel, stylesHooks, ALL as STYLES } from "@/src/modules/stock/styles/data";
import { creditHooks, customerHooks, pointsHooks, ALL as PEOPLE } from "../customers/data";
import { EnrolDialog } from "../customers/enrol-dialog";
import { pointStartFrom, waitingText } from "../customers/points";
import { orderHooks } from "../orders/data";
import { shipmentHooks } from "../shipments/data";
import { CashDialog } from "./cash-dialog";
import { CloseDialog } from "./close-dialog";
import { ALL as ALL_PROMOS, promotionHooks } from "../promotions/data";
import { ALL, canSellAt, sessionHooks, useOpenSession, useSell } from "./data";
import { TenderDialog, type Tenders } from "./tender-dialog";

const money = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const WAREHOUSE = "loc-bhiwandi";
type CartLine = { skuId: string; qty: number };
type CartBundle = { bundleId: string; qty: number };

/** The till: open it, ring up items, find the customer, take payment. A sale ends on its receipt. */
export function TillPage() {
  const { user, can } = useSession();
  const { data: places } = locationHooks.useList(PLACES);
  const stores = (places?.items ?? []).filter((l) => l.kind === "store");
  const [chosen, setChosen] = useState("");
  const storeId = user.role === "store" ? (user.locationId ?? "") : chosen || stores[0]?.id || "";

  if (!can("pos.sell")) {
    return <EmptyState title="You can look at sales but not ring them up." description="Selling at the till is for the founder and store managers." action={<Button asChild variant="outline"><Link href="/today">Go to Today</Link></Button>} />;
  }
  if (!places) return <Skeleton className="h-40 w-full" />;
  const store = stores.find((s) => s.id === storeId);
  if (!store) return <EmptyState title="No store is set for you." description="Ask the founder to give your account a store." />;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Selling" title="Till" subtitle={store.name} />
      {user.role !== "store" && (
        <FilterChips aria-label="Store" options={stores.map((s) => ({ value: s.id, label: s.name }))} value={storeId} onValueChange={setChosen} />
      )}
      {canSellAt(user, can, storeId) && <Till key={storeId} storeId={storeId} />}
    </div>
  );
}

function Till({ storeId }: { storeId: string }) {
  const { data: sessions } = sessionHooks.useList(ALL);
  const [closing, setClosing] = useState(false);
  const [moving, setMoving] = useState(false);
  if (!sessions) return <Skeleton className="h-40 w-full" />;
  const open = sessions.items.find((s) => s.storeId === storeId && s.status === "open");
  if (!open) return <OpenTill storeId={storeId} />;
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => setMoving(true)}>
          Cash in or out
        </Button>
        <Button variant="outline" onClick={() => setClosing(true)}>
          Close the till
        </Button>
      </div>
      <Counter storeId={storeId} />
      {moving && <CashDialog session={open} onOpenChange={setMoving} />}
      {closing && <CloseDialog session={open} onOpenChange={setClosing} />}
    </>
  );
}

function OpenTill({ storeId }: { storeId: string }) {
  const open = useOpenSession();
  const [float, setFloat] = useState("");
  const [error, setError] = useState("");
  const submit = async () => {
    const n = float.trim() === "" ? NaN : Number(float);
    const res = await open(storeId, n);
    setError(res.ok ? "" : res.error);
  };
  return (
    <Card className="max-w-md">
      <CardHeader>
        <CardTitle>Open the till</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">No till session is open at this store. Count the cash in the drawer and enter it as the float.</p>
        <Field label="Float (₹)" htmlFor="till-float">
          <Input id="till-float" inputMode="decimal" value={float} onChange={(e) => setFloat(e.target.value)} />
        </Field>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <Button onClick={submit}>Open till</Button>
      </CardContent>
    </Card>
  );
}

function Counter({ storeId }: { storeId: string }) {
  const router = useRouter();
  const sell = useSell();
  const { data: styleData } = stylesHooks.useList(STYLES);
  const { data: placeData } = locationHooks.useList(PLACES);
  const { data: ledger } = useMovements();
  const { data: people } = customerHooks.useList(PEOPLE);
  const { data: pts } = pointsHooks.useList(PEOPLE);
  const { data: cr } = creditHooks.useList(PEOPLE);
  const { data: orders } = orderHooks.useList(PEOPLE);
  const { data: shipments } = shipmentHooks.useList(PEOPLE);
  const { data: promoData } = promotionHooks.useList(ALL_PROMOS);

  const { data: bundleData } = bundleHooks.useList(ALL);

  const [cart, setCart] = useState<CartLine[]>([]);
  const [kits, setKits] = useState<CartBundle[]>([]);
  const [code, setCode] = useState("");
  const [offer, setOffer] = useState("");
  const [styleId, setStyleId] = useState("");
  const [colour, setColour] = useState("");
  const [phone, setPhone] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [note, setNote] = useState("");
  const pictures = imagesHooks.useList(STYLES).data?.items ?? [];
  const [soldOut, setSoldOut] = useState("");
  const [enrolOpen, setEnrolOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);

  const styles: Style[] = useMemo(() => styleData?.items ?? [], [styleData]);
  const skus = useMemo(() => styles.flatMap((s) => skusOf(s).map((k) => ({ ...k, style: s }))), [styles]);
  const moves = ledger ?? [];
  const ready = (skuId: string, at = storeId) => onHand(moves, { skuId, locationId: at, state: "ready", ownerId: STORE_OWNER_ID });
  const places = placeData?.items ?? [];
  const bundles = bundleData?.items ?? [];
  const kitRows = kits.flatMap((k) => {
    const bundle = bundles.find((b) => b.id === k.bundleId);
    return bundle ? [{ bundle, qty: k.qty }] : [];
  });
  const kitPieces = kitRows.flatMap((r) => r.bundle.skuIds.map((skuId) => ({ skuId, qty: r.qty })));
  const already = (skuId: string) => `${skuLabel(skuId, styles)} is already in this sale. Sell the bundle in a separate sale.`;
  const elsewhere = (skuId: string) =>
    places
      .filter((l) => l.id !== storeId && (l.kind === "store" || l.id === WAREHOUSE))
      .map((l) => ({ name: l.name, qty: ready(skuId, l.id) }))
      .filter((r) => r.qty > 0);

  const customer = (people?.items ?? []).find((c) => c.id === customerId);
  const member = customer?.member !== undefined;
  const today = localToday();
  const promotions = promoData?.items ?? [];
  const priced = priceSaleLines(
    cart,
    { at: new Date().toISOString(), ...(customer ? { customer } : {}), code: offer },
    { styleOf: (id) => skus.find((k) => k.id === id)?.style, promotions, today },
  );
  const lineOf = (skuId: string) => (priced.ok ? priced.lines.find((x) => x.skuId === skuId) : undefined);
  const priceOf = (skuId: string) => lineOf(skuId)?.unitPrice ?? 0;
  const total = Math.round((cart.reduce((s, l) => s + priceOf(l.skuId) * l.qty, 0) + kitRows.reduce((s, r) => s + r.bundle.price * r.qty, 0)) * 100) / 100;
  const points = customer && member ? balance(pts?.items ?? [], customer.id, today) : undefined;
  // Until orders and shipments are here we cannot tell what waits, so nothing is offered.
  const startOf = orders && shipments && pointStartFrom(orders.items, shipments.items);
  const usable = points === undefined ? undefined : startOf ? usablePoints(pts?.items ?? [], customer!.id, today, startOf) : 0;
  const waiting = customer && member && startOf ? waitingText(pts?.items ?? [], customer.id, today, startOf) : "";
  const credit = customer ? creditBalance(cr?.items ?? [], customer.id) : undefined;

  const add = (skuId: string) => {
    if (kitPieces.some((p) => p.skuId === skuId)) return setNote(already(skuId));
    const have = ready(skuId);
    const inCart = cart.find((l) => l.skuId === skuId)?.qty ?? 0;
    if (inCart + 1 > have) {
      setSoldOut(have === 0 ? skuId : "");
      return setNote(`Only ${have} ready at this store`);
    }
    setNote("");
    setSoldOut("");
    setCart(inCart ? cart.map((l) => (l.skuId === skuId ? { ...l, qty: l.qty + 1 } : l)) : [...cart, { skuId, qty: 1 }]);
  };
  const addBundle = (bundle: Bundle) => {
    const inCart = kits.find((k) => k.bundleId === bundle.id)?.qty ?? 0;
    const others = new Set([...cart.map((l) => l.skuId), ...kitRows.filter((r) => r.bundle.id !== bundle.id).flatMap((r) => r.bundle.skuIds)]);
    const clash = bundle.skuIds.find((id) => others.has(id));
    if (clash) return setNote(already(clash));
    setSoldOut("");
    if (bundleAvailable(bundle, moves, storeId) - inCart < 1) return setNote("Only 0 ready at this store");
    setNote("");
    setKits(inCart ? kits.map((k) => (k.bundleId === bundle.id ? { ...k, qty: k.qty + 1 } : k)) : [...kits, { bundleId: bundle.id, qty: 1 }]);
  };
  const lowerBundle = (bundleId: string) => setKits(kits.flatMap((k) => (k.bundleId !== bundleId ? [k] : k.qty > 1 ? [{ ...k, qty: k.qty - 1 }] : [])));
  const addByCode = () => {
    const sku = findSkuByScan(code, skus);
    const bundle = sku ? undefined : findSkuByScan(code, bundles.filter((b) => b.status === "active"));
    if (!sku && !bundle) return setNote(`No item with the code ${code.trim() || "(empty)"}`);
    setCode("");
    if (sku) add(sku.id);
    else addBundle(bundle!);
  };
  const similar = soldOut ? similarInStock(soldOut, styles, [...moves, ...[...cart, ...kitPieces].map((l) => ({ skuId: l.skuId, locationId: storeId, state: "ready" as const, ownerId: STORE_OWNER_ID, qty: -l.qty }))], storeId, { channel: "store", ownerId: STORE_OWNER_ID, member, today }) : [];
  const similarPrice = (skuId: string) => {
    const r = priceSaleLines([{ skuId, qty: 1 }], { at: new Date().toISOString(), ...(customer ? { customer } : {}), code: offer }, { styleOf: (id) => skus.find((k) => k.id === id)?.style, promotions, today });
    return r.ok ? r.lines[0]?.unitPrice : undefined;
  };
  const lower = (skuId: string) => setCart(cart.flatMap((l) => (l.skuId !== skuId ? [l] : l.qty > 1 ? [{ ...l, qty: l.qty - 1 }] : [])));

  const findCustomer = () => {
    const p = normalisePhone(phone);
    if (!p) return setNote("Enter a 10-digit Indian mobile number");
    const found = (people?.items ?? []).find((c) => c.phone === p);
    setCustomerId(found?.id ?? "");
    setNote(found ? "" : "No customer with that number. Enrol them, or sell without one.");
  };

  const complete = async (tenders: Tenders) => {
    const res = await sell({ storeId, lines: cart, ...(kits.length ? { bundles: kits } : {}), tenders, ...(customer ? { customer } : {}), ...(offer.trim() ? { code: offer } : {}) });
    if (!res.ok) return res.error;
    router.push(recordHref("sales", res.sale.id));
    return undefined;
  };

  const style = styles.find((s) => s.id === styleId);
  const picked = style?.colours.find((c) => c.code === colour);
  const picture = style && picked ? pictureFor(pictures, style.id, picked.code) : undefined;
  const colours = style?.colours ?? [];
  const sizes = style && colour ? skusOf(style).filter((k) => k.colour.code === colour) : [];

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div className="flex flex-col gap-4">
        <Field label="SKU code" htmlFor="till-code" hint="Scan the label, or type the code and press Enter.">
          <Input id="till-code" value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addByCode()} />
        </Field>
        <Button variant="outline" onClick={addByCode}>
          Add item
        </Button>
        {similar.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span>Sold out here. Similar:</span>
            {similar.map((o) => {
              const price = similarPrice(o.sku.id);
              return (
                <Button key={o.sku.id} type="button" variant="outline" size="sm" onClick={() => add(o.sku.id)}>
                  {o.style.name} · {o.sku.colour.name} · {o.sku.size}{price !== undefined ? `, ${money(price)}` : ""}
                </Button>
              );
            })}
          </div>
        )}
        <FilterChips aria-label="Style" options={styles.map((s) => ({ value: s.id, label: s.name }))} value={styleId} onValueChange={(v) => { setStyleId(v); setColour(""); }} />
        {style && <FilterChips aria-label="Colour" options={colours.map((c) => ({ value: c.code, label: c.name }))} value={colour} onValueChange={setColour} />}
        {style && picked && <ItemImage src={picture?.src} swatch={picked.swatch} alt={`${style.name} in ${picked.name}`} size="md" />}
        {sizes.length > 0 && (
          <ul className="flex flex-col gap-2">
            {sizes.map((k) => {
              const have = ready(k.id);
              const other = elsewhere(k.id);
              return (
                <li key={k.id} className="flex items-center justify-between gap-3 text-sm">
                  <Button variant="outline" disabled={have <= 0} onClick={() => add(k.id)}>
                    {k.size}
                  </Button>
                  {have > 0 ? (
                    <span>{have} ready here</span>
                  ) : (
                    <span className="text-muted-foreground">
                      Sold out here. Ready elsewhere: {other.length ? other.map((r) => `${r.name} ${r.qty}`).join(", ") : "none"}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <div className="flex flex-col gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Customer</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <Field label="Customer mobile number" htmlFor="till-phone">
              <Input id="till-phone" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} onKeyDown={(e) => e.key === "Enter" && findCustomer()} />
            </Field>
            <div className="flex gap-2">
              <Button variant="outline" onClick={findCustomer}>
                Find customer
              </Button>
              <Button variant="outline" onClick={() => setEnrolOpen(true)}>
                Enrol
              </Button>
            </div>
            {customer && (
              <p className="text-sm" role="status">
                {customer.name ?? customer.phone} · {member ? "Member" : "Guest"} · {points ?? 0} points{waiting && ` · ${usable} can be used now · ${waiting}`} · store credit {money(credit ?? 0)}
              </p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Basket</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {cart.length === 0 && kits.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing in the basket yet.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {cart.map((l) => {
                  const k = skus.find((x) => x.id === l.skuId)!;
                  return (
                    <li key={l.skuId} className="flex items-center justify-between gap-3 text-sm">
                      <span>
                        {k.style.name} · {k.colour.name} · {k.size} × {l.qty}
                        {lineOf(l.skuId)?.promotionId && (
                          <span className="block text-xs text-muted-foreground">
                            <s>MRP {money(lineOf(l.skuId)!.listPrice!)}</s> · {promotions.find((p) => p.id === lineOf(l.skuId)!.promotionId)?.name ?? "Offer"}
                          </span>
                        )}
                      </span>
                      <span className="flex items-center gap-2">
                        {money(priceOf(l.skuId) * l.qty)}
                        <Button variant="outline" aria-label={`Remove one ${k.style.name} ${k.colour.name} ${k.size}`} onClick={() => lower(l.skuId)}>
                          Remove
                        </Button>
                      </span>
                    </li>
                  );
                })}
                {kitRows.map(({ bundle, qty }) => (
                  <li key={bundle.id} className="flex items-center justify-between gap-3 text-sm">
                    <div>
                      <span>
                        {bundle.name} × {qty} · {money(bundle.price * qty)}
                      </span>
                      <ul className="text-xs text-muted-foreground">
                        {bundle.skuIds.map((id) => (
                          <li key={id}>{skuLabel(id, styles)}</li>
                        ))}
                      </ul>
                    </div>
                    <span className="flex items-center gap-2">
                      <Button variant="outline" aria-label={`Add one ${bundle.name}`} onClick={() => addBundle(bundle)}>
                        +
                      </Button>
                      <Button variant="outline" aria-label={`Remove one ${bundle.name}`} onClick={() => lowerBundle(bundle.id)}>
                        −
                      </Button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <Field label="Offer code" htmlFor="till-offer">
              <Input id="till-offer" value={offer} onChange={(e) => setOffer(e.target.value)} />
            </Field>
            {priced.ok && priced.codeError && (
              <p role="alert" className="text-sm text-destructive">
                {priced.codeError}
              </p>
            )}
            {!priced.ok && (
              <p role="alert" className="text-sm text-destructive">
                {priced.error}
              </p>
            )}
            <p className="text-base font-semibold">Total {priced.ok ? money(total) : "—"}</p>
            {note && (
              <p role="alert" className="text-sm text-destructive">
                {note}
              </p>
            )}
            <Button disabled={(cart.length === 0 && kits.length === 0) || !priced.ok} onClick={() => setPayOpen(true)}>
              Take payment
            </Button>
          </CardContent>
        </Card>
      </div>
      {enrolOpen && <EnrolDialog open onOpenChange={setEnrolOpen} via="store" onEnrolled={(c) => { setCustomerId(c.id); setPhone(c.phone); setNote(""); }} />}
      {payOpen && <TenderDialog open onOpenChange={setPayOpen} total={total} availablePoints={usable} availableCredit={credit} onComplete={complete} />}
    </div>
  );
}
