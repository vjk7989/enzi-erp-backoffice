"use client";

import type { Period } from "@enzi/domain/finance/calendar";
import { Button, ErrorState, Skeleton, StatusPill, formatDate, toast } from "@enzi/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";

import { useMasters } from "../../buying/masters";
import { useActor } from "../../buying/requisitions/ctx";
import { periodHooks } from "../data";
import { ReopenDialog } from "./close-dialog";
import { closeCheck, closePeriod, type CloseCheck } from "./data";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const back = { label: "Back to periods", href: "/money/periods" };

/** Where to go to clear a row, by the row's key. */
const linkFor = (key: CloseCheck["items"][number]["key"], { id, companyId }: Period): { href: string; label: string } | undefined => {
  if (key === "posted") return { href: "/money", label: "Money overview" };
  if (key === "drafts") return { href: "/money/journals", label: "Journals" };
  if (key === "settings") return { href: "/money/books", label: "Books" };
  if (key === "revaluation") return { href: `/money/fx/revaluation?period=${id}`, label: "Revaluation" };
  if (key === "opening") return { href: `/money/books/opening?id=${companyId}`, label: "Opening balances" };
  if (key === "bank") return { href: "/money/bank", label: "Bank and cash" };
  if (key === "order") return { href: "/money/periods", label: "Periods" };
  return undefined;
};

/** Money › Periods › one month: the close checklist, and Close once every row is done. */
export function CloseChecklistPage({ periodId }: { periodId: string }) {
  const { can, users } = useSession();
  const { company } = useMasters();
  const { ctx } = useActor();
  const qc = useQueryClient();
  const one = periodHooks.useOne(periodId);
  const check = useQuery({ queryKey: ["money-close-check", periodId], queryFn: () => closeCheck(periodId) });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (one.isError || check.isError) return <ErrorState message="The period could not be loaded." />;
  if (one.isPending || check.isPending) return <Skeleton className="h-40 w-full" />;
  const period = one.data;
  if (!period) {
    return (
      <>
        <PageHeader eyebrow="Money · Periods" title="Month close" back={back} />
        <p className="mt-6">{check.data.blockers[0] ?? `${periodId} does not exist.`}</p>
      </>
    );
  }

  const closed = period.status === "closed";
  const who = (id: string) => users.find((u) => u.id === id)?.name ?? id;
  const { items, exceptions } = check.data;
  const ready = items.length > 0 && items.every((i) => i.done);
  const title = `Month close: ${MONTHS[Number(period.start.slice(5, 7)) - 1]} ${period.start.slice(0, 4)}`;

  const close = async () => {
    setBusy(true);
    setError("");
    try {
      const r = await closePeriod(period.id, ctx());
      if (!r.ok) return setError(r.error);
      await qc.invalidateQueries();
      toast(`${period.id} is closed.`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        eyebrow="Money · Periods"
        title={title}
        subtitle={`${company(period.companyId)?.name ?? period.companyId} · ${period.start} to ${period.end}`}
        actions={<StatusPill tone={closed ? "neutral" : "green"}>{closed ? "Closed" : "Open"}</StatusPill>}
        back={back}
      />
      <div className="mt-6 flex flex-col gap-4">
        {closed ? (
          <>
            <p>Closed by {period.closedBy ? `${who(period.closedBy)}, ${formatDate(period.closedAt ?? "")}` : "unknown"}</p>
            {can("period.reopen") && (
              <div>
                <ReopenDialog period={period} />
              </div>
            )}
          </>
        ) : check.isFetching ? (
          <p className="text-sm text-muted-foreground">Checking the period...</p>
        ) : (
          <>
            <ol aria-label="Close checklist" className="flex flex-col gap-3">
              {items.map((i) => {
                const link = linkFor(i.key, period);
                return (
                  <li key={i.key} className="flex flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusPill tone={i.done ? "green" : "amber"}>{i.done ? "Done" : "To do"}</StatusPill>
                      <span className="font-medium">{i.label}</span>
                      {i.problems.map((p) => (
                        <span key={p} className="text-sm text-muted-foreground">
                          {p}
                        </span>
                      ))}
                      {!i.done && link && (
                        <Link className="text-sm underline" href={link.href}>
                          {link.label}
                        </Link>
                      )}
                    </div>
                    {i.key === "exceptions" && !i.done && (
                      <ul className="list-none pl-0 text-sm">
                        {exceptions.map((e) => (
                          <li key={`${e.sourceType}:${e.sourceId}`}>
                            {e.href ? (
                              <Link className="underline" href={e.href}>
                                {e.label}
                              </Link>
                            ) : (
                              e.label
                            )}
                            : {e.reason}
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ol>
            {ready && <p className="text-sm">Nothing stops this period from closing.</p>}
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => void check.refetch()}>
                Check again
              </Button>
              {can("period.close") && (
                <Button loading={busy} disabled={!ready} onClick={() => void close()}>
                  Close period
                </Button>
              )}
            </div>
          </>
        )}
      </div>
    </>
  );
}
