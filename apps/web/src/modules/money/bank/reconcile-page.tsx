"use client";

import { isRealDate, localToday } from "@enzi/domain/dates";
import type { BankAccount } from "@enzi/domain/finance/bank-account";
import type { BankEntry } from "@enzi/domain/finance/bank-match";
import { finishProblems, reconcileFigures } from "@enzi/domain/finance/bank-reconcile";
import { amountText } from "@enzi/domain/finance/chart";
import { toMinor } from "@enzi/domain/finance/money";
import { DataTable, FactCell, FactRow, Field, Input, Skeleton, toast } from "@enzi/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { useSession } from "@/src/data/session";
import { FormScreen } from "@/src/shell/form-screen";
import { RecordGate } from "@/src/shell/record-gate";

import { bookHooks, journalHooks } from "../data";
import { bankHooks } from "./data";
import { lineHooks } from "./lines";
import { finishReconciliation, reconHooks } from "./reconcile";

const ALL = { pageSize: 10_000 } as const;
const back = { label: "Money · Bank and cash", href: "/money/bank" };

/** Money › Bank and cash › account › Reconcile. */
export function ReconcilePage({ id }: { id: string }) {
  const { can } = useSession();
  const q = bankHooks.useOne(id);
  return (
    <RecordGate
      allowed={can("money.post")}
      id={id}
      isPending={q.isPending}
      record={q.data}
      noun="bank account"
      back={back}
      readOnlyText="Only finance or the founder can reconcile."
    >
      {(account) => <Fields account={account!} />}
    </RecordGate>
  );
}

/** "8,14,098.20" or "-250" as a number, else undefined. */
const typedAmount = (text: string) => {
  const plain = text.trim().replaceAll(",", "");
  return /^-?\d{1,12}(\.\d{1,2})?$/.test(plain) ? Number(plain) : undefined;
};

function Fields({ account }: { account: BankAccount }) {
  const { user } = useSession();
  const router = useRouter();
  const qc = useQueryClient();
  const journals = journalHooks.useList(ALL);
  const books = bookHooks.useList(ALL);
  const lines = lineHooks.useList({ filters: { accountId: account.id }, pageSize: 100_000 });
  const recs = reconHooks.useList({ filters: { accountId: account.id }, ...ALL });
  const [endDate, setEndDate] = useState("");
  const [closing, setClosing] = useState("");
  const [pending, setPending] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const currency = books.data?.items.find((b) => b.companyId === account.companyId)?.currency;
  const view = `/money/bank/view?id=${account.id}`;

  const amount = typedAmount(closing);
  const closingMinor = amount === undefined ? undefined : toMinor(amount, currency ?? "INR");
  const dated = isRealDate(endDate);
  const figuresFor = (closingFigure: number) =>
    reconcileFigures(account, journals.data?.items ?? [], lines.data?.items ?? [], { endDate, closingMinor: closingFigure });
  const figures = dated ? figuresFor(closingMinor ?? 0) : undefined;
  // The two lists do not depend on the closing balance; kept stable so that typing it does not reset their pages.
  const listed = useMemo(
    () => (isRealDate(endDate) ? reconcileFigures(account, journals.data?.items ?? [], lines.data?.items ?? [], { endDate, closingMinor: 0 }) : undefined),
    [account, endDate, journals.data, lines.data],
  );

  if (journals.isPending || books.isPending || lines.isPending || recs.isPending) return <Skeleton className="h-64 w-full" aria-busy />;

  const problems = [
    ...(figures
      ? finishProblems(
          account,
          journals.data?.items ?? [],
          lines.data?.items ?? [],
          recs.data?.items ?? [],
          // With no closing balance yet, the cleared figure stands in, so that only the other reasons are listed.
          { endDate, closingMinor: closingMinor ?? figures.clearedMinor },
          { today: localToday() },
        )
      : ["Choose the statement end date."]),
    ...(closingMinor === undefined ? ["Enter the closing balance."] : []),
  ];
  const money = (minor: number) => amountText(minor, currency);
  const typed = closingMinor !== undefined;

  const submit = async () => {
    if (problems.length > 0 || closingMinor === undefined) return;
    setPending(true);
    try {
      const res = await finishReconciliation(account.id, { endDate, closingMinor }, { user, at: new Date().toISOString() });
      if (!res.ok) return setRefusal(res.error);
      await qc.invalidateQueries({ queryKey: ["bank-reconciliations"] });
      toast(`Reconciled to ${endDate}.`);
      router.push(view);
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <FormScreen
        eyebrow="Money"
        title={`Reconcile: ${account.name}`}
        subtitle="Type the end date and closing balance from the bank statement."
        back={{ label: account.name, href: view }}
        onSubmit={submit}
        pending={pending || problems.length > 0}
        submitLabel="Finish"
        cancelHref={view}
      >
        <Field label="Statement end date" htmlFor="rc-date">
          <Input
            id="rc-date"
            type="date"
            value={endDate}
            onChange={(e) => {
              setEndDate(e.target.value);
              setRefusal(null);
            }}
          />
        </Field>
        <Field label="Closing balance" htmlFor="rc-closing" hint="Put a minus sign before an overdrawn balance.">
          <Input
            id="rc-closing"
            inputMode="decimal"
            value={closing}
            onChange={(e) => {
              setClosing(e.target.value);
              setRefusal(null);
            }}
          />
        </Field>
        <FactRow>
          <FactCell label="Starting balance" value={figures ? money(figures.startingMinor) : "—"} />
          <FactCell label="Cleared balance" value={figures ? money(figures.clearedMinor) : "—"} />
          <FactCell label="Difference" value={figures && typed ? money(figures.differenceMinor) : "—"} />
          <FactCell label="Book balance" value={figures && typed ? money(figures.bookMinor) : "—"} />
        </FactRow>
        {problems.length > 0 && (
          <ul aria-label="Why it cannot be finished" className="text-sm text-muted-foreground">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        )}
        {refusal && (
          <p role="alert" className="text-sm text-destructive">
            {refusal}
          </p>
        )}
      </FormScreen>
      {listed && (
        <>
          <p className="text-sm text-muted-foreground">
            Book balance = closing balance + entries not at the bank yet − later-dated entries the bank already shows.
          </p>
          <Entries caption="Entries not at the bank yet" empty="Every entry up to the end date is on the statement." rows={listed.notAtBank} money={money} />
          <Entries caption="Later-dated entries the bank already shows" empty="The bank shows no later-dated entry." rows={listed.bankAhead} money={money} />
        </>
      )}
    </div>
  );
}

function Entries({ caption, empty, rows, money }: { caption: string; empty: string; rows: BankEntry[]; money: (minor: number) => string }) {
  return (
    <>
      <FactRow className="max-w-xs">
        <FactCell label={`Total: ${caption.toLowerCase()}`} value={money(rows.reduce((s, e) => s + e.amountMinor, 0))} />
      </FactRow>
      <DataTable
        caption={caption}
        data={rows}
        emptyText={empty}
        columns={[
          { id: "date", header: "Date", accessorFn: (e) => e.date },
          { id: "journal", header: "Journal", accessorFn: (e) => e.journal },
          { id: "memo", header: "What", accessorFn: (e) => e.memo },
          { id: "amount", header: "Amount", accessorFn: (e) => money(e.amountMinor) },
        ]}
      />
    </>
  );
}
