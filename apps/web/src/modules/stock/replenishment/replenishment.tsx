"use client";

import { suggestions, transfersFromSuggestions, type Suggestion } from "@enzi/domain/stock/levels";
import { balances } from "@enzi/domain/stock/ledger";
import { freeToSend } from "@enzi/domain/stock/transfer";
import { Button, Card, CardContent, DataTable, EmptyState, FieldError, Input, Skeleton, toast } from "@enzi/ui";
import Link from "next/link";
import { useMemo, useRef, useState, type ComponentProps } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSession } from "@/src/data/session";
import { useMasters } from "@/src/modules/buying/masters";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { MOVEMENTS_KEY, ledgerRepo, useBalances } from "../ledger/data";
import { ALL as STYLES, skuLabel, stylesHooks } from "../styles/data";
import { ALL as TRANSFERS, transferHooks, transferRepo } from "../transfers/data";
import { ALL as LEVELS, OWNER_ID, WAREHOUSE_ID, levelHooks, useSales4w } from "../levels/data";

export function Replenishment() {
  const { user, can } = useSession();
  const qc = useQueryClient();
  const m = useMasters();
  const levels = levelHooks.useList(LEVELS);
  const styles = stylesHooks.useList(STYLES).data?.items ?? [];
  const bal = useBalances();
  const sales4w = useSales4w();
  const transfers = transferHooks.useList(TRANSFERS);
  const [picked, setPicked] = useState<string[]>([]);
  const [qtys, setQtys] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState<{ id: string; number: string; to: string }[]>([]);
  const inFlight = useRef(false);
  const canRequest = can("transfer.request");

  const rows = useMemo(() => suggestions(levels.data?.items ?? [], bal.data ?? [], sales4w, WAREHOUSE_ID, OWNER_ID, transfers.data?.items), [levels.data, bal.data, sales4w, transfers.data]);
  const sendable = (skuId: string) => freeToSend(bal.data ?? [], transfers.data?.items ?? [], skuId, WAREHOUSE_ID, OWNER_ID);
  const qtyOf = (s: Suggestion) => (qtys[s.id] !== undefined ? Number(qtys[s.id]) : s.qty);
  const placeName = (id: string) => m.location(id)?.name ?? id;
  const chosen = rows.filter((s) => picked.includes(s.id)).map((s) => ({ ...s, qty: qtyOf(s) }));

  const create = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    try {
      await run();
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  };
  const run = async () => {
    const bad = chosen.find((s) => !Number.isInteger(s.qty) || s.qty < 1 || s.qty > sendable(s.skuId));
    if (bad) return setError(`${skuLabel(bad.skuId, styles)} for ${placeName(bad.locationId)}: send between 1 and ${sendable(bad.skuId)} pieces.`);
    const over = chosen.find((s) => chosen.filter((o) => o.skuId === s.skuId).reduce((n, o) => n + o.qty, 0) > sendable(s.skuId));
    if (over) return setError(`The warehouse has only ${sendable(over.skuId)} of ${skuLabel(over.skuId, styles)} to send across the stores.`);
    // Someone else may have asked for or picked stock since the list was drawn: read again and compute again.
    const latest = (await transferRepo.list({ pageSize: Number.MAX_SAFE_INTEGER })).items;
    const stock = balances((await ledgerRepo.list({ pageSize: Number.MAX_SAFE_INTEGER })).items);
    const fresh = suggestions(levels.data?.items ?? [], stock, sales4w, WAREHOUSE_ID, OWNER_ID, latest);
    const changed = chosen.some((s) => {
      const now = fresh.find((f) => f.id === s.id);
      const was = rows.find((r) => r.id === s.id)!;
      return !now || now.need !== was.need || now.qty !== was.qty || freeToSend(stock, latest, s.skuId, WAREHOUSE_ID, OWNER_ID) !== sendable(s.skuId);
    });
    if (changed) {
      await Promise.all([qc.invalidateQueries({ queryKey: ["transfers"] }), qc.invalidateQueries({ queryKey: [MOVEMENTS_KEY] })]);
      return setError("Stock or transfers changed. Check the list again.");
    }
    const existing = latest.map((t) => t.number);
    const built = transfersFromSuggestions(chosen, WAREHOUSE_ID, OWNER_ID, { user: user!, at: new Date().toISOString() }, existing);
    if (!built.ok) return setError(built.error);
    setError("");
    const made: typeof created = [];
    for (const t of built.transfers) {
      const row = await transferRepo.create(t);
      made.push({ id: row.id, number: row.number, to: placeName(row.toLocationId) });
    }
    await qc.invalidateQueries({ queryKey: ["transfers"] });
    setCreated(made);
    setPicked([]);
    setQtys({});
    toast(`${made.length} ${made.length === 1 ? "transfer is" : "transfers are"} requested.`);
  };

  const columns: ComponentProps<typeof DataTable<Suggestion>>["columns"] = [
    { id: "store", header: "Store", accessorFn: (s) => placeName(s.locationId) },
    { id: "sku", header: "SKU", accessorFn: (s) => skuLabel(s.skuId, styles) },
    { id: "need", header: "Need", meta: { numeric: true }, accessorFn: (s) => s.need },
    { id: "wh", header: "Warehouse has", meta: { numeric: true }, accessorFn: (s) => sendable(s.skuId) },
    {
      id: "qty",
      header: "Send",
      meta: { numeric: true },
      accessorFn: qtyOf,
      cell: ({ row: { original: s } }) =>
        canRequest && s.qty > 0 ? (
          <Input aria-label={`Quantity for ${skuLabel(s.skuId, styles)} at ${placeName(s.locationId)}`} className="ml-auto w-20" type="number" inputMode="numeric" min={1} max={sendable(s.skuId)} value={qtys[s.id] ?? String(s.qty)} onChange={(e) => setQtys({ ...qtys, [s.id]: e.target.value })} />
        ) : (
          s.qty
        ),
    },
    {
      id: "reason",
      header: "Why",
      accessorFn: (s) => s.reason,
      cell: ({ row: { original: s } }) => (
        <span className="flex flex-col gap-1">
          <span>{s.reason}</span>
          {s.similar && (
            <span className="text-muted-foreground">
              Try instead: {skuLabel(s.similar.skuId, styles)} ({s.similar.ready} ready at {placeName(WAREHOUSE_ID)}).
            </span>
          )}
        </span>
      ),
    },
  ];

  if (levels.isPending || bal.isPending || transfers.isPending || m.loading) return <Skeleton className="h-64 w-full" aria-busy />;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Stock"
        title="Replenishment"
        subtitle={`${rows.length} ${rows.length === 1 ? "line is" : "lines are"} below minimum. Stock comes from ${placeName(WAREHOUSE_ID)}; when it cannot cover every store, the best seller in the last 4 weeks goes first.${canRequest ? "" : " You can view this but not ask for stock to be sent."}`}
        actions={
          canRequest && (
            <Button onClick={() => void create()} loading={saving} disabled={chosen.length === 0}>
              Create transfers
            </Button>
          )
        }
      />
      {error && <FieldError>{error}</FieldError>}
      {created.length > 0 && (
        <Card>
          <CardContent className="flex flex-col gap-1 pt-4" role="status">
            <p className="font-semibold">Requested:</p>
            {created.map((t) => (
              <Link key={t.id} href={recordHref("transfers", t.id)} className="font-mono text-[13px] font-semibold text-primary-text underline">
                {t.number}
              </Link>
            ))}
          </CardContent>
        </Card>
      )}
      {rows.length === 0 ? (
        <EmptyState title="Every store is at or above its minimum." description="Nothing needs to be sent right now." />
      ) : (
        <DataTable
          data={rows}
          columns={columns}
          caption={`${rows.length} suggestions`}
          searchable
          emptyText="No suggestion matches."
          selection={
            canRequest
              ? {
                  selected: picked,
                  onChange: setPicked,
                  rowId: (s) => s.id,
                  label: (s) => `Select ${skuLabel(s.skuId, styles)} for ${placeName(s.locationId)}`,
                  canSelect: (s) => s.qty > 0,
                }
              : undefined
          }
        />
      )}
    </div>
  );
}
