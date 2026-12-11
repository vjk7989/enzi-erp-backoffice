"use client";

import { ValidationError } from "@enzi/domain";
import {
  COUNT_TYPE_LABELS,
  canCountAt,
  countLineKey,
  differencePieces,
  groupByBin,
  isMatched,
  movementsSince,
  unmatchedLines,
  variance,
  type Count,
  type CountLine,
} from "@enzi/domain/stock/count";
import type { Movement } from "@enzi/domain/stock/ledger";
import {
  Button, Card, CardContent, CardHeader, CardTitle, ConfirmDialog, DataTable, DetailPanel, EmptyState, Input, Sheet, SheetContent,
  SheetDescription, SheetTitle, StatusPill, formatDate, formatDateTime, toast,
} from "@enzi/ui";
import Link from "next/link";
import { useState, type ComponentProps } from "react";
import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";
import { useMovements } from "../ledger/data";
import { locationHooks, ALL as PLACES } from "../locations/data";
import { stylesHooks, skuLabel, ALL as STYLES } from "../styles/data";
import { approveCount, cancelCount, countHooks, countHref, requestRecount, saveCounted, startCount, startReview, submitCount, useCountAction } from "./data";
import { CountStatusPill } from "./status";

const back = { label: "Stock · Counts", href: "/stock/counts" };
const label = (s: string) => s.replace(/-/g, " ");

export function CountDetail({ id }: { id: string }) {
  const { data: count, isPending } = countHooks.useOne(id);
  if (isPending) return <PageHeader eyebrow="Stock" title="Count" />;
  if (!count) {
    return (
      <EmptyState
        title="We could not find this count."
        action={
          <Button asChild variant="outline">
            <Link href={back.href}>Back to counts</Link>
          </Button>
        }
      />
    );
  }
  return <Body count={count} />;
}

function Body({ count }: { count: Count }) {
  const { user, users, can } = useSession();
  const places = locationHooks.useList(PLACES).data?.items ?? [];
  const styles = stylesHooks.useList(STYLES).data?.items ?? [];
  const ledger = useMovements().data ?? [];
  const place = places.find((l) => l.id === count.locationId);
  const parent = countHooks.useOne(count.parentId).data;
  const child = countHooks.useOne(count.recountId).data;

  const start = useCountAction((a: { id: string; bins: { code: string; zone: string }[] }) => startCount(a.id, a.bins));
  const review = useCountAction(startReview);
  const approve = useCountAction((a: { id: string; by: { id: string; name: string } }) => approveCount(a.id, a.by));
  const cancel = useCountAction(cancelCount);
  const recount = useCountAction((a: { id: string; keys: string[]; by: { id: string } }) => requestRecount(a.id, a.keys, a.by));
  const save = useCountAction((a: { id: string; lines: CountLine[] }) => saveCounted(a.id, a.lines));
  const submit = useCountAction((a: { id: string; lines: CountLine[] }) => submitCount(a.id, a.lines));

  const mayCount = canCountAt(user, count.locationId);
  const mayDecide = can("stock.adjust");
  const open = ["planned", "counting", "submitted", "review"].includes(count.status);
  const decidable = mayDecide && (count.status === "submitted" || count.status === "review");

  // Counted quantities typed so far, by line.
  const [typed, setTyped] = useState<Record<string, string>>(() =>
    Object.fromEntries(count.lines.filter((l) => l.counted !== undefined).map((l) => [countLineKey(l), String(l.counted)])),
  );
  // Lines the approver has un-ticked for the recount; every unmatched line is ticked to begin with.
  const [skipped, setSkipped] = useState<string[]>([]);
  const [panel, setPanel] = useState<CountLine | null>(null);

  const fail = (e: unknown) => toast.error(e instanceof ValidationError ? Object.values(e.fieldErrors).flat().join(" ") : "Something went wrong.");
  const run = async (p: Promise<unknown>, done: string) => {
    try {
      await p;
      toast.success(done);
    } catch (e) {
      fail(e);
    }
  };

  const withCounted = (): CountLine[] =>
    count.lines.map((l) => {
      const t = typed[countLineKey(l)];
      return t === undefined || t.trim() === "" || !Number.isFinite(Number(t)) ? { ...l, counted: undefined } : { ...l, counted: Number(t) };
    });

  const wrong = unmatchedLines(count.lines);
  const sendBack = wrong.map(countLineKey).filter((k) => !skipped.includes(k));
  const counting = count.status === "counting";
  const reviewing = count.lines.some((l) => l.counted !== undefined) && !counting;

  const columns: ComponentProps<typeof DataTable<CountLine>>["columns"] = [
    ...(decidable
      ? [{
          id: "pick",
          header: "Recount",
          cell: ({ row }: { row: { original: CountLine } }) => {
            const k = countLineKey(row.original);
            return isMatched(row.original) ? null : (
              <input
                type="checkbox"
                aria-label={`Recount ${skuLabel(row.original.skuId, styles)}`}
                checked={!skipped.includes(k)}
                onChange={(e) => setSkipped((s) => (e.target.checked ? s.filter((x) => x !== k) : [...s, k]))}
              />
            );
          },
        }]
      : []),
    { id: "sku", header: "SKU", accessorFn: (l: CountLine) => skuLabel(l.skuId, styles) },
    { id: "bin", header: "Bin", accessorFn: (l: CountLine) => l.binId ?? "No bin" },
    { accessorKey: "expected", header: "Expected", meta: { numeric: true } },
    { accessorKey: "counted", header: "Counted", meta: { numeric: true } },
    { id: "variance", header: "Variance", meta: { numeric: true }, accessorFn: (l: CountLine) => variance(l) ?? "", cell: ({ row }) => { const v = variance(row.original); return v === undefined ? "" : `${v > 0 ? "+" : ""}${v}`; } },
    {
      id: "result",
      header: "Result",
      accessorFn: (l: CountLine) => (isMatched(l) ? "Matched" : "Unmatched"),
      cell: ({ row }) => <StatusPill tone={isMatched(row.original) ? "green" : "amber"}>{isMatched(row.original) ? "Matched" : "Unmatched"}</StatusPill>,
    },
    {
      id: "moved",
      header: "Moved during count",
      accessorFn: (l: CountLine) => movementsSince(ledger, count, l).length,
      cell: ({ row }) => {
        const n = movementsSince(ledger, count, row.original).length;
        return n === 0 ? null : (
          <Button type="button" variant="ghost" size="sm" onClick={() => setPanel(row.original)}>
            {n} {n === 1 ? "movement" : "movements"} since freeze
          </Button>
        );
      },
    },
  ];

  const sinceRows: Movement[] = panel ? movementsSince(ledger, count, panel) : [];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={COUNT_TYPE_LABELS[count.type]}
        title={count.number}
        subtitle={place?.name}
        back={back}
        actions={
          <>
            {count.status === "planned" && mayCount && (
              <Button loading={start.isPending} onClick={() => run(start.mutateAsync({ id: count.id, bins: place?.bins ?? [] }), "Counting started. Expected quantities are frozen.")}>
                Start counting
              </Button>
            )}
            {counting && mayCount && (
              <>
                <Button variant="outline" loading={save.isPending} onClick={() => run(save.mutateAsync({ id: count.id, lines: withCounted() }), "Progress saved.")}>
                  Save progress
                </Button>
                <Button loading={submit.isPending} onClick={() => run(submit.mutateAsync({ id: count.id, lines: withCounted() }), "Count submitted.")}>
                  Submit count
                </Button>
              </>
            )}
            {count.status === "submitted" && decidable && (
              <Button variant="outline" onClick={() => run(review.mutateAsync(count.id), "Review started.")}>
                Start review
              </Button>
            )}
            {decidable && (
              <>
                <Button variant="outline" disabled={sendBack.length === 0} onClick={() => run(recount.mutateAsync({ id: count.id, keys: sendBack, by: user }), "Recount requested. Nothing was posted.")}>
                  Reject and recount
                </Button>
                <ConfirmDialog
                  trigger={<Button>Approve count</Button>}
                  title="Approve this count?"
                  description={`${wrong.length} ${wrong.length === 1 ? "line differs" : "lines differ"}. Each one posts a stock correction to the ledger.`}
                  confirmLabel="Approve and post"
                  cancelLabel="Not yet"
                  onConfirm={() => run(approve.mutateAsync({ id: count.id, by: user }), "Count approved. Corrections posted.")}
                />
              </>
            )}
            {open && (mayCount || mayDecide) && (
              <ConfirmDialog
                trigger={<Button variant="destructive">Cancel count</Button>}
                title="Cancel this count?"
                description="Nothing is posted to the ledger."
                confirmLabel="Cancel count"
                destructive
                onConfirm={() => run(cancel.mutateAsync(count.id), "Count cancelled.")}
              />
            )}
          </>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="flex flex-col gap-6">
          {counting && (
            <>
              {groupByBin(count.lines).map((g) => (
                <Card key={g.bin}>
                  <CardHeader>
                    <CardTitle>
                      <h2>{g.bin === "No bin" ? "No bin" : `Bin ${g.bin}`}</h2>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-2">
                    {g.lines.map((l) => {
                      const k = countLineKey(l);
                      const name = skuLabel(l.skuId, styles);
                      return (
                        <div key={k} className="flex items-center justify-between gap-4">
                          <label htmlFor={`cnt-${k}`} className="text-sm">
                            {name}
                          </label>
                          <Input
                            id={`cnt-${k}`}
                            aria-label={`Counted ${name}`}
                            type="number"
                            min={0}
                            step="1"
                            className="w-28"
                            disabled={!mayCount}
                            value={typed[k] ?? ""}
                            onChange={(e) => setTyped((t) => ({ ...t, [k]: e.target.value }))}
                          />
                        </div>
                      );
                    })}
                  </CardContent>
                </Card>
              ))}
              {count.lines.length === 0 && <EmptyState title="Nothing to count." description="There is no ready stock in this scope." />}
            </>
          )}
          {reviewing && (
            <Card>
              <CardHeader>
                <CardTitle>
                  <h2>{count.status === "approved" ? "Result" : "Review"}</h2>
                </CardTitle>
              </CardHeader>
              <CardContent>
                <DataTable<CountLine> data={count.lines} columns={columns} caption={`${count.lines.length} lines`} emptyText="No lines." />
              </CardContent>
            </Card>
          )}
          {count.status === "planned" && <EmptyState title="Not started yet." description="Expected quantities are frozen from the ledger when counting starts." />}
        </div>
        <DetailPanel
          title="Details"
          items={[
            { label: "Status", value: <CountStatusPill status={count.status} /> },
            { label: "Place", value: place?.name ?? count.locationId },
            { label: "Scope", value: count.zones.length + count.bins.length === 0 ? "Whole place" : [...count.zones.map((z) => `Zone ${z}`), ...count.bins.map((b) => `Bin ${b}`)].join(", ") },
            { label: "Due", value: formatDate(count.dueDate) },
            { label: "Counter", value: users.find((u) => u.id === count.counterId)?.name ?? "" },
            { label: "Frozen at", value: count.frozenAt ? formatDateTime(count.frozenAt) : "Not started" },
            ...(count.submittedAt ? [{ label: "Difference", value: `${differencePieces(count.lines)} pieces` }] : []),
            ...(parent ? [{ label: "Recount of", value: <Link href={countHref(parent.id)} className="font-mono text-primary-text underline">{parent.number}</Link> }] : []),
            ...(child ? [{ label: "Recount", value: <Link href={countHref(child.id)} className="font-mono text-primary-text underline">{child.number}</Link> }] : []),
          ]}
        />
      </div>
      <Sheet open={panel !== null} onOpenChange={(o) => !o && setPanel(null)}>
        <SheetContent>
          <SheetTitle>Movements since freeze</SheetTitle>
          <SheetDescription>
            {panel ? skuLabel(panel.skuId, styles) : ""} at {place?.name} after {count.frozenAt ? formatDateTime(count.frozenAt) : "the freeze"}. Corrections are posted for the difference to the frozen quantity, so these stay.
          </SheetDescription>
          <ul className="flex flex-col gap-2 text-sm">
            {sinceRows.map((m) => (
              <li key={m.id} className="flex justify-between gap-4">
                <span>
                  {formatDateTime(m.at)} · <span className="capitalize">{label(m.kind)}</span> · <span className="capitalize">{label(m.state)}</span>
                </span>
                <span className="font-mono">{m.qty > 0 ? "+" : ""}{m.qty}</span>
              </li>
            ))}
          </ul>
        </SheetContent>
      </Sheet>
    </div>
  );
}

