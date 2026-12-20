"use client";

import { can } from "@enzi/domain/access";
import { combinedPickRows } from "@enzi/domain/warehouse/transfer-batch";
import type { Transfer } from "@enzi/domain/stock/transfer";
import { Button, Card, CardContent, DataTable, EmptyState, Field, Input, Skeleton, formatDate, toast } from "@enzi/ui";
import Link from "next/link";
import { useRef, useState, type ComponentProps } from "react";
import { useSession } from "@/src/data/session";
import { useMasters } from "@/src/modules/buying/masters";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { useMovements } from "../../stock/ledger/data";
import { OWNER_ID } from "../../stock/levels/data";
import { skuLabel, stylesHooks, ALL as ALL_STYLES } from "../../stock/styles/data";
import { ALL, transferHooks } from "../../stock/transfers/data";
import { BatchStatusPill } from "./batch-list";
import { transferDocHref, useTransferDocNeeded } from "../transfer-docs/data";
import { Cartons } from "./cartons";
import { transferBatchHooks, useBatchActions, type PickedRow } from "./data";

/** A link to the tax invoice of a transfer that crosses GSTINs. */
function TaxInvoiceLink({ transfer }: { transfer: Transfer }) {
  const needed = useTransferDocNeeded(transfer);
  if (!needed) return null;
  return (
    <Button asChild variant="outline" size="sm" className="self-start">
      <Link href={transferDocHref(transfer.id)}>Tax invoice</Link>
    </Button>
  );
}

const back = { label: "Warehouse · Transfer batches", href: "/warehouse/transfer-batches" };

export function BatchDetail({ id }: { id: string }) {
  const { user } = useSession();
  const m = useMasters();
  const { data: batch, isLoading } = transferBatchHooks.useOne(id);
  const { data: all } = transferHooks.useList(ALL);
  const { data: styles } = stylesHooks.useList(ALL_STYLES);
  const { data: movements = [] } = useMovements();
  const actions = useBatchActions();
  const working = useRef(false);
  const [busy, setBusy] = useState(false);
  const [picks, setPicks] = useState<Record<number, string>>({});
  const [reasons, setReasons] = useState<Record<number, string>>({});
  const [error, setError] = useState("");

  if (isLoading || m.loading) return <Skeleton className="h-64 w-full" aria-busy />;
  if (!batch) {
    return (
      <EmptyState
        title="We could not find this batch."
        action={
          <Button asChild variant="outline">
            <Link href={back.href}>Back to batches</Link>
          </Button>
        }
      />
    );
  }

  const b = batch;
  const transfers = b.transferIds.map((tid) => all?.items.find((t) => t.id === tid)).filter((t): t is Transfer => !!t);
  const mayDispatch = can(user, "transfer.dispatch");
  const skuName = (sku: string) => skuLabel(sku, styles?.items ?? []);
  const store = (t: Transfer) => m.location(t.toLocationId)?.name ?? t.toLocationId;
  const from = transfers[0]?.fromLocationId ?? "";
  const who = { id: user.id, name: user.name, role: user.role, locationId: user.locationId };

  // The combined list; stock that is not there is a row of its own that can only be picked as zero.
  const combined = b.status === "open" && transfers.length > 0 ? combinedPickRows(transfers, movements, from, OWNER_ID) : { rows: [], unfilled: [] };
  const list = [
    ...combined.rows.map((r) => ({ skuId: r.skuId, binId: r.binId, lotId: r.lotId, needed: r.qty, stores: r.transferIds })),
    ...combined.unfilled.map((u) => ({ skuId: u.skuId, binId: undefined, lotId: undefined, needed: u.qty, stores: transfers.filter((t) => t.lines.some((l) => l.skuId === u.skuId)).map((t) => t.id), none: true })),
  ];
  const pickedOf = (i: number, needed: number, none?: boolean) => (none ? 0 : picks[i] === undefined ? needed : picks[i]!.trim() === "" ? Number.NaN : Number(picks[i]));
  const rowsOut = (): PickedRow[] =>
    list.map((r, i) => ({
      skuId: r.skuId,
      ...(r.binId ? { binId: r.binId } : {}),
      ...(r.lotId ? { lotId: r.lotId } : {}),
      needed: r.needed,
      picked: pickedOf(i, r.needed, "none" in r),
      reason: reasons[i] ?? "",
    }));

  const run = async (op: () => Promise<string | undefined>, done: string) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    try {
      const problem = await op();
      setError(problem ?? "");
      if (problem) toast(problem);
      else {
        setPicks({});
        setReasons({});
        toast(done);
      }
    } finally {
      working.current = false;
      setBusy(false);
    }
  };

  const columns: ComponentProps<typeof DataTable<Transfer>>["columns"] = [
    {
      accessorKey: "number",
      header: "Transfer",
      cell: ({ row }) => (
        <Link href={recordHref("transfers", row.original.id)} className="font-mono text-[13px] font-semibold text-primary-text underline">
          {row.original.number}
        </Link>
      ),
    },
    { id: "to", header: "To", accessorFn: store },
    { id: "pieces", header: "Asked", meta: { numeric: true }, accessorFn: (t) => t.lines.reduce((s, l) => s + l.qty, 0) },
    { id: "picked", header: "Picked", meta: { numeric: true }, accessorFn: (t) => t.lines.reduce((s, l) => s + (l.pickedQty ?? 0), 0), cell: ({ row }) => (row.original.status === "requested" ? "-" : row.original.lines.reduce((s, l) => s + (l.pickedQty ?? 0), 0)) },
    { id: "status", header: "Status", accessorFn: (t) => t.status },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Transfer batch"
        title={b.number}
        subtitle={`${b.dispatchDay} dispatch (demo) · created ${formatDate(b.createdAt.slice(0, 10))}`}
        back={back}
        actions={
          <>
            {b.status === "open" && mayDispatch && (
              <Button loading={busy} onClick={() => run(async () => { const out = rowsOut(); return out.some((r) => !Number.isFinite(r.picked)) ? "Enter the picked count for every row." : actions.confirm(b.id, out, who); }, `${b.number} is picked.`)}>
                Confirm picked
              </Button>
            )}
            {b.status === "picked" && mayDispatch && (
              <Button loading={busy} onClick={() => run(() => actions.dispatch(b.id, who), `${b.number} is on its way.`)}>
                Dispatch all
              </Button>
            )}
          </>
        }
      />
      <div>
        <BatchStatusPill status={b.status} />
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <DataTable data={transfers} columns={columns} caption={`${transfers.length} ${transfers.length === 1 ? "transfer" : "transfers"}`} />
      {b.status === "open" && (
        <Card>
          <CardContent className="flex flex-col gap-4 pt-4">
            <p className="text-sm font-medium">Pick list, in walking order</p>
            {list.map((r, i) => {
              const none = "none" in r;
              const short = pickedOf(i, r.needed, none) < r.needed;
              return (
                <div key={i} className="flex flex-col gap-2 border-b pb-3 last:border-0">
                  <p className="text-sm">
                    <span className="font-mono font-semibold">{r.binId ?? "No bin"}</span> · {skuName(r.skuId)} · need {r.needed}
                    {none && " (not in stock)"}
                  </p>
                  <p className="text-[13px] text-muted-foreground">For {r.stores.map((tid) => transfers.find((t) => t.id === tid)).filter((t): t is Transfer => !!t).map(store).join(", ")}</p>
                  <Field label={`Picked ${r.binId ?? "no bin"} ${skuName(r.skuId)}`} htmlFor={`pick-${i}`} className="max-w-xs">
                    <Input id={`pick-${i}`} type="number" min={0} disabled={none || !mayDispatch} value={none ? "0" : (picks[i] ?? String(r.needed))} onChange={(e) => setPicks((p) => ({ ...p, [i]: e.target.value }))} />
                  </Field>
                  {short && (
                    <Field label={`Why short ${r.binId ?? "no bin"} ${skuName(r.skuId)}`} htmlFor={`why-${i}`} className="max-w-xs">
                      <Input id={`why-${i}`} disabled={!mayDispatch} value={reasons[i] ?? ""} onChange={(e) => setReasons((x) => ({ ...x, [i]: e.target.value }))} />
                    </Field>
                  )}
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}
      {b.status !== "open" && (
        <div className="flex flex-col gap-4">
          <p className="text-sm font-medium">Cartons per store</p>
          {transfers.map((t) => (
            <div key={t.id} className="flex flex-col gap-2">
              <Cartons transfer={t} storeName={store(t)} skuName={skuName} canEdit={mayDispatch && b.status === "picked"} onSave={actions.saveCartons} />
              <TaxInvoiceLink transfer={t} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
