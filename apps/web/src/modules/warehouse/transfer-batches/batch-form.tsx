"use client";

import { can } from "@enzi/domain/access";
import { localToday } from "@enzi/domain/dates";
import { createBatch, DISPATCH_DAYS } from "@enzi/domain/warehouse/transfer-batch";
import { Button, Card, CardContent, EmptyState, Skeleton, toast } from "@enzi/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { useSession } from "@/src/data/session";
import { useMasters } from "@/src/modules/buying/masters";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { WAREHOUSE_ID } from "../../stock/levels/data";
import { ALL, transferHooks } from "../../stock/transfers/data";
import { transferBatchHooks } from "./data";

const back = { label: "Warehouse · Transfer batches", href: "/warehouse/transfer-batches" };
const DAY_MS = 86_400_000;
const NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

/** The next Tuesday or Friday on or after `today` (YYYY-MM-DD), as the day name and the date. */
export function nextDispatch(today: string): { day: (typeof DISPATCH_DAYS)[number]; date: string } {
  for (let i = 0; i < 7; i++) {
    const d = new Date(Date.parse(`${today}T00:00:00Z`) + i * DAY_MS);
    const day = NAMES[d.getUTCDay()]!;
    if (day === "Tue" || day === "Fri") return { day, date: `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}` };
  }
  throw new Error("unreachable");
}

export function BatchForm() {
  const router = useRouter();
  const { user } = useSession();
  const m = useMasters();
  const { data: transfers, isPending } = transferHooks.useList(ALL);
  const { data: batches } = transferBatchHooks.useList(ALL);
  const create = transferBatchHooks.useCreate();
  const [off, setOff] = useState<string[]>([]);
  const [error, setError] = useState("");
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);

  if (!can(user, "transfer.dispatch")) {
    return (
      <EmptyState
        title="You can view this but not change it."
        description="Only the warehouse or the founder can make a batch."
        action={
          <Button asChild variant="outline">
            <Link href={back.href}>Back to batches</Link>
          </Button>
        }
      />
    );
  }
  if (isPending || m.loading) return <Skeleton className="h-64 w-full" aria-busy />;

  const inOpen = new Set((batches?.items ?? []).filter((b) => b.status === "open").flatMap((b) => b.transferIds));
  const eligible = (transfers?.items ?? []).filter((t) => t.status === "requested" && t.fromLocationId === WAREHOUSE_ID && !inOpen.has(t.id)).sort((a, b) => a.number.localeCompare(b.number));
  const chosen = eligible.filter((t) => !off.includes(t.id));
  const next = nextDispatch(localToday());

  const submit = async () => {
    if (saving.current) return;
    const r = createBatch({ transferIds: chosen.map((t) => t.id), dispatchDay: next.day }, transfers?.items ?? [], batches?.items ?? []);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    saving.current = true;
    setBusy(true);
    try {
      const made = await create.mutateAsync(r.batch);
      toast(`${made.number} is ready to pick.`);
      router.push(recordHref("transfer-batches", made.id));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Warehouse" title="New batch" subtitle={`Next dispatch: ${next.day} ${next.date} (demo)`} back={back} />
      {eligible.length === 0 ? (
        <EmptyState title="No requested transfer is waiting." description="Transfers asked from the warehouse and not yet in a batch show up here." />
      ) : (
        <Card>
          <CardContent className="flex flex-col gap-3 pt-4">
            <p className="text-sm font-medium">Transfers to pick together</p>
            {eligible.map((t) => (
              <label key={t.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={!off.includes(t.id)} onChange={(e) => setOff((o) => (e.target.checked ? o.filter((x) => x !== t.id) : [...o, t.id]))} />
                <span className="font-mono">{t.number}</span>
                <span>{m.location(t.toLocationId)?.name ?? t.toLocationId}</span>
                <span className="text-muted-foreground">{t.lines.reduce((s, l) => s + l.qty, 0)} pieces</span>
              </label>
            ))}
          </CardContent>
        </Card>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div>
        <Button loading={busy} disabled={eligible.length === 0} onClick={submit}>
          Create batch
        </Button>
      </div>
    </div>
  );
}
