"use client";

import { can } from "@enzi/domain/access";
import type { Sku } from "@enzi/domain/product/style";
import { availableToSend, requestProblems, requestTransfer } from "@enzi/domain/stock/transfer";
import {
  Button,
  Card,
  CardContent,
  EmptyState,
  Field,
  FieldError,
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
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { useSession } from "@/src/data/session";
import { useMasters } from "@/src/modules/buying/masters";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { useMovements } from "../ledger/data";
import { stylesHooks, useSkus, ALL as ALL_STYLES } from "../styles/data";
import { ALL, transferHooks } from "./data";

const back = { label: "Stock · Transfers", href: "/stock/transfers" };
const OWNER = "co-in";
type Row = { skuId: string; qty: string };

const skuName = (s: Sku, styleName: (id: string) => string) => `${styleName(s.styleId)} · ${s.colour.name} · ${s.size}`;

/** `?sku=<id>` starts the list with that SKU. `?copy=<id>` fills the form from that transfer; nothing is saved until submit. */
export function TransferForm() {
  const router = useRouter();
  const params = useSearchParams();
  const { user } = useSession();
  const m = useMasters();
  const { data: existing, isPending } = transferHooks.useList(ALL);
  const create = transferHooks.useCreate();
  const { data: styles } = stylesHooks.useList(ALL_STYLES);
  const skus = useSkus();
  const { data: movements = [] } = useMovements();

  const places = m.locations.filter((l) => (l.kind === "warehouse" || l.kind === "store") && l.status !== "inactive");
  const [pickedFrom, setFrom] = useState("");
  const [pickedTo, setTo] = useState("");
  const copyId = params.get("copy") ?? "";
  const source = existing?.items.find((t) => t.id === copyId);
  const usable = (id: string | undefined) => places.find((l) => l.id === id)?.id;
  // Until chosen, a transfer comes from the warehouse and a store manager asks for stock to be sent to their own place.
  const from = pickedFrom || (usable(source?.fromLocationId) ?? places.find((l) => l.kind === "warehouse")?.id ?? "");
  const to = pickedTo || (usable(source?.toLocationId) ?? (user?.role === "store" ? (user.locationId ?? "") : ""));
  const [typed, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  if (!can(user, "transfer.request")) {
    return (
      <EmptyState
        title="You can view this but not change it."
        description="Only sourcing, the warehouse, a store manager or the founder can ask for stock to be sent."
        action={
          <Button asChild variant="outline">
            <Link href={back.href}>Back to transfers</Link>
          </Button>
        }
      />
    );
  }
  if (isPending || m.loading || skus.isPending) return <Skeleton className="h-64 w-full" aria-busy />;

  const wanted = params.get("sku") ?? "";
  const unknownSku = wanted !== "" && !skus.data.some((s) => s.id === wanted);
  const styleName = (id: string) => styles?.items.find((s) => s.id === id)?.name ?? id;
  const sold = (skuId: string) => styles?.items.find((s) => s.id === skus.data.find((k) => k.id === skuId)?.styleId)?.status === "active";
  const copied = (source?.lines ?? []).filter((l) => sold(l.skuId)).map((l) => ({ skuId: l.skuId, qty: String(l.qty) }));
  const leftOut = (source?.lines.length ?? 0) - copied.length;
  const rows = typed ?? (copied.length > 0 ? copied : [{ skuId: unknownSku ? "" : wanted, qty: "" }]);
  const setRow = (i: number, patch: Partial<Row>) => setRows(rows.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const placeName = (id: string) => m.location(id)?.name ?? id;

  const submit = async () => {
    const lines = rows.filter((r) => r.skuId).map((r) => ({ skuId: r.skuId, qty: Number(r.qty) }));
    const input = { fromLocationId: from, toLocationId: to, ownerId: OWNER, lines };
    const problems = requestProblems(input, skus.data.map((k) => k.id));
    if (problems.length > 0) return setError(problems[0]);
    const built = requestTransfer(input, { user, at: new Date().toISOString() }, (existing?.items ?? []).map((t) => t.number), skus.data.map((k) => k.id));
    if (!built.ok) return setError(built.error);
    setError("");
    setSaving(true);
    try {
      const row = await create.mutateAsync(built.transfer);
      toast(`${row.number} is requested.`);
      router.push(recordHref("transfers", row.id));
    } finally {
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
      <PageHeader eyebrow="Stock" title="New transfer" subtitle="Ask for stock to be sent from one place to another." back={back} />
      {unknownSku && <p role="status" className="text-sm text-muted-foreground">We could not find the SKU {wanted}, so the list starts empty.</p>}
      {copyId && !source && <p role="status" className="text-sm text-muted-foreground">We could not find this transfer.</p>}
      {leftOut > 0 && (
        <p role="status" className="text-sm text-muted-foreground">
          {leftOut === 1 ? "1 item is no longer sold and was left out." : `${leftOut} items are no longer sold and were left out.`}
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="From" htmlFor="tr-from">
          <Select value={from} onValueChange={setFrom}>
            <SelectTrigger id="tr-from">
              <SelectValue placeholder="Choose the sending place" />
            </SelectTrigger>
            <SelectContent>
              {places.map((l) => (
                <SelectItem key={l.id} value={l.id}>
                  {l.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="To" htmlFor="tr-to">
          <Select value={to} onValueChange={setTo}>
            <SelectTrigger id="tr-to">
              <SelectValue placeholder="Choose the receiving place" />
            </SelectTrigger>
            <SelectContent>
              {places.map((l) => (
                <SelectItem key={l.id} value={l.id}>
                  {l.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>
      <Card>
        <CardContent className="flex flex-col gap-4 pt-4">
          {rows.map((r, i) => {
            const available = r.skuId && from ? availableToSend(movements, r.skuId, from, OWNER) : undefined;
            return (
              <div key={i} className="flex flex-wrap items-start gap-4">
                <Field label="SKU" htmlFor={`tr-sku-${i}`} className="min-w-64 flex-1" hint={available !== undefined ? `Available to send from ${placeName(from)}: ${available}` : undefined}>
                  <Select value={r.skuId} onValueChange={(v) => setRow(i, { skuId: v })}>
                    <SelectTrigger id={`tr-sku-${i}`}>
                      <SelectValue placeholder="Choose a SKU" />
                    </SelectTrigger>
                    <SelectContent>
                      {skus.data.map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {skuName(s, styleName)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Quantity" htmlFor={`tr-qty-${i}`} className="w-32">
                  <Input id={`tr-qty-${i}`} type="number" inputMode="numeric" min={1} value={r.qty} onChange={(e) => setRow(i, { qty: e.target.value })} />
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
            <Button type="button" variant="outline" onClick={() => setRows([...rows, { skuId: "", qty: "" }])}>
              Add a line
            </Button>
          </div>
        </CardContent>
      </Card>
      {error && <FieldError>{error}</FieldError>}
      <div className="flex gap-2">
        <Button type="submit" loading={saving}>
          Request the transfer
        </Button>
        <Button asChild variant="ghost">
          <Link href={back.href}>Cancel</Link>
        </Button>
      </div>
    </form>
  );
}
