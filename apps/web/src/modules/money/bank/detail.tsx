"use client";

import { autoMatch, bankEntries, type BankLine } from "@enzi/domain/finance/bank-match";
import { ruleFor } from "@enzi/domain/finance/bank-rule";
import type { BankReconciliation } from "@enzi/domain/finance/bank-reconcile";
import { amountText } from "@enzi/domain/finance/chart";
import { Button, ConfirmDialog, DataTable, FactCell, FactRow, formatDateTime, SegmentedControl, Skeleton, toast } from "@enzi/ui";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useMemo, useState } from "react";

import { useSession } from "@/src/data/session";
import { useUsers } from "@/src/data/users";
import { PageHeader } from "@/src/shell/page-header";
import { gateFor } from "@/src/shell/record-gate";

import { useMasters } from "../../buying/masters";
import { useChart } from "../chart/data";
import { bookHooks, journalHooks } from "../data";
import { balanceOf, bankHooks } from "./data";
import { lineHooks, removeImport } from "./lines";
import { matchLine, runAutoMatch, undoMatch } from "./match";
import { MatchDialog } from "./match-dialog";
import { Matched } from "./matched";
import { NeedsYou, type OpenRow } from "./needs-you";
import { lastReconciled, reconHooks, undoReconciliation } from "./reconcile";
import { ruleSentence, usableRules, useRules } from "./rules";

const back = { label: "Money · Bank and cash", href: "/money/bank" };
const ALL = { pageSize: 10_000 } as const;

type Import = { id: string; count: number; from: string; to: string };
type Past = BankReconciliation & { who: string };

const TABS = [
  { value: "lines", label: "Statement lines" },
  { value: "needs", label: "Needs you" },
  { value: "matched", label: "Matched" },
  { value: "waiting", label: "Not at the bank yet" },
];

/** One bank or cash account: its balance in the books and its imported statement lines. */
export function BankDetail({ id }: { id: string }) {
  const { user, can } = useSession();
  const qc = useQueryClient();
  const q = bankHooks.useOne(id);
  const lines = lineHooks.useList({ filters: { accountId: id }, pageSize: 100_000 });
  const journals = journalHooks.useList(ALL);
  const books = bookHooks.useList(ALL);
  const recs = reconHooks.useList({ filters: { accountId: id }, ...ALL });
  const users = useUsers();
  const { rules, isPending: rulesPending } = useRules();
  const [undoing, setUndoing] = useState<Past | null>(null);
  const { chart, isPending: chartPending } = useChart();
  const { companies } = useMasters();
  const [removing, setRemoving] = useState<Import | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [tab, setTab] = useState("lines");
  const [matching, setMatching] = useState<{ line: BankLine; preselected: string[] } | null>(null);
  const manage = can("money.post");

  // Stable until the data changes: a table resets to its first page when its rows change identity.
  const rows = useMemo(() => [...(lines.data?.items ?? [])].sort((a, b) => b.date.localeCompare(a.date) || a.line - b.line), [lines.data]);
  const imports = useMemo(() => {
    const found = new Map<string, Import>();
    for (const l of rows) {
      const held = found.get(l.importId);
      // Rows run newest first, so each one met later is the earliest so far.
      found.set(l.importId, held ? { ...held, count: held.count + 1, from: l.date } : { id: l.importId, count: 1, from: l.date, to: l.date });
    }
    return [...found.values()];
  }, [rows]);

  const { waiting, open, matched } = useMemo(() => {
    const used = new Set(rows.flatMap((l) => l.match?.journals ?? []));
    const entries = q.data ? bankEntries(q.data, journals.data?.items ?? [], used) : [];
    const waiting = entries.filter((e) => !used.has(e.journal));
    const proposed = autoMatch(rows, entries);
    const usable = usableRules(rules, chart);
    const open: OpenRow[] = rows
      .filter((l) => !l.match)
      .map((line) => {
        const sure = proposed.matches.find((p) => p.lineId === line.id)?.journals;
        const nearest = proposed.open.find((p) => p.lineId === line.id)?.suggestions[0];
        const picked = sure ? waiting.filter((e) => sure.includes(e.journal)) : nearest ? [nearest] : [];
        const amountMinor = picked.reduce((s, e) => s + e.amountMinor, 0);
        // Entries that add up to the line come first: posting it by a rule as well would book the money twice.
        const rule = picked.length > 0 && amountMinor === line.amountMinor ? undefined : ruleFor(line, usable);
        if (rule) return { line, suggestion: { journals: [], amountMinor: line.amountMinor, text: ruleSentence(rule, chart), rule } };
        if (picked.length === 0) return { line };
        return {
          line,
          suggestion: {
            journals: picked.map((e) => e.journal),
            amountMinor,
            text: picked.map((e) => `${e.date} ${e.memo}`).join(", "),
          },
        };
      });
    return { waiting, open, matched: rows.filter((l) => l.match) };
  }, [q.data, journals.data, rows, rules, chart]);

  const past = useMemo(() => {
    const name = (userId: string | undefined) => users.find((u) => u.id === userId)?.name ?? userId;
    return [...(recs.data?.items ?? [])]
      .sort((a, b) => b.finishedAt.localeCompare(a.finishedAt) || b.endDate.localeCompare(a.endDate))
      .map((r): Past => {
        const finished = `Finished by ${name(r.finishedBy)}, ${formatDateTime(r.finishedAt)}`;
        return { ...r, who: r.status === "undone" ? `${finished}. Undone by ${name(r.undoneBy)}, ${formatDateTime(r.undoneAt!)}` : finished };
      });
  }, [recs.data, users]);

  const gate = gateFor({ id, isPending: q.isPending, record: q.data, noun: "bank account", back });
  if (gate || !q.data) return gate;
  if (lines.isPending || journals.isPending || books.isPending || recs.isPending || rulesPending || chartPending) return <Skeleton className="h-64 w-full" aria-busy />;
  const account = q.data;
  const reconciled = lastReconciled(past);
  const currency = books.data?.items.find((b) => b.companyId === account.companyId)?.currency;

  const remove = async () => {
    if (!removing) return;
    const res = await removeImport(account.id, removing.id, { user, at: new Date().toISOString() });
    setRemoving(null);
    setRefusal(res.ok ? null : res.error);
    await qc.invalidateQueries({ queryKey: ["bank-lines"] });
    if (res.ok) toast("The import is removed.");
  };

  const refresh = () => Promise.all(["bank-lines", "money-journals"].map((k) => qc.invalidateQueries({ queryKey: [k] })));
  const ctx = () => ({ user, at: new Date().toISOString() });
  const done = async (res: { ok: true } | { ok: false; error: string }, said: string) => {
    setRefusal(res.ok ? null : res.error);
    await refresh();
    if (res.ok) toast(said);
  };
  const matchAgain = async () => {
    const res = await runAutoMatch(account.id, ctx());
    await done(res, res.ok ? `${res.matched} ${res.matched === 1 ? "line was" : "lines were"} matched.` : "");
  };
  const accept = async (row: OpenRow) => {
    const { line, suggestion } = row;
    if (!suggestion) return;
    // Anything left over needs an account, so the dialog asks for it.
    if (suggestion.amountMinor !== line.amountMinor) return setMatching({ line, preselected: suggestion.journals });
    const { journals: picked, rule } = suggestion;
    const input = { journals: picked, ...(rule && { account: rule.ledgerCode, storeId: rule.storeId }) };
    await done(await matchLine(account.id, line.id, input, ctx()), "The line is matched.");
  };
  const undo = async (line: BankLine) => done(await undoMatch(account.id, line.id, ctx()), "The match is undone.");

  const undoFinish = async () => {
    if (!undoing) return;
    const res = await undoReconciliation(undoing.id, ctx());
    setUndoing(null);
    setRefusal(res.ok ? null : res.error);
    await qc.invalidateQueries({ queryKey: ["bank-reconciliations"] });
    if (res.ok) toast("The reconciliation is undone.");
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Money"
        title={account.name}
        back={back}
        actions={
          manage ? (
            <>
              <Button variant="outline" onClick={() => void matchAgain()}>
                Match again
              </Button>
              <Button asChild variant="outline">
                <Link href={`/money/bank/reconcile?id=${account.id}`}>Reconcile</Link>
              </Button>
              <Button asChild>
                <Link href={`/money/bank/import?id=${account.id}`}>Import statement</Link>
              </Button>
            </>
          ) : undefined
        }
      />
      <FactRow>
        <FactCell label="Company" value={companies.find((c) => c.id === account.companyId)?.name ?? account.companyId} />
        <FactCell label="Book balance" value={amountText(balanceOf(account, journals.data?.items ?? [], chart), currency)} />
        <FactCell label="Reconciled to" value={reconciled ?? "Never"} />
      </FactRow>
      {refusal && (
        <p role="alert" className="text-sm text-destructive">
          {refusal}
        </p>
      )}
      <SegmentedControl aria-label="Account views" options={TABS} value={tab} onValueChange={setTab} />
      {tab === "needs" && (
        <NeedsYou
          rows={open}
          currency={currency}
          manage={manage}
          onAccept={(row) => void accept(row)}
          onMatch={(row) => setMatching({ line: row.line, preselected: [] })}
        />
      )}
      {tab === "matched" && <Matched rows={matched} currency={currency} manage={manage} onUndo={(line) => void undo(line)} />}
      {tab === "waiting" && (
        <>
          <FactRow className="max-w-xs">
            <FactCell label="Total not at the bank yet" value={amountText(waiting.reduce((s, e) => s + e.amountMinor, 0), currency)} />
          </FactRow>
          <DataTable
            caption="Not at the bank yet"
            data={waiting}
            emptyText="Every entry is on a statement."
            columns={[
              { id: "date", header: "Date", accessorFn: (e) => e.date },
              { id: "journal", header: "Journal", accessorFn: (e) => e.journal },
              { id: "memo", header: "What", accessorFn: (e) => e.memo },
              { id: "amount", header: "Amount", accessorFn: (e) => amountText(e.amountMinor, currency) },
            ]}
          />
        </>
      )}
      {tab === "lines" && (
        <DataTable
          caption="Statement lines"
          data={rows}
          emptyText="No statement lines yet."
          columns={[
            { id: "date", header: "Date", accessorFn: (l) => l.date },
            { id: "description", header: "Description", accessorFn: (l) => l.description },
            { id: "reference", header: "Reference", accessorFn: (l) => l.reference ?? "" },
            { id: "amount", header: "Amount", accessorFn: (l) => amountText(l.amountMinor, currency) },
          ]}
        />
      )}
      {matching && (
        <MatchDialog
          account={account}
          line={matching.line}
          entries={waiting}
          preselected={matching.preselected}
          currency={currency}
          onClose={() => setMatching(null)}
          onDone={async () => {
            setMatching(null);
            await done({ ok: true }, "The line is matched.");
          }}
        />
      )}
      {imports.length > 0 && (
        <DataTable
          caption="Imports"
          data={imports}
          columns={[
            { id: "dates", header: "Statement dates", accessorFn: (i) => `${i.from} to ${i.to}` },
            { id: "count", header: "Lines", accessorFn: (i) => i.count },
            ...(manage
              ? [
                  {
                    id: "actions",
                    header: "Actions",
                    cell: ({ row: { original: i } }: { row: { original: Import } }) => (
                      <Button size="sm" variant="outline" aria-label={`Remove this import, ${i.from} to ${i.to}`} onClick={() => setRemoving(i)}>
                        Remove this import
                      </Button>
                    ),
                  },
                ]
              : []),
          ]}
        />
      )}
      {past.length > 0 && (
        <DataTable
          caption="Past reconciliations"
          data={past}
          columns={[
            { id: "end", header: "End date", accessorFn: (r) => r.endDate },
            { id: "closing", header: "Closing balance", accessorFn: (r) => amountText(r.closingMinor, currency) },
            { id: "status", header: "Status", accessorFn: (r) => (r.status === "undone" ? "Undone" : "Finished") },
            { id: "who", header: "Who and when", accessorFn: (r) => r.who },
            ...(manage
              ? [
                  {
                    id: "actions",
                    header: "Actions",
                    // Only the latest finished one can be undone.
                    cell: ({ row: { original: r } }: { row: { original: Past } }) =>
                      r.status === "finished" && r.endDate === reconciled ? (
                        <Button size="sm" variant="outline" aria-label={`Undo reconciliation to ${r.endDate}`} onClick={() => setUndoing(r)}>
                          Undo
                        </Button>
                      ) : null,
                  },
                ]
              : []),
          ]}
        />
      )}
      <ConfirmDialog
        open={undoing !== null}
        onOpenChange={(open) => !open && setUndoing(null)}
        title="Undo this reconciliation?"
        description={`Its lines up to ${undoing?.endDate ?? ""} can then be changed again. The record stays, marked Undone.`}
        confirmLabel="Undo reconciliation"
        destructive
        onConfirm={undoFinish}
      />
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title="Remove this import?"
        description={`${removing?.count ?? 0} statement lines are taken out. The books do not change.`}
        confirmLabel="Remove lines"
        destructive
        onConfirm={remove}
      />
    </div>
  );
}
