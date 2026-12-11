"use client";

import { can } from "@enzi/domain/access";
import { ValidationError } from "@enzi/domain";
import { planBinMove, STORE_CANNOT_MOVE } from "@enzi/domain/stock/bin-move";
import { onHand } from "@enzi/domain/stock/ledger";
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
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useSession } from "@/src/data/session";
import { useMasters } from "@/src/modules/buying/masters";
import { PageHeader } from "@/src/shell/page-header";
import { useAppendMovements, useBalances, useMovements } from "../ledger/data";
import { ALL as ALL_STYLES, skuLabel, stylesHooks } from "../styles/data";

const back = { label: "Stock · Moves within a place", href: "/stock/moves" };
type Row = { key: string; qty: string };

/** A stock row is chosen as "sku|state|owner". */
const parts = (key: string) => {
  const [skuId, state, ownerId] = key.split("|");
  return { skuId, state: state as never, ownerId };
};

export function MoveForm() {
  const router = useRouter();
  const { user } = useSession();
  const m = useMasters();
  const append = useAppendMovements();
  const { data: styles } = stylesHooks.useList(ALL_STYLES);
  const { data: movements = [] } = useMovements();
  const [locationId, setPlace] = useState("");
  const [fromBin, setFrom] = useState("");
  const [toBin, setTo] = useState("");
  const [rows, setRows] = useState<Row[]>([{ key: "", qty: "" }]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const inBin = useBalances({ locationId, binId: fromBin || undefined });

  if (!can(user, "stock.move")) {
    return (
      <EmptyState
        title="You can view this but not change it."
        description="Only the warehouse, a store manager or the founder can move stock between bins."
        action={
          <Button asChild variant="outline">
            <Link href={back.href}>Back to moves</Link>
          </Button>
        }
      />
    );
  }
  if (m.loading) return <Skeleton className="h-64 w-full" aria-busy />;

  const places = m.locations.filter((l) => (l.bins?.length ?? 0) > 0 && (user.role !== "store" || l.id === user.locationId));
  const place = places.find((l) => l.id === locationId);
  if (places.length === 0) {
    return <EmptyState title="No place has bins yet." description="Add bins to a store or warehouse under Locations first." action={<Button asChild variant="outline"><Link href={back.href}>Back to moves</Link></Button>} />;
  }
  const bins = (place?.bins ?? []).map((b) => b.code);
  const stock = (inBin.data ?? []).filter((r) => r.binId === fromBin && !(user.role === "store" && STORE_CANNOT_MOVE.includes(r.state)));
  const keyOf = (r: { skuId: string; state: string; ownerId: string }) => `${r.skuId}|${r.state}|${r.ownerId}`;
  const sku = (id: string) => skuLabel(id, styles?.items ?? []);
  const setRow = (i: number, patch: Partial<Row>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  const submit = async () => {
    const lines = rows.filter((r) => r.key).map((r) => ({ ...parts(r.key), qty: Number(r.qty) }));
    const planned = planBinMove({ locationId, fromBin, toBin, lines, placeBins: place?.bins?.map((b) => b.code) ?? [] }, user, new Date().toISOString(), `bm-${globalThis.crypto.randomUUID()}`);
    if (!planned.ok) return setError(planned.error);
    setError("");
    setSaving(true);
    try {
      await append.mutateAsync(planned.movements);
      toast("The stock is moved.");
      router.push(back.href);
    } catch (e) {
      setError(e instanceof ValidationError ? Object.values(e.fieldErrors).flat()[0] : "The stock could not be moved.");
    } finally {
      setSaving(false);
    }
  };

  const binSelect = (id: string, label: string, value: string, set: (v: string) => void) => (
    <Field label={label} htmlFor={id}>
      <Select value={value} onValueChange={set} disabled={!place}>
        <SelectTrigger id={id}>
          <SelectValue placeholder="Choose a bin" />
        </SelectTrigger>
        <SelectContent>
          {bins.map((b) => (
            <SelectItem key={b} value={b}>
              {b}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );

  return (
    <form
      noValidate
      className="flex max-w-3xl flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <PageHeader eyebrow="Stock" title="Move within a place" subtitle="Move pieces from one bin to another. They stay in the same state and with the same owner." back={back} />
      <Field label="Place" htmlFor="mv-place">
        <Select
          value={locationId}
          onValueChange={(v) => {
            setPlace(v);
            setFrom("");
            setTo("");
            setRows([{ key: "", qty: "" }]);
          }}
        >
          <SelectTrigger id="mv-place" className="w-80">
            <SelectValue placeholder="Choose a store or warehouse" />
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
      <div className="grid gap-4 sm:grid-cols-2">
        {binSelect("mv-from", "From bin", fromBin, (v) => {
          setFrom(v);
          setRows([{ key: "", qty: "" }]);
        })}
        {binSelect("mv-to", "To bin", toBin, setTo)}
      </div>
      <Card>
        <CardContent className="flex flex-col gap-4 pt-4">
          {rows.map((r, i) => {
            const picked = r.key ? parts(r.key) : undefined;
            const qty = Number(r.qty) || 0;
            const here = picked ? onHand(movements, { locationId, binId: fromBin, ...picked }) : 0;
            const there = picked && toBin ? onHand(movements, { locationId, binId: toBin, ...picked }) : 0;
            return (
              <div key={i} className="flex flex-wrap items-start gap-4">
                <Field
                  label="Stock in the from bin"
                  htmlFor={`mv-sku-${i}`}
                  className="min-w-64 flex-1"
                  hint={picked ? `${fromBin}: ${here} before, ${here - qty} after${toBin ? ` · ${toBin}: ${there} before, ${there + qty} after` : ""}` : undefined}
                >
                  <Select value={r.key} onValueChange={(v) => setRow(i, { key: v })} disabled={!fromBin}>
                    <SelectTrigger id={`mv-sku-${i}`}>
                      <SelectValue placeholder={fromBin ? "Choose what to move" : "Choose the from bin first"} />
                    </SelectTrigger>
                    <SelectContent>
                      {stock.map((s) => (
                        <SelectItem key={keyOf(s)} value={keyOf(s)}>
                          {sku(s.skuId)} · {s.state.replace(/-/g, " ")} ({s.qty})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Quantity" htmlFor={`mv-qty-${i}`} className="w-32">
                  <Input id={`mv-qty-${i}`} type="number" inputMode="numeric" min={1} value={r.qty} onChange={(e) => setRow(i, { qty: e.target.value })} />
                </Field>
                {rows.length > 1 && (
                  <Button type="button" variant="ghost" className="mt-6" onClick={() => setRows((x) => x.filter((_, j) => j !== i))}>
                    Remove
                  </Button>
                )}
              </div>
            );
          })}
          <div>
            <Button type="button" variant="outline" onClick={() => setRows((x) => [...x, { key: "", qty: "" }])}>
              Add a line
            </Button>
          </div>
        </CardContent>
      </Card>
      {error && <FieldError>{error}</FieldError>}
      <div className="flex gap-2">
        <Button type="submit" loading={saving}>
          Move the stock
        </Button>
        <Button asChild variant="ghost">
          <Link href={back.href}>Cancel</Link>
        </Button>
      </div>
    </form>
  );
}
