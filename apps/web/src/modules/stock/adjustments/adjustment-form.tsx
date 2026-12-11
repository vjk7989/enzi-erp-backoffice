"use client";

import { ValidationError } from "@enzi/domain";
import { ADJUSTMENT_REASONS, ADJUSTMENT_REASON_LABELS, adjustmentProblems, ownerAt, type AdjustmentReason } from "@enzi/domain/stock/adjustment";
import { STOCK_STATES, type StockState } from "@enzi/domain/stock/ledger";
import {
  Button, Card, CardContent, Field, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Textarea, toast,
} from "@enzi/ui";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useSession } from "@/src/data/session";
import { ReadOnlyNotice } from "@/src/modules/buying/read-only";
import { PageHeader } from "@/src/shell/page-header";
import { useMovements } from "../ledger/data";
import { locationHooks, ALL as PLACES } from "../locations/data";
import { useSkus } from "../styles/data";
import { adjustmentHref, usePostAdjustment } from "./data";

const back = { label: "Stock · Adjustments", href: "/stock/adjustments" };
const NO_BIN = "__none";
const OWNER_FALLBACK = "co-in";

interface Row {
  skuId: string;
  locationId: string;
  binId: string;
  state: StockState;
  qty: string;
}
const blank = (): Row => ({ skuId: "", locationId: "", binId: NO_BIN, state: "ready", qty: "" });
const label = (s: string) => s.replace(/-/g, " ");

export function AdjustmentForm() {
  const router = useRouter();
  const { user, can } = useSession();
  const { data: skus } = useSkus();
  const places = (locationHooks.useList(PLACES).data?.items ?? []).filter((l) => l.kind === "warehouse" || l.kind === "store");
  const ledger = useMovements().data ?? [];
  const post = usePostAdjustment();
  const [reason, setReason] = useState<AdjustmentReason>("damaged");
  const [note, setNote] = useState("");
  const [rows, setRows] = useState<Row[]>([blank()]);
  const [problems, setProblems] = useState<string[]>([]);

  if (!can("stock.adjust")) return <ReadOnlyNotice back={back} description="Head office adjusts stock; the warehouse and stores count it." />;

  const patch = (i: number, p: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...p } : r)));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const lines = rows.map((r) => {
      const where = { skuId: r.skuId, locationId: r.locationId, ...(r.binId !== NO_BIN ? { binId: r.binId } : {}), state: r.state };
      return { ...where, ownerId: ownerAt(ledger, where, OWNER_FALLBACK), qty: Number(r.qty) };
    });
    const incomplete = lines.some((l) => !l.skuId || !l.locationId);
    const found = [...(incomplete ? ["Choose a SKU and a place on every line."] : []), ...adjustmentProblems({ reason, note, lines })];
    if (found.length > 0) return setProblems(found);
    try {
      const saved = await post.mutateAsync({ reason, note, lines, by: user.name });
      toast.success(`${saved.number} posted.`);
      router.push(adjustmentHref(saved.id));
    } catch (err) {
      setProblems(err instanceof ValidationError ? Object.values(err.fieldErrors).flat() : ["Something went wrong. Nothing was posted."]);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="flex max-w-4xl flex-col gap-6">
      <PageHeader eyebrow="Stock" title="New adjustment" subtitle="Add or take away pieces with a reason. Once posted it cannot be edited." back={back} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Reason" htmlFor="adj-reason">
          <Select value={reason} onValueChange={(v) => setReason(v as AdjustmentReason)}>
            <SelectTrigger id="adj-reason">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ADJUSTMENT_REASONS.map((r) => (
                <SelectItem key={r} value={r}>
                  {ADJUSTMENT_REASON_LABELS[r]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label={reason === "data-correction" ? "Note (required)" : "Note"} htmlFor="adj-note" className="sm:col-span-2">
          <Textarea id="adj-note" value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
      <Card>
        <CardContent className="flex flex-col gap-4">
          {rows.map((r, i) => {
            const bins = places.find((p) => p.id === r.locationId)?.bins ?? [];
            return (
              <fieldset key={i} className="grid gap-3 sm:grid-cols-5">
                <legend className="sr-only">Line {i + 1}</legend>
                <Field label="SKU" htmlFor={`adj-sku-${i}`} className="sm:col-span-2">
                  <Select value={r.skuId} onValueChange={(v) => patch(i, { skuId: v })}>
                    <SelectTrigger id={`adj-sku-${i}`}>
                      <SelectValue placeholder="Choose a SKU" />
                    </SelectTrigger>
                    <SelectContent>
                      {skus.map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {s.code}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Place" htmlFor={`adj-place-${i}`}>
                  <Select value={r.locationId} onValueChange={(v) => patch(i, { locationId: v, binId: NO_BIN })}>
                    <SelectTrigger id={`adj-place-${i}`}>
                      <SelectValue placeholder="Choose a place" />
                    </SelectTrigger>
                    <SelectContent>
                      {places.map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Bin" htmlFor={`adj-bin-${i}`}>
                  <Select value={r.binId} onValueChange={(v) => patch(i, { binId: v })}>
                    <SelectTrigger id={`adj-bin-${i}`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NO_BIN}>No bin</SelectItem>
                      {bins.map((b) => (
                        <SelectItem key={b.code} value={b.code}>
                          {b.code}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="State" htmlFor={`adj-state-${i}`}>
                  <Select value={r.state} onValueChange={(v) => patch(i, { state: v as StockState })}>
                    <SelectTrigger id={`adj-state-${i}`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {STOCK_STATES.map((s) => (
                        <SelectItem key={s} value={s} className="capitalize">
                          {label(s)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Pieces (+ or -)" htmlFor={`adj-qty-${i}`}>
                  <Input id={`adj-qty-${i}`} type="number" step="1" value={r.qty} onChange={(e) => patch(i, { qty: e.target.value })} />
                </Field>
                {rows.length > 1 && (
                  <div className="flex items-end">
                    <Button type="button" variant="ghost" onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}>
                      Remove line {i + 1}
                    </Button>
                  </div>
                )}
              </fieldset>
            );
          })}
          <div>
            <Button type="button" variant="outline" onClick={() => setRows((rs) => [...rs, blank()])}>
              Add a line
            </Button>
          </div>
        </CardContent>
      </Card>
      {problems.length > 0 && (
        <ul role="alert" className="list-disc pl-5 text-sm text-destructive">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <Button type="submit" loading={post.isPending}>
          Post adjustment
        </Button>
      </div>
    </form>
  );
}
