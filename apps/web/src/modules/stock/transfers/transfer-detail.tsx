"use client";

import { can, canSee } from "@enzi/domain/access";
import {
  atOwnPlace,
  cancelTransfer,
  dispatchTransfer,
  missingQty,
  pickTransfer,
  receiveTransfer,
  resolveTransfer,
  type ResolutionLine,
  type Transfer,
  type TransferLine,
} from "@enzi/domain/stock/transfer";
import { transferPickRows } from "@enzi/domain/warehouse/pick";
import { Button, Card, CardContent, ConfirmDialog, DataTable, DetailPanel, EmptyState, Field, HistoryTimeline, Input, Skeleton, Stepper, formatDate, formatDateTime, toast } from "@enzi/ui";
import Link from "next/link";
import { useRef, useState, type ComponentProps } from "react";
import { useSession } from "@/src/data/session";
import { useMasters, userName } from "@/src/modules/buying/masters";
import { PageHeader } from "@/src/shell/page-header";
import { skuLabel, stylesHooks, ALL as ALL_STYLES } from "../styles/data";
import { transferHooks, useTransferStep } from "./data";
import { prepareDispatchDocs, transferDocHref, useTransferDocNeeded } from "../../warehouse/transfer-docs/data";
import { ResolveSheet } from "./resolve-sheet";
import { TransferStatusPill } from "./ui";

const STEPS = ["Requested", "Picked", "On the way", "Received", "Closed"];
const CURRENT: Record<Transfer["status"], number> = { requested: 0, picked: 1, dispatched: 2, received: 3, "received-short": 3, closed: 4, cancelled: 0 };
const back = { label: "Stock · Transfers", href: "/stock/transfers" };

export function TransferDetail({ id }: { id: string }) {
  const { user } = useSession();
  const m = useMasters();
  const { data: transfer, isLoading } = transferHooks.useOne(id);
  const { data: styles } = stylesHooks.useList(ALL_STYLES);
  const step = useTransferStep();
  const docNeeded = useTransferDocNeeded(transfer ?? undefined);
  const working = useRef(false);
  const [busy, setBusy] = useState(false);
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [sheet, setSheet] = useState(false);

  if (isLoading || m.loading) return <Skeleton className="h-64 w-full" aria-busy />;
  if (!transfer) {
    return (
      <EmptyState
        title="We could not find this transfer."
        action={
          <Button asChild variant="outline">
            <Link href={back.href}>Back to transfers</Link>
          </Button>
        }
      />
    );
  }

  const place = (pid: string) => m.location(pid)?.name ?? pid;
  const skuName = (sku: string) => skuLabel(sku, styles?.items ?? []);
  const t = transfer;
  const who = { id: user.id, name: user.name, role: user.role, locationId: user.locationId };
  const ctx = () => ({ user: who, at: new Date().toISOString() });
  const places = () => ({ from: m.location(t.fromLocationId)!.kind, to: m.location(t.toLocationId)!.kind });
  const mayDispatch = can(user, "transfer.dispatch");
  const mayReceive = can(user, "transfer.receive") && atOwnPlace(t, who);
  const mayResolve = can(user, "transfer.resolve") && atOwnPlace(t, who);
  const mayCancel = can(user, "transfer.request") || mayDispatch;
  const numbers = (lines: TransferLine[], fallback: (l: TransferLine) => number) =>
    Object.fromEntries(lines.map((l) => [l.skuId, counts[l.skuId] === undefined || counts[l.skuId] === "" ? fallback(l) : Number(counts[l.skuId])]));

  /** Makes the tax invoice a dispatch needs, or says why not; nothing is written when it says why not. */
  const prepareDocs = async () => {
    const prepared = await prepareDispatchDocs([t.id], user.name);
    if ("error" in prepared) return prepared.error;
    try {
      await prepared.commit();
    } catch (e) {
      return e instanceof Error ? e.message : "The tax invoice could not be made.";
    }
    return undefined;
  };

  const run = async (op: Parameters<typeof step>[1], done: string, before?: () => Promise<string | undefined>) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    try {
      const stop = await before?.();
      if (stop) {
        setError(stop);
        toast(stop);
        return;
      }
      const problem = await step(t.id, op);
      setError(problem ?? "");
      if (problem) toast(problem);
      else {
        setCounts({});
        setReasons({});
        setSheet(false);
        toast(done);
      }
    } finally {
      working.current = false;
      setBusy(false);
    }
  };

  const editingPick = t.status === "requested" && mayDispatch;
  const editingReceive = t.status === "dispatched" && mayReceive;
  const columns: ComponentProps<typeof DataTable<TransferLine>>["columns"] = [
    { id: "item", header: "Item", accessorFn: (l) => skuName(l.skuId) },
    { accessorKey: "qty", header: "Asked", meta: { numeric: true } },
    { id: "picked", header: "Picked", meta: { numeric: true }, accessorFn: (l) => l.pickedQty ?? 0, cell: ({ row }) => row.original.pickedQty ?? "-" },
    { id: "received", header: "Received", meta: { numeric: true }, accessorFn: (l) => l.receivedQty ?? 0, cell: ({ row }) => row.original.receivedQty ?? "-" },
    { id: "missing", header: "Missing", meta: { numeric: true }, accessorFn: (l) => (l.receivedQty === undefined ? 0 : missingQty(l)), cell: ({ row }) => (row.original.receivedQty === undefined ? "-" : missingQty(row.original)) },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Transfer"
        title={t.number}
        subtitle={`${place(t.fromLocationId)} to ${place(t.toLocationId)}`}
        back={back}
        actions={
          <>
            {can(user, "transfer.request") && (
              <Button asChild variant="outline">
                <Link href={`/stock/transfers/new?copy=${encodeURIComponent(t.id)}`}>Copy transfer</Link>
              </Button>
            )}
            {docNeeded && canSee(user, "warehouse") && (
              <Button asChild variant="outline">
                <Link href={transferDocHref(t.id)}>Tax invoice</Link>
              </Button>
            )}
            {t.status === "requested" && mayDispatch && (
              <Button loading={busy} onClick={() =>
                  run((l, stock) => {
                    const want = numbers(l.lines, (x) => x.qty);
                    const { rows, unfilled } = transferPickRows(l.lines.map((x) => ({ skuId: x.skuId, qty: want[x.skuId] ?? 0 })).filter((x) => x.qty > 0), stock, l.fromLocationId, l.ownerId);
                    const lack = unfilled[0];
                    if (lack) return { ok: false, error: `Only ${(want[lack.skuId] ?? 0) - lack.qty} of ${skuName(lack.skuId)} are ready in the bins.` };
                    return pickTransfer(l, rows, ctx(), reasons, skuName);
                  }, `${t.number} is picked.`)
                }>
                Pick
              </Button>
            )}
            {t.status === "picked" && mayDispatch && (
              <Button loading={busy} onClick={() => run((l, stock) => dispatchTransfer(l, ctx(), stock, skuName), `${t.number} is on its way.`, prepareDocs)}>
                Dispatch
              </Button>
            )}
            {editingReceive && (
              <Button loading={busy} onClick={() => run((l) => receiveTransfer(l, numbers(l.lines, (x) => x.pickedQty ?? 0), ctx(), places()), `${t.number} is received.`)}>
                Receive
              </Button>
            )}
            {t.status === "received-short" && mayResolve && <Button onClick={() => setSheet(true)}>Resolve the difference</Button>}
            {(t.status === "requested" || t.status === "picked") && mayCancel && (
              <ConfirmDialog
                trigger={<Button variant="outline">Cancel the transfer</Button>}
                title={`Cancel ${t.number}?`}
                description="Nothing has left yet. Any pieces picked for it go back to ready."
                confirmLabel="Cancel the transfer"
                onConfirm={() => run((l, stock) => cancelTransfer(l, ctx(), stock), `${t.number} is cancelled.`)}
              />
            )}
          </>
        }
      />
      <div className="flex items-center gap-3">
        <TransferStatusPill status={t.status} />
        {t.status !== "cancelled" && <Stepper className="flex-1" steps={STEPS} current={CURRENT[t.status]} attention={t.status === "received-short"} aria-label="Progress" />}
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="flex flex-col gap-6">
          <DataTable data={t.lines} columns={columns} caption={`${t.lines.length} ${t.lines.length === 1 ? "line" : "lines"}`} />
          {(editingPick || editingReceive) && (
            <Card>
              <CardContent className="flex flex-col gap-3 pt-4">
                <p className="text-sm font-medium">{editingPick ? "Count what you picked" : "Count what arrived"}</p>
                {t.lines.map((l) => (
                  <Field key={l.skuId} label={skuName(l.skuId)} htmlFor={`tr-count-${l.skuId}`} className="max-w-xs">
                    <Input id={`tr-count-${l.skuId}`} type="number" min={0} value={counts[l.skuId] ?? String(editingPick ? l.qty : (l.pickedQty ?? 0))} onChange={(e) => setCounts((c) => ({ ...c, [l.skuId]: e.target.value }))} />
                  </Field>
                ))}
                {editingPick &&
                  t.lines
                    .filter((l) => numbers(t.lines, (x) => x.qty)[l.skuId]! < l.qty)
                    .map((l) => (
                      <Field key={l.skuId} label={`Why fewer ${skuName(l.skuId)}?`} htmlFor={`tr-reason-${l.skuId}`} className="max-w-xs">
                        <Input id={`tr-reason-${l.skuId}`} value={reasons[l.skuId] ?? ""} onChange={(e) => setReasons((r) => ({ ...r, [l.skuId]: e.target.value }))} />
                      </Field>
                    ))}
              </CardContent>
            </Card>
          )}
        </div>
        <div className="flex flex-col gap-6">
          <DetailPanel
            title="Details"
            items={[
              { label: "From", value: place(t.fromLocationId) },
              { label: "To", value: place(t.toLocationId) },
              { label: "Asked by", value: userName(t.requestedBy) },
              { label: "Asked on", value: formatDate(t.requestedAt.slice(0, 10)) },
              ...(t.receivedAt ? [{ label: "Received", value: formatDate(t.receivedAt.slice(0, 10)) }] : []),
              ...(t.resolution?.reason ? [{ label: "Write-off reason", value: t.resolution.reason }] : []),
            ]}
          />
          <HistoryTimeline entries={[...t.history].reverse().map((h) => ({ at: formatDateTime(h.at), text: h.text }))} />
        </div>
      </div>
      {t.status === "received-short" && (
        <ResolveSheet
          transfer={t}
          open={sheet}
          onOpenChange={setSheet}
          skuName={skuName}
          busy={busy}
          onResolve={(lines: ResolutionLine[], reason) => run((l) => resolveTransfer(l, lines, reason, ctx(), places()), `${t.number} is closed.`)}
        />
      )}
    </div>
  );
}
