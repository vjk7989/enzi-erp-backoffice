"use client";

import { can } from "@enzi/domain/access";
import { skusOf } from "@enzi/domain/product/style";
import { findSkuByScan } from "@enzi/domain/warehouse/scan";
import { RETURN_REASON_LABELS, type Inspection, type ReturnLine } from "@enzi/domain/sales/customer-return";
import { PAYMENT_METHODS } from "@enzi/domain/sales/order";
import { Button, DataTable, DetailPanel, EmptyState, Field, formatINR, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Skeleton, StatusPill, statusTone, toast } from "@enzi/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type ComponentProps } from "react";
import { useSession } from "@/src/data/session";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { ALL as ALL_STYLES, skuLabel, stylesHooks } from "@/src/modules/stock/styles/data";
import { customerHooks } from "../customers/data";
import { MessagesPanel } from "../messages/messages-panel";
import { useCreditNote } from "../tax-invoices/data";
import { mayWorkAt, useReturnAction, useReturnExchange, type ReturnOp, type ReturnOutcome } from "./actions";
import { customerReturnHooks } from "./data";
import { RETURN_STATUS, RETURN_TYPE, returnNumber } from "./returns-list";

const back = { label: "Selling · Customer returns", href: "/selling/customer-returns" };
const METHOD: Record<(typeof PAYMENT_METHODS)[number], string> = { upi: "UPI", card: "Card", netbanking: "Net banking", wallet: "Wallet" };
type Result = { ready: string; rework: string; rejected: string };
const n = (s: string) => (s.trim() === "" ? 0 : Number(s));

export function ReturnDetail({ id }: { id: string }) {
  const { user } = useSession();
  const router = useRouter();
  const act = useReturnAction();
  const exchange = useReturnExchange();
  const working = useRef(false);
  const { data: ret, isLoading } = customerReturnHooks.useOne(id);
  const { data: styles } = stylesHooks.useList(ALL_STYLES);
  const { data: customer } = customerHooks.useOne(ret?.customerId);
  const { data: note } = useCreditNote(ret?.creditNoteId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reason, setReason] = useState("");
  const [results, setResults] = useState<Record<string, Result>>({});
  const [code, setCode] = useState("");
  const [qty, setQty] = useState("1");
  const [method, setMethod] = useState<(typeof PAYMENT_METHODS)[number]>("upi");

  if (isLoading || !styles) return <Skeleton className="h-64 w-full" aria-busy />;
  if (!ret) {
    return <EmptyState title="We could not find this return." action={<Button asChild variant="outline"><Link href={back.href}>Back to returns</Link></Button>} />;
  }

  const meta = RETURN_STATUS[ret.status];
  const manage = can(user, "salesReturn.manage");
  const mayInspect = can(user, "salesReturn.inspect") && mayWorkAt(user, ret.locationId);

  const run = async (go: () => Promise<ReturnOutcome | { ok: true; id: string } | { ok: false; error: string }>, done: string, after?: (id: string) => void) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    try {
      const res = await go();
      if (!res.ok) {
        setError(res.error);
        return toast(res.error);
      }
      setError("");
      toast(("note" in res && res.note) || done);
      after?.(res.id);
    } finally {
      working.current = false;
      setBusy(false);
    }
  };
  const step = (op: ReturnOp, done: string) => run(() => act(op), done);

  const result = (skuId: string): Result => results[skuId] ?? { ready: "", rework: "", rejected: "" };
  const inspection: Inspection[] = ret.lines.map((l) => ({ skuId: l.skuId, ready: n(result(l.skuId).ready), rework: n(result(l.skuId).rework), rejected: n(result(l.skuId).rejected) }));

  const swap = () => {
    const hit = findSkuByScan(code, (styles.items ?? []).flatMap(skusOf));
    if (!hit) return setError(`No item with the code ${code.trim() || "(empty)"}`);
    return run(() => exchange(ret, { skuId: hit.id, qty: n(qty), method }), "Exchange order recorded.", (orderId) => router.push(recordHref("orders", orderId)));
  };

  const columns: ComponentProps<typeof DataTable<ReturnLine>>["columns"] = [
    { id: "item", header: "Item", accessorFn: (l) => skuLabel(l.skuId, styles.items) },
    { accessorKey: "qty", header: "Pieces", meta: { numeric: true } },
    { id: "reason", header: "Reason", accessorFn: (l) => RETURN_REASON_LABELS[l.reason] },
    ...(ret.inspection
      ? [
          {
            id: "result",
            header: "Inspection",
            accessorFn: (l: ReturnLine) => {
              const r = ret.inspection!.find((x) => x.skuId === l.skuId);
              return r ? `${r.ready} ready, ${r.rework} rework, ${r.rejected} rejected` : "";
            },
          },
        ]
      : []),
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Customer return" title={returnNumber(ret)} subtitle={`${RETURN_TYPE[ret.type]} return · ${ret.orderNumber}`} back={back} />
      <div className="flex items-center gap-3">
        <StatusPill tone={statusTone(meta.state)}>{meta.label}</StatusPill>
      </div>
      {ret.type === "lost" && <p className="text-sm text-muted-foreground">Lost by the courier, nothing comes back.</p>}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="flex flex-col gap-6">
          <DataTable data={ret.lines} columns={columns} caption={`${ret.lines.length} ${ret.lines.length === 1 ? "line" : "lines"}`} />

          {manage && ret.status === "requested" && (
            <div className="flex flex-wrap items-end gap-4">
              <Button loading={busy} onClick={() => step({ kind: "approve", id: ret.id }, "Return approved.")}>
                Approve
              </Button>
              <Field label="Reason for declining" htmlFor="ret-decline" className="min-w-64 flex-1">
                <Input id="ret-decline" value={reason} onChange={(e) => setReason(e.target.value)} />
              </Field>
              <Button variant="outline" disabled={busy} onClick={() => step({ kind: "decline", id: ret.id, reason }, "Return declined.")}>
                Decline
              </Button>
            </div>
          )}
          {manage && ret.status === "approved" && (
            <div>
              <Button loading={busy} onClick={() => step({ kind: "in-transit", id: ret.id }, "Reverse pickup booked (demo).")}>
                Reverse pickup booked (demo)
              </Button>
            </div>
          )}
          {mayInspect && ret.status === "in-transit" && (
            <div>
              <Button loading={busy} onClick={() => step({ kind: "receive", id: ret.id }, "Received. It now waits for inspection.")}>
                Receive at Bhiwandi
              </Button>
            </div>
          )}
          {mayInspect && ret.status === "received" && (
            <div className="flex flex-col gap-4">
              {ret.lines.map((l) => (
                <div key={l.skuId} className="flex flex-wrap items-end gap-4">
                  <p className="min-w-48 flex-1 text-sm font-medium">
                    {skuLabel(l.skuId, styles.items)} ({l.qty})
                  </p>
                  {(["ready", "rework", "rejected"] as const).map((k) => (
                    <Field key={k} label={`${k[0].toUpperCase()}${k.slice(1)} · ${l.skuId}`} htmlFor={`ins-${k}-${l.skuId}`} className="w-28">
                      <Input id={`ins-${k}-${l.skuId}`} inputMode="numeric" value={result(l.skuId)[k]} onChange={(e) => setResults({ ...results, [l.skuId]: { ...result(l.skuId), [k]: e.target.value } })} />
                    </Field>
                  ))}
                </div>
              ))}
              <div>
                <Button loading={busy} onClick={() => step({ kind: "inspect", id: ret.id, results: inspection }, "Inspection saved.")}>
                  Save inspection
                </Button>
              </div>
            </div>
          )}
          {manage && ret.status === "inspected" && (
            <div>
              <Button loading={busy} onClick={() => step({ kind: "refund", id: ret.id }, "Refunded.")}>
                Refund as store credit
              </Button>
            </div>
          )}
          {manage && ret.status === "refunded" && ret.type !== "store" && (
            <div className="flex flex-wrap items-end gap-4">
              <Field label="Exchange for SKU code" htmlFor="ex-code" hint="Paid from the store credit first, then the demo payment." className="min-w-56">
                <Input id="ex-code" value={code} onChange={(e) => setCode(e.target.value)} />
              </Field>
              <Field label="Pieces" htmlFor="ex-qty" className="w-24">
                <Input id="ex-qty" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} />
              </Field>
              <Field label="Pay the rest by" htmlFor="ex-method" className="w-44">
                <Select value={method} onValueChange={(v) => setMethod(v as typeof method)}>
                  <SelectTrigger id="ex-method">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PAYMENT_METHODS.map((m) => (
                      <SelectItem key={m} value={m}>
                        {METHOD[m]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Button variant="outline" disabled={busy} onClick={swap}>
                Exchange
              </Button>
            </div>
          )}
        </div>
        <DetailPanel
          title="Return"
          items={[
            {
              label: ret.type === "store" ? "Sale" : "Order",
              value: (
                <Link href={recordHref(ret.type === "store" ? "sales" : "orders", ret.orderId)} className="text-primary-text underline">
                  {ret.orderNumber}
                </Link>
              ),
            },
            { label: "Customer", value: customer ? <Link href={recordHref("customers", customer.id)} className="text-primary-text underline">{customer.name ?? customer.phone}</Link> : "—" },
            ...(ret.type === "lost" ? [] : [{ label: "Returns to", value: ret.locationId === "loc-bhiwandi" ? "Bhiwandi" : ret.locationId }]),
            ...(ret.declineReason ? [{ label: "Declined because", value: ret.declineReason }] : []),
            ...(ret.refund ? [{ label: "Value", value: formatINR(ret.refund.value) }, { label: "Store credit", value: formatINR(ret.refund.amount) }] : []),
            ...(ret.creditNoteId ? [{ label: "Credit note", value: <Link href={recordHref("credit-notes", ret.creditNoteId)} className="text-primary-text underline">{note?.number ?? "Open credit note"}</Link> }] : []),
          ]}
        />
      </div>
      <MessagesPanel customerId={ret.customerId} refId={ret.id} />
    </div>
  );
}
