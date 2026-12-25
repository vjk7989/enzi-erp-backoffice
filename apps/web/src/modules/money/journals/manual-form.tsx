"use client";

import { localToday } from "@enzi/domain/dates";
import { isControlAccount } from "@enzi/domain/finance/bank-account";
import type { JournalLine } from "@enzi/domain/finance/journal";
import { formatMinor, toMinor } from "@enzi/domain/finance/money";
import { Button, Card, CardContent, EmptyState, Field, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Skeleton, toast } from "@enzi/ui";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { useSession } from "@/src/data/session";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";

import { useMasters } from "../../buying/masters";
import { storeIdsOf, useChart } from "../chart/data";
import { ViewOnly } from "../../buying/requisitions/shared";
import { bookHooks, draftHooks, postJournals, type JournalDraft } from "../data";
import { COMPANY_IDS, sumCredit, sumDebit } from "./shared";

type Row = { account: string; side: "debit" | "credit"; amount: string; memo: string; store: string };
const NO_STORE = "none";
const blank = (): Row => ({ account: "", side: "debit", amount: "", memo: "", store: NO_STORE });

const minor = (amount: string, ccy: string): number => {
  const n = Number(amount);
  return amount.trim() === "" || !Number.isFinite(n) || n <= 0 ? 0 : toMinor(n, ccy);
};
const toRows = (lines: readonly JournalLine[], ccy: string): Row[] =>
  lines.map((l) => ({ account: l.account, side: l.debit > 0 ? "debit" : "credit", amount: formatMinor(l.debit || l.credit, ccy), memo: l.memo ?? "", store: l.locationId ?? NO_STORE }));

function Body({ draft }: { draft?: JournalDraft }) {
  const { company, locations } = useMasters();
  const live = useChart();
  const { user, can } = useSession();
  const router = useRouter();
  const qc = useQueryClient();
  const books = bookHooks.useList({ pageSize: 10_000 });
  const create = draftHooks.useCreate();
  const update = draftHooks.useUpdate();
  const remove = draftHooks.useRemove();
  const [companyId, setCompanyId] = useState(draft?.companyId ?? COMPANY_IDS[0]);
  const [date, setDate] = useState(draft?.date ?? localToday());
  const [memo, setMemo] = useState(draft?.memo ?? "");
  const ccy = books.data?.items.find((b) => b.companyId === companyId)?.currency ?? "INR";
  const [rows, setRows] = useState<Row[]>(draft ? toRows(draft.lines, books.data?.items.find((b) => b.companyId === draft.companyId)?.currency ?? "INR") : [blank(), blank()]);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const headings = new Set(live.chart.flatMap((a) => (a.parentCode ? [a.parentCode] : [])));
  const control = can("journal.control");
  const pickable = live.chart.filter((a) => a.status === "active" && !headings.has(a.code) && (control || !isControlAccount(a)));
  const stores = storeIdsOf(locations).map((id) => ({ id, name: locations.find((l) => l.id === id)?.name ?? id }));

  const lines: JournalLine[] = rows.map((r) => {
    const n = minor(r.amount, ccy);
    return { account: r.account, debit: r.side === "debit" ? n : 0, credit: r.side === "credit" ? n : 0, ...(r.memo.trim() ? { memo: r.memo.trim() } : {}), ...(r.store !== NO_STORE ? { locationId: r.store } : {}) };
  });
  const dr = sumDebit(lines);
  const cr = sumCredit(lines);
  const balanced = dr === cr && dr > 0 && lines.every((l) => l.account !== "" && l.debit + l.credit > 0);
  const setRow = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, k) => (k === i ? { ...r, ...patch } : r)));

  const save = async () => {
    const kept = rows.map((r, i) => ({ r, i })).filter(({ r }) => r.account !== "" || r.amount.trim() !== "");
    const bad = kept.find(({ r }) => r.account === "");
    if (bad) return setErrors([`Pick an account for line ${bad.i + 1}`]);
    const saved = kept.map(({ i }) => lines[i]!);
    const body = { companyId, date, memo, lines: saved, by: user.id };
    try {
      if (draft) await update.mutateAsync({ id: draft.id, patch: body });
      else await create.mutateAsync(body);
    } catch (e) {
      return setErrors([e instanceof Error ? e.message : "The draft could not be saved."]);
    }
    toast("Draft saved.");
    router.push("/money/journals");
  };
  const discard = async () => {
    if (draft) await remove.mutateAsync(draft.id);
    router.push("/money/journals");
  };
  const post = async () => {
    setBusy(true);
    try {
      const at = new Date().toISOString();
      const r = await postJournals([{ companyId, date, source: "manual", memo, lines, by: user.id, at }], { user, at });
      if (!r.ok) return setErrors(r.refusals.map((x) => x.error));
      if (draft) await remove.mutateAsync(draft.id);
      await qc.invalidateQueries({ queryKey: ["money-journals"] });
      const j = r.posted[0]!;
      toast(`${j.number} is posted.`);
      router.push(recordHref("journals", j.number));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader eyebrow="Money" title={draft ? "Edit draft journal" : "New manual journal"} subtitle="Debits and credits must be equal before it can be posted." back={{ label: "Journals", href: "/money/journals" }} />
      <Card className="mt-6 max-w-4xl">
        <CardContent className="flex flex-col gap-5">
          <div className="flex flex-wrap gap-4">
            <Field label="Company" htmlFor="mj-company">
              <Select value={companyId} onValueChange={setCompanyId}>
                <SelectTrigger id="mj-company" className="w-48">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {COMPANY_IDS.map((c) => (
                    <SelectItem key={c} value={c}>
                      {company(c)?.name ?? c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Date" htmlFor="mj-date">
              <Input id="mj-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <Field label="Memo" htmlFor="mj-memo">
              <Input id="mj-memo" value={memo} onChange={(e) => setMemo(e.target.value)} className="w-80" />
            </Field>
          </div>
          <div className="flex flex-col gap-3">
            {rows.map((r, i) => (
              <div key={i} className="flex flex-wrap items-end gap-3">
                <Field label={`Account ${i + 1}`} htmlFor={`mj-acc-${i}`}>
                  <Select value={r.account} onValueChange={(v) => setRow(i, { account: v })}>
                    <SelectTrigger id={`mj-acc-${i}`} className="w-64">
                      <SelectValue placeholder="Choose an account" />
                    </SelectTrigger>
                    <SelectContent>
                      {pickable.map((a) => (
                        <SelectItem key={a.code} value={a.code}>
                          {a.code} {a.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field label={`Store ${i + 1}`} htmlFor={`mj-store-${i}`}>
                  <Select value={r.store} onValueChange={(v) => setRow(i, { store: v })}>
                    <SelectTrigger id={`mj-store-${i}`} className="w-44">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NO_STORE}>No store</SelectItem>
                      {stores.map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {s.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Side" htmlFor={`mj-side-${i}`}>
                  <Select value={r.side} onValueChange={(v) => setRow(i, { side: v as Row["side"] })}>
                    <SelectTrigger id={`mj-side-${i}`} className="w-28">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="debit">Debit</SelectItem>
                      <SelectItem value="credit">Credit</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <Field label={`Amount (${ccy})`} htmlFor={`mj-amt-${i}`}>
                  <Input id={`mj-amt-${i}`} inputMode="decimal" value={r.amount} onChange={(e) => setRow(i, { amount: e.target.value })} className="w-36" />
                </Field>
                <Field label="Line memo" htmlFor={`mj-lm-${i}`}>
                  <Input id={`mj-lm-${i}`} value={r.memo} onChange={(e) => setRow(i, { memo: e.target.value })} />
                </Field>
                {rows.length > 2 && (
                  <Button variant="outline" onClick={() => setRows((rs) => rs.filter((_, k) => k !== i))}>
                    Remove line {i + 1}
                  </Button>
                )}
              </div>
            ))}
            <div>
              <Button variant="outline" onClick={() => setRows((rs) => [...rs, blank()])}>
                Add a line
              </Button>
            </div>
          </div>
          <p className="text-sm font-semibold" data-testid="mj-totals">
            Debit {formatMinor(dr, ccy)} · Credit {formatMinor(cr, ccy)} · {dr === cr && dr > 0 ? "Balanced" : `Difference ${formatMinor(Math.abs(dr - cr), ccy)}`}
          </p>
          {control && pickable.some((a) => isControlAccount(a) && rows.some((r) => r.account === a.code)) && (
            <p className="text-sm text-muted-foreground">This account is kept by the system. Say why you are changing it.</p>
          )}
          {errors.length > 0 && (
            <ul role="alert" className="text-sm text-destructive">
              {errors.map((e, i) => (
                <li key={i}>{e}</li>
              ))}
            </ul>
          )}
          <div className="flex gap-2">
            <Button loading={busy} disabled={!balanced} onClick={() => void post()}>
              Post journal
            </Button>
            <Button variant="outline" onClick={() => void save()}>
              Save draft
            </Button>
            {draft && (
              <Button variant="destructive" onClick={() => void discard()}>
                Delete draft
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    </>
  );
}

/** A new manual journal, or an existing draft when `id` is given. */
export function ManualJournalForm({ id }: { id?: string }) {
  const { can } = useSession();
  const q = draftHooks.useOne(id);
  const books = bookHooks.useList({ pageSize: 10_000 });
  const live = useChart();
  if (!can("money.post")) return <ViewOnly backHref="/money/journals" backLabel="Journals" />;
  if (live.isPending || (id && (q.isPending || books.isPending))) return <Skeleton className="h-40 w-full" />;
  if (id && !q.data) {
    return (
      <EmptyState
        title="We could not find that draft."
        description="It may have been posted or deleted."
        action={
          <Button asChild variant="outline">
            <Link href="/money/journals">Back to journals</Link>
          </Button>
        }
      />
    );
  }
  return <Body draft={q.data ?? undefined} />;
}
