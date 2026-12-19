"use client";

import { canSee } from "@enzi/domain/access";
import { localToday } from "@enzi/domain/dates";
import { salesVelocity } from "@enzi/domain/procurement/size-curve";
import { splittable, storeSplit, type SplitLine, type SplitSize } from "@enzi/domain/procurement/store-split";
import { transfersFromSuggestions } from "@enzi/domain/stock/levels";
import { Button, Card, CardContent, DataTable, EmptyState, Field, FieldError, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Skeleton, toast } from "@enzi/ui";
import Link from "next/link";
import { useMemo, useRef, useState, type ComponentProps } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSession } from "@/src/data/session";
import { useMasters } from "@/src/modules/buying/masters";
import { receiptHooks } from "@/src/modules/buying/receipts/data";
import { ALL as LEVELS, OWNER_ID, WAREHOUSE_ID, levelHooks } from "@/src/modules/stock/levels/data";
import { useBalances, useMovements } from "@/src/modules/stock/ledger/data";
import { ALL as STYLES, fullDate, skuLabel, stylesHooks } from "@/src/modules/stock/styles/data";
import { ALL as TRANSFERS, transferHooks, transferRepo } from "@/src/modules/stock/transfers/data";
import { AccessDenied } from "@/src/shell/access-denied";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";

const ALL = { pageSize: 10_000 } as const;
const VIEW_ONLY = " You can view this but not ask for stock to be sent.";

export function StoreSplit() {
  const { user, can } = useSession();
  const qc = useQueryClient();
  const m = useMasters();
  const receipts = receiptHooks.useList(ALL);
  const levels = levelHooks.useList(LEVELS);
  const transfers = transferHooks.useList(TRANSFERS);
  const styles = stylesHooks.useList(STYLES).data?.items ?? [];
  const bal = useBalances();
  const movements = useMovements().data;
  const [receiptId, setReceiptId] = useState("");
  const [off, setOff] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState<{ id: string; number: string; from: string }[]>([]);
  const inFlight = useRef(false);
  const canRequest = can("transfer.request");
  const placeName = (id: string) => m.location(id)?.name ?? id;

  const options = useMemo(
    () =>
      (receipts.data?.items ?? [])
        .filter((r) => splittable(r, m.materials, WAREHOUSE_ID))
        .sort((a, b) => b.receivedOn.localeCompare(a.receivedOn) || b.number.localeCompare(a.number)),
    [receipts.data, m.materials],
  );
  const receipt = options.find((r) => r.id === receiptId);
  const sold = useMemo(() => salesVelocity(movements ?? [], localToday()), [movements]);
  const split = useMemo(
    () => (receipt ? storeSplit({ receipt, materials: m.materials, levels: levels.data?.items ?? [], ledger: bal.data ?? [], transfers: transfers.data?.items ?? [], sold, ownerId: OWNER_ID }) : undefined),
    [receipt, m.materials, levels.data, bal.data, transfers.data, sold],
  );
  const ticked = (split?.lines ?? []).filter((l) => l.qty > 0 && !off.includes(l.id));

  const create = async () => {
    if (inFlight.current || !receipt) return;
    inFlight.current = true;
    setSaving(true);
    try {
      const existing = (await transferRepo.list({ pageSize: Number.MAX_SAFE_INTEGER })).items.map((t) => t.number);
      const built = transfersFromSuggestions(ticked, WAREHOUSE_ID, OWNER_ID, { user: user!, at: new Date().toISOString() }, existing);
      if (!built.ok) return setError(built.error);
      setError("");
      const made: typeof created = [];
      for (const t of built.transfers) {
        const row = await transferRepo.create(t);
        made.push({ id: row.id, number: row.number, from: receipt.number });
      }
      await qc.invalidateQueries({ queryKey: ["transfers"] });
      setCreated(made);
      toast(`${made.length} ${made.length === 1 ? "transfer is" : "transfers are"} requested.`);
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  };

  const sizeColumns: ComponentProps<typeof DataTable<SplitSize>>["columns"] = [
    { id: "size", header: "Size", accessorFn: (s) => s.size },
    { id: "received", header: "Received", meta: { numeric: true }, accessorFn: (s) => s.received },
    { id: "ready", header: "Ready to send", meta: { numeric: true }, accessorFn: (s) => s.ready },
    { id: "inspection", header: "Awaiting inspection", meta: { numeric: true }, accessorFn: (s) => s.inspection },
    { id: "held", header: "Held", meta: { numeric: true }, accessorFn: (s) => s.held },
    { id: "toStores", header: "To stores", meta: { numeric: true }, accessorFn: (s) => s.toStores },
  ];
  const lineColumns: ComponentProps<typeof DataTable<SplitLine>>["columns"] = [
    { id: "store", header: "Store", accessorFn: (l) => placeName(l.locationId) },
    { id: "sku", header: "SKU", accessorFn: (l) => skuLabel(l.skuId, styles) },
    { id: "need", header: "Need", meta: { numeric: true }, accessorFn: (l) => l.need },
    { id: "week", header: "Sells a week", meta: { numeric: true }, accessorFn: (l) => l.perWeek },
    { id: "qty", header: "Send", meta: { numeric: true }, accessorFn: (l) => l.qty },
    { id: "reason", header: "Why", accessorFn: (l) => l.reason },
  ];

  if (receipts.isPending || levels.isPending || transfers.isPending || bal.isPending || m.loading) return <Skeleton className="h-64 w-full" aria-busy />;
  if (!canSee(user, "warehouse")) return <AccessDenied area="Warehouse" />;

  const summary = split
    ? split.toStores > 0
      ? `${receipt!.number} · ${split.received} pieces received. ${split.toStores} go to ${split.stores} ${split.stores === 1 ? "store" : "stores"}; the rest stay at ${placeName(WAREHOUSE_ID)}.`
      : `${receipt!.number} · ${split.received} pieces received. Nothing goes to stores right now; the pieces stay at ${placeName(WAREHOUSE_ID)}.`
    : "";
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Warehouse"
        title="Store split"
        subtitle={`Send a receipt's pieces to the stores that need them, best seller first. Sold-out days do not count against a store.${canRequest ? "" : VIEW_ONLY}`}
        actions={
          canRequest && (
            <Button onClick={() => void create()} loading={saving} disabled={ticked.length === 0}>
              Create transfers
            </Button>
          )
        }
      />
      {options.length === 0 ? (
        <EmptyState title={`No garment receipts at ${placeName(WAREHOUSE_ID)} yet.`} />
      ) : (
        <Field label="Receipt" htmlFor="split-receipt">
          <Select
            value={receiptId}
            onValueChange={(v) => {
              setReceiptId(v);
              setOff([]);
              setError("");
              setCreated([]);
            }}
          >
            <SelectTrigger id="split-receipt">
              <SelectValue placeholder="Choose a receipt" />
            </SelectTrigger>
            <SelectContent>
              {options.map((r) => (
                <SelectItem key={r.id} value={r.id}>
                  {`${r.number} · ${[...new Set(r.lines.map((l) => m.material(l.materialId)).filter((x) => x?.kind === "garment").map((x) => x!.name))].join(", ")} · ${fullDate(r.receivedOn)}`}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      )}
      {error && <FieldError>{error}</FieldError>}
      {created.length > 0 && (
        <Card>
          <CardContent className="flex flex-col gap-1 pt-4" role="status">
            <p className="font-semibold">Requested from {created[0].from}:</p>
            {created.map((t) => (
              <Link key={t.id} href={recordHref("transfers", t.id)} className="font-mono text-[13px] font-semibold text-primary-text underline">
                {t.number}
              </Link>
            ))}
          </CardContent>
        </Card>
      )}
      {!split ? (
        options.length > 0 && <EmptyState title="Pick a receipt to see where its pieces should go." />
      ) : (
        <>
          <p>{summary}</p>
          <DataTable data={split.sizes} columns={sizeColumns} caption="By size" />
          <DataTable
            data={split.lines}
            columns={lineColumns}
            caption={`${split.lines.length} store lines`}
            searchable
            emptyText="Every store is at its maximum for this receipt's sizes."
            selection={
              canRequest
                ? {
                    selected: ticked.map((l) => l.id),
                    onChange: (next) => setOff(split.lines.filter((l) => l.qty > 0 && !next.includes(l.id)).map((l) => l.id)),
                    rowId: (l) => l.id,
                    label: (l) => `Select ${skuLabel(l.skuId, styles)} for ${placeName(l.locationId)}`,
                    canSelect: (l) => l.qty > 0,
                  }
                : undefined
            }
          />
        </>
      )}
    </div>
  );
}
