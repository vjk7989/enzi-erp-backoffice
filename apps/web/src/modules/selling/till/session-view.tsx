"use client";

import { expectedAmounts, TENDER_METHODS } from "@enzi/domain/sales/till";
import { Button, Card, CardContent, CardHeader, CardTitle, EmptyState, Field, formatDateTime, Skeleton, Textarea, StatusPill, statusTone } from "@enzi/ui";
import Link from "next/link";
import { useState } from "react";
import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";
import { recordHref } from "@/src/shell/links";
import { locationHooks } from "@/src/modules/stock/locations/data";
import { CashMoves } from "./cash-dialog";
import { ALL, METHOD_LABEL, saleHooks, sessionHooks, useReviewSession } from "./data";

const money = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const STATUS = { open: ["Open", "open"], closed: ["Waiting for review", "to resolve"], reviewed: ["Reviewed", "closed"] } as const;

/** One till session: the count per method, its sales, the reason and the finance review. */
export function SessionView({ id }: { id: string }) {
  const { user, can } = useSession();
  const review = useReviewSession();
  const { data: session, isLoading } = sessionHooks.useOne(id);
  const { data: sales } = saleHooks.useList(ALL);
  const { data: places } = locationHooks.useList(ALL);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  if (isLoading) return <Skeleton className="h-40 w-full" />;
  const back = (
    <Button asChild variant="outline">
      <Link href="/selling/till-sessions">Back to till sessions</Link>
    </Button>
  );
  if (!session || (user.role === "store" && user.locationId !== session.storeId)) {
    return <EmptyState title="We can't find that till session." description="The link may be out of date." action={back} />;
  }
  const store = places?.items.find((l) => l.id === session.storeId)?.name ?? session.storeId;
  const mine = (sales?.items ?? []).filter((s) => s.sessionId === session.id);
  const expected = session.expected ?? expectedAmounts(session, mine);
  const [label, state] = STATUS[session.status];

  const submit = async () => {
    const res = await review(session.id, note);
    setError(res.ok ? "" : res.error);
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Till session"
        title={store}
        subtitle={`Opened ${formatDateTime(session.openedAt)} by ${session.openedBy}${session.closedAt ? ` · closed ${formatDateTime(session.closedAt)} by ${session.closedBy}` : ""}`}
        back={{ label: "Till sessions", href: "/selling/till-sessions" }}
        actions={<StatusPill tone={statusTone(state)}>{label}</StatusPill>}
      />
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-y border-border text-left">
            <th className="px-2 py-1.5">Method</th>
            <th className="px-2 py-1.5 text-right">Expected</th>
            <th className="px-2 py-1.5 text-right">Counted</th>
            <th className="px-2 py-1.5 text-right">Difference</th>
          </tr>
        </thead>
        <tbody>
          {TENDER_METHODS.map((m) => (
            <tr key={m} className="border-b border-border">
              <td className="px-2 py-1.5">{METHOD_LABEL[m]}</td>
              <td className="px-2 py-1.5 text-right">{money(expected[m])}</td>
              <td className="px-2 py-1.5 text-right">{session.counted ? money(session.counted[m]) : "-"}</td>
              <td className="px-2 py-1.5 text-right">{session.counted ? money(Math.round((session.counted[m] - expected[m]) * 100) / 100) : "-"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-sm">Float {money(session.float)}</p>
      <CashMoves moves={session.cashMoves} />
      {session.differenceReason && <p className="text-sm">Reason for the difference: {session.differenceReason}</p>}
      {session.reviewNote && (
        <p className="text-sm">
          Review note: {session.reviewNote} ({session.reviewedBy})
        </p>
      )}
      <Card>
        <CardHeader>
          <CardTitle>Sales in this session</CardTitle>
        </CardHeader>
        <CardContent>
          {mine.length === 0 ? (
            <p className="text-sm text-muted-foreground">No sales in this session.</p>
          ) : (
            <ul className="flex flex-col gap-1 text-sm">
              {mine.map((s) => (
                <li key={s.id}>
                  <Link href={recordHref("sales", s.id)} className="font-mono text-primary-text underline">
                    {s.number}
                  </Link>{" "}
                  · {formatDateTime(s.at)} · {money(s.lines.reduce((t, l) => t + l.unitPrice * l.qty, 0))}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      {session.status === "closed" && can("till.review") && (
        <Card className="max-w-md">
          <CardHeader>
            <CardTitle>Review</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <Field label="Review note" htmlFor="review-note">
              <Textarea id="review-note" value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <Button onClick={submit}>Review</Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
