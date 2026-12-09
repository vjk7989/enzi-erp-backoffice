"use client";

import { contractHooks } from "@/src/modules/buying/contracts/data";
import { ALL_ROWS, poHooks } from "@/src/modules/buying/purchase-orders/data";
import { useMasters } from "@/src/modules/buying/purchase-orders/masters";
import {
  Button,
  Card,
  DoneList,
  FactCell,
  FactRow,
  ListRow,
  PaviiHint,
  SegmentedProgress,
  Skeleton,
  StatusPill,
  formatDateTime,
} from "@enzi/ui";
import { Clock } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { PageHeader } from "@/src/shell/page-header";

import { comingUp } from "./coming-up";
import type { Attention } from "./engine";
import { useRunAction } from "./run-action";
import { SEVERITY_TONE } from "./tones";
import { useTodayQueue } from "./use-today-queue";

const greeting = (hour: number) => (hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening");

function TaskCard({ item, busy, onLater, onRun }: { item: Attention; busy: boolean; onLater: () => void; onRun: (a: Attention["actions"][number]) => void }) {
  return (
    <Card className="gap-4 p-6 shadow-raised" aria-label="Needs you now">
      <div className="flex items-center gap-2">
        <StatusPill tone={SEVERITY_TONE[item.severity]}>{item.pill}</StatusPill>
        <Link href={item.recordHref} className="font-mono text-xs font-semibold text-primary-text underline">
          {item.ref}
        </Link>
        <span className="ml-auto text-sm text-muted-foreground">{item.deadline}</span>
      </div>
      <h2 className="font-display text-2xl leading-tight font-extrabold tracking-tight">{item.title}</h2>
      <p className="max-w-xl text-[15px] text-muted-foreground">{item.body}</p>
      {item.facts.length > 0 && (
        <FactRow className="max-w-xl">
          {item.facts.map((f) => (
            <FactCell key={f.label} label={f.label} value={f.value} sub={f.sub} highlight={f.highlight} />
          ))}
        </FactRow>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {item.actions.map((a) =>
          a.href ? (
            <Button key={a.label} asChild variant={a.variant}>
              <Link href={a.href}>{a.label}</Link>
            </Button>
          ) : (
            <Button key={a.label} variant={a.variant} loading={busy} onClick={() => onRun(a)}>
              {a.label}
            </Button>
          ),
        )}
        <Button variant="ghost" onClick={onLater}>
          <Clock aria-hidden strokeWidth={1.75} />
          Later today
        </Button>
      </div>
      {item.hint && <PaviiHint>{item.hint}</PaviiHint>}
    </Card>
  );
}

export function TodayScreen() {
  const q = useTodayQueue();
  const [busy, setBusy] = useState(false);
  const run = useRunAction();
  const pos = poHooks.useList(ALL_ROWS);
  const contracts = contractHooks.useList(ALL_ROWS);
  const m = useMasters();

  const now = new Date();
  const first = q.user.name.split(" ")[0];
  const date = now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
  const done = q.done.length;
  const total = done + q.toGo + q.laterCount;

  const week = comingUp(
    {
      pos: pos.data?.items ?? [],
      contracts: contracts.data?.items ?? [],
      supplierName: (id) => m.supplier(id)?.name ?? "the supplier",
      materialName: (id) => m.material(id)?.name ?? "material",
    },
    q.user,
  );

  if (q.loading) {
    return (
      <div className="flex flex-col gap-4" aria-busy>
        <Skeleton className="h-12 w-1/2" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  const act = (item: Attention) => async (a: Attention["actions"][number]) => {
    setBusy(true);
    try {
      const message = await run(item, a);
      if (message) q.markDone(item.id, message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        eyebrow={date}
        title={`${greeting(now.getHours())}, ${first}`}
        subtitle={
          q.toGo > 0
            ? `${q.toGo} ${q.toGo === 1 ? "thing needs" : "things need"} you today. Everything else is running as planned.`
            : q.laterCount > 0
              ? "Only what you put off for later is left."
              : "Nothing needs you right now. Everything is running as planned."
        }
      />
      {total > 0 && (
        <div className="mt-4 flex items-center gap-4">
          <SegmentedProgress
            aria-label={`${done} done, ${q.laterCount} for later, ${q.toGo} to go`}
            total={total}
            size={4}
            className="max-w-sm"
            segments={[
              { value: done, tone: "ink" },
              { value: q.toGo > 0 ? 1 : 0, tone: "primary" },
            ]}
          />
          <p className="font-mono text-xs text-muted-foreground">
            {done} done · {q.laterCount} for later · {q.toGo} to go
          </p>
        </div>
      )}
      <div className="mt-6 grid items-start gap-8 lg:grid-cols-[1fr_20rem]">
        <div className="flex flex-col gap-4">
          {q.current ? (
            <TaskCard item={q.current} busy={busy} onLater={() => q.markLater(q.current!.id)} onRun={(a) => void act(q.current!)(a)} />
          ) : (
            <Card className="p-6">
              <h2 className="font-display text-lg font-semibold">Nothing needs you right now.</h2>
              <p className="text-sm text-muted-foreground">New things that need you will show up here.</p>
            </Card>
          )}
          {q.upNext.length > 0 && (
            <section className="flex flex-col gap-3">
              <h2 className="text-[13px] text-muted-foreground">Up next · choose one to bring it forward</h2>
              {q.upNext.map((i) => (
                <ListRow
                  key={i.id}
                  href={i.recordHref}
                  pill={<StatusPill tone={SEVERITY_TONE[i.severity]}>{i.pill}</StatusPill>}
                  title={i.title}
                  meta={`${i.ref} · ${q.laterIds.includes(i.id) ? "Later today" : i.deadline}`}
                />
              ))}
            </section>
          )}
        </div>
        <aside className="flex flex-col gap-8">
          <section>
            <h2 className="mb-3 font-display text-lg font-semibold">Done today</h2>
            {q.done.length > 0 ? (
              <DoneList items={q.done.map((d) => ({ text: d.text, time: formatDateTime(d.at).slice(-5) }))} />
            ) : (
              <p className="text-sm text-muted-foreground">Nothing finished yet today.</p>
            )}
          </section>
          <section>
            <h2 className="mb-3 font-display text-lg font-semibold">Coming up this week</h2>
            {week.length > 0 ? (
              <ol className="m-0 list-none p-0">
                {week.map((w) => (
                  <li key={w.id} className="flex gap-4 border-b border-border py-2 text-sm last:border-b-0">
                    <span className="w-8 shrink-0 font-mono text-xs text-muted-foreground">
                      {new Date(`${w.date}T00:00:00`).toLocaleDateString("en-GB", { weekday: "short" })}
                    </span>
                    <Link href={w.href}>{w.text}</Link>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-sm text-muted-foreground">Nothing is due in the next seven days.</p>
            )}
          </section>
        </aside>
      </div>
    </>
  );
}

