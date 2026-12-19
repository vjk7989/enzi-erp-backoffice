"use client";

import { WEB_LOCATION_ID } from "@enzi/domain/sales/order";
import type { Transfer } from "@enzi/domain/stock/transfer";
import { classify, findSkuByScan } from "@enzi/domain/warehouse/scan";
import { combinedPickRows } from "@enzi/domain/warehouse/transfer-batch";
import { Button, Input, ScanField, Skeleton } from "@enzi/ui";
import { useRef, useState } from "react";
import { useSession } from "@/src/data/session";
import { locationHooks } from "@/src/modules/buying/masters";
import { ALL as ALL_ORDERS, orderHooks } from "@/src/modules/selling/orders/data";
import { shipmentHooks } from "@/src/modules/selling/shipments/data";
import { imagesHooks, pictureFor } from "@/src/modules/stock/images/data";
import { ItemImage } from "@/src/modules/stock/images/item-image";
import { useMovements } from "@/src/modules/stock/ledger/data";
import { OWNER_ID } from "@/src/modules/stock/levels/data";
import { ALL as ALL_STYLES, skuLabel, stylesHooks, useSkus } from "@/src/modules/stock/styles/data";
import { ALL as ALL_TRANSFERS, transferHooks } from "@/src/modules/stock/transfers/data";
import { combinedPickList, useConfirmPicked, type ShortInput } from "@/src/modules/warehouse/order-picks/data";
import { transferBatchHooks, useBatchActions, type PickedRow } from "@/src/modules/warehouse/transfer-batches/data";

const big = "flex min-h-14 w-full items-center justify-center text-lg";

/** One row to walk to: where, what, how many. `none` is stock the ledger does not have: it can only be marked short. */
interface WalkRow {
  skuId: string;
  binId?: string;
  lotId?: string;
  qty: number;
  none?: boolean;
  shipmentId?: string;
}
interface RowState {
  scanned: number;
  binOk: boolean;
  short: boolean;
  reason: string;
}
const fresh = (r: WalkRow): RowState => ({ scanned: 0, binOk: !r.binId, short: false, reason: "" });

export function Pick() {
  const { can } = useSession();
  const { data: batches, isPending } = transferBatchHooks.useList({ pageSize: 500 });
  const [mode, setMode] = useState<{ kind: "batch"; id: string } | { kind: "online" } | null>(null);
  const mayBatch = can("transfer.dispatch");
  const mayOnline = can("order.fulfil");

  if (!mayBatch && !mayOnline) return <p className="text-lg">You can&apos;t pick.</p>;
  if (isPending) return <Skeleton className="h-40 w-full" aria-busy />;
  if (mode?.kind === "batch") return <BatchWalk key={mode.id} batchId={mode.id} onBack={() => setMode(null)} />;
  if (mode?.kind === "online") return <OnlineWalk onBack={() => setMode(null)} />;

  const open = mayBatch ? (batches?.items ?? []).filter((b) => b.status === "open").sort((a, b) => a.number.localeCompare(b.number)) : [];
  return (
    <>
      <h1 className="text-xl font-bold">Pick</h1>
      {open.length === 0 && !mayOnline && <p className="text-base text-muted-foreground">No transfer batch is open.</p>}
      {open.map((b) => (
        <Button key={b.id} variant="outline" className={big} onClick={() => setMode({ kind: "batch", id: b.id })}>
          {b.number} · {b.transferIds.length} transfers
        </Button>
      ))}
      {mayOnline && (
        <Button variant="outline" className={big} onClick={() => setMode({ kind: "online" })}>
          Online orders
        </Button>
      )}
    </>
  );
}

function BatchWalk({ batchId, onBack }: { batchId: string; onBack: () => void }) {
  const { user } = useSession();
  const { data: batch, isPending } = transferBatchHooks.useOne(batchId);
  const { data: all } = transferHooks.useList(ALL_TRANSFERS);
  const { data: movements } = useMovements();
  const actions = useBatchActions();
  if (isPending || !all || !movements) return <Skeleton className="h-40 w-full" aria-busy />;
  const transfers = (batch?.transferIds ?? []).map((id) => all.items.find((t) => t.id === id)).filter((t): t is Transfer => !!t);
  const combined = combinedPickRows(transfers, movements, transfers[0]?.fromLocationId ?? "", OWNER_ID);
  const rows: WalkRow[] = [
    ...combined.rows.map((r) => ({ skuId: r.skuId, binId: r.binId, lotId: r.lotId, qty: r.qty })),
    ...combined.unfilled.map((u) => ({ skuId: u.skuId, qty: u.qty, none: true })),
  ];
  const who = { id: user.id, name: user.name, role: user.role, locationId: user.locationId };
  const finish = (states: RowState[]) => {
    const picked: PickedRow[] = rows.map((r, i) => ({
      skuId: r.skuId,
      ...(r.binId ? { binId: r.binId } : {}),
      ...(r.lotId ? { lotId: r.lotId } : {}),
      needed: r.qty,
      picked: states[i]!.scanned,
      reason: states[i]!.reason,
    }));
    return actions.confirm(batchId, picked, who);
  };
  return <Walk title={batch?.number ?? "Batch"} rows={rows} finish={finish} onBack={onBack} />;
}

function OnlineWalk({ onBack }: { onBack: () => void }) {
  const { data: orders } = orderHooks.useList(ALL_ORDERS);
  const { data: shipments } = shipmentHooks.useList(ALL_ORDERS);
  const { data: movements } = useMovements();
  const { data: web } = locationHooks.useOne(WEB_LOCATION_ID);
  const confirm = useConfirmPicked();
  if (!orders || !shipments || !movements) return <Skeleton className="h-40 w-full" aria-busy />;
  const items = combinedPickList(shipments.items, orders.items, movements, (b) => web?.bins?.find((x) => x.code === b)?.zone);
  const rows: WalkRow[] = items.map((r) => ({ skuId: r.skuId, binId: r.binId, lotId: r.lotId, qty: r.qty, shipmentId: r.shipmentId }));
  const finish = async (states: RowState[]) => {
    const ids = [...new Set(rows.map((r) => r.shipmentId!))];
    const ready = ids.filter((id) => rows.every((r, i) => r.shipmentId !== id || !states[i]!.short));
    const shorts: ShortInput[] = rows.flatMap((r, i) => (states[i]!.short ? [{ shipmentId: r.shipmentId!, skuId: r.skuId, ...(r.binId ? { binId: r.binId } : {}), qty: r.qty, reason: states[i]!.reason }] : []));
    const res = await confirm({ confirm: ready, shorts });
    return res.ok ? undefined : res.error;
  };
  return <Walk title="Online orders" rows={rows} finish={finish} onBack={onBack} />;
}

function Walk({ title, rows: initial, finish, onBack }: { title: string; rows: WalkRow[]; finish: (states: RowState[]) => Promise<string | undefined>; onBack: () => void }) {
  const skus = useSkus();
  const { data: styles } = stylesHooks.useList(ALL_STYLES);
  const images = imagesHooks.useList(ALL_STYLES).data?.items ?? [];
  const [rows] = useState(initial);
  const [states, setStates] = useState<RowState[]>(() => rows.map(fresh));
  const [at, setAt] = useState(0);
  const [error, setError] = useState("");
  const [shorting, setShorting] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const working = useRef(false);

  if (skus.isPending) return <Skeleton className="h-40 w-full" aria-busy />;
  if (done) {
    return (
      <>
        <h1 className="text-xl font-bold">{title}</h1>
        <p role="status" className="text-lg font-semibold">{done}</p>
        <Button className={big} onClick={onBack}>
          Back to Pick
        </Button>
      </>
    );
  }
  if (rows.length === 0) {
    return (
      <>
        <h1 className="text-xl font-bold">{title}</h1>
        <p className="text-base text-muted-foreground">Nothing to pick here.</p>
        <Button variant="outline" className={big} onClick={onBack}>
          Back
        </Button>
      </>
    );
  }

  const row = rows[at]!;
  const st = states[at]!;
  const rowSku = skus.data.find((s) => s.id === row.skuId);
  const name = (skuId: string) => skuLabel(skuId, styles?.items ?? []);
  const resolved = (i: number) => states[i]!.short || states[i]!.scanned >= rows[i]!.qty;
  const left = rows.filter((_, i) => !resolved(i)).length;
  const patch = (p: Partial<RowState>) => setStates(states.map((s, i) => (i === at ? { ...s, ...p } : s)));
  const go = (i: number) => {
    setAt(Math.min(rows.length - 1, Math.max(0, i)));
    setShorting(false);
    setError("");
  };

  const onScan = (code: string) => {
    if (st.short) return setError("This row is done — go to the next one");
    if (!st.binOk) {
      if (code.trim().toLowerCase() === row.binId!.toLowerCase()) {
        patch({ binOk: true });
        return setError("");
      }
      return setError(`Wrong bin — go to ${row.binId}`);
    }
    if (row.none) return setError("This stock is not there — mark it short");
    const kind = classify(code, skus.data, []);
    const sku = findSkuByScan(code, skus.data);
    if (kind !== "sku" || sku?.id !== row.skuId) return setError("Wrong item");
    const scanned = st.scanned + 1;
    if (scanned > row.qty) return setError(`Too many — only ${row.qty} to pick`);
    patch({ scanned });
    setError("");
    if (scanned >= row.qty) go(at + 1);
  };

  const markShort = () => {
    if (st.scanned >= row.qty) return setError("This row is already picked.");
    if (!st.reason.trim()) return setError("Say why it is short.");
    patch({ short: true });
    go(at + 1);
  };

  const finishNow = async () => {
    if (working.current) return;
    if (left > 0) return setError(`${left} ${left === 1 ? "row is" : "rows are"} not picked yet — pick it or mark it short.`);
    working.current = true;
    setBusy(true);
    try {
      const problem = await finish(states);
      if (problem) return setError(problem);
      const shorts = states.filter((s) => s.short).length;
      setDone(`Picked ${rows.length - shorts} of ${rows.length} rows${shorts > 0 ? `, ${shorts} short` : ""}`);
    } finally {
      working.current = false;
      setBusy(false);
    }
  };

  return (
    <>
      <h1 className="text-xl font-bold">{title}</h1>
      <p aria-label="Progress" className="font-mono text-base">
        {at + 1} of {rows.length}
      </p>
      <div className="flex flex-col gap-1 rounded-md border p-3">
        <span className="text-2xl font-bold">{row.binId ?? "No bin"}</span>
        <span className="flex items-center gap-3 text-lg">
          {rowSku && <ItemImage src={pictureFor(images, rowSku.styleId, rowSku.colour.code)?.src} swatch={rowSku.colour.swatch} alt={name(row.skuId)} size="md" />}
          {name(row.skuId)}
        </span>
        <span className="font-mono text-lg">
          {st.scanned} of {row.qty}
          {!st.binOk && " · scan the bin first"}
          {st.short && " · short"}
        </span>
      </div>
      <ScanField label={st.binOk ? "Scan an item" : "Scan the bin"} onScan={onScan} tone={error ? "error" : "default"} message={error} />
      {shorting && !st.short ? (
        <>
          <Input aria-label="Reason" placeholder="Reason" className="h-14 text-lg" value={st.reason} onChange={(e) => patch({ reason: e.target.value })} />
          <Button variant="outline" className={big} onClick={markShort}>
            Mark short
          </Button>
        </>
      ) : (
        <Button variant="outline" className={big} onClick={() => setShorting(true)}>
          Short
        </Button>
      )}
      <div className="flex gap-2">
        <Button variant="outline" className={big} disabled={at === 0} onClick={() => go(at - 1)}>
          Back
        </Button>
        <Button variant="outline" className={big} disabled={at === rows.length - 1} onClick={() => go(at + 1)}>
          Skip
        </Button>
      </div>
      <Button loading={busy} className={big} onClick={finishNow}>
        Finish
      </Button>
      <Button variant="outline" className={big} onClick={onBack}>
        Leave
      </Button>
    </>
  );
}
