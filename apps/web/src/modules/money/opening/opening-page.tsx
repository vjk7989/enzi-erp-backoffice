"use client";

import { amountText } from "@enzi/domain/finance/chart";
import { toMinor } from "@enzi/domain/finance/money";
import type { OpeningRow } from "@enzi/domain/finance/opening";
import { Button, DataTable, EmptyState, ErrorState, Input, Skeleton, toast } from "@enzi/ui";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";
import { recordHref } from "@/src/shell/links";

import { useMasters } from "../../buying/masters";
import { useActor } from "../../buying/requisitions/ctx";
import { TYPE_LABELS } from "../chart/account-dialog";
import { postOpening, useOpening } from "./data";

const NO_GO_LIVE = "This book has no open period, so opening balances have no date.";
const AMOUNT = /^\d+(\.\d{1,2})?$/;
const longDate = (d: string) => `${Number(d.slice(8, 10))} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
/** One sentence per list item: every problem sentence ends with a full stop. */
const sentences = (text: string) => text.split(/(?<=\.) /);

export function OpeningBalancesPage({ companyId }: { companyId: string }) {
  const { company } = useMasters();
  const { can } = useSession();
  const { ctx } = useActor();
  const qc = useQueryClient();
  const { book, date, accounts, posted, isPending, isError } = useOpening(companyId);
  const [amounts, setAmounts] = useState<Record<string, { debit: string; credit: string }>>({});
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  if (isPending) return <Skeleton className="h-40 w-full" />;
  if (isError) return <ErrorState message="The opening balances could not be loaded." />;
  if (!book) return <EmptyState title="We could not find that book." description="It may have been removed when the demo data was reset." />;

  const ccy = book.currency;
  const name = company(companyId)?.name ?? book.name;
  const back = { label: "Back to book", href: `/money/books/view?id=${companyId}` };
  const header = (subtitle: string) => <PageHeader eyebrow="Money · Books" title="Opening balances" subtitle={subtitle} back={back} />;
  const labelOf = (code: string) => {
    const a = accounts.find((x) => x.code === code);
    return a ? `${a.code} ${a.name}` : code;
  };

  if (posted) {
    return (
      <>
        {header(`${name} · ${ccy} · dated ${longDate(posted.date)}, the first day of the books.`)}
        <div className="mt-6 flex flex-col gap-4">
          <p>
            Posted as{" "}
            <Link className="font-medium text-primary-text underline" href={recordHref("journals", posted.number)}>
              {posted.number}
            </Link>{" "}
            on {longDate(posted.date)}.
          </p>
          <DataTable
            caption="Posted opening balances"
            data={posted.lines}
            emptyText="No lines."
            columns={[
              { id: "account", header: "Account", accessorFn: (l) => labelOf(l.account) },
              { id: "debit", header: "Debit", accessorFn: (l) => (l.debit > 0 ? amountText(l.debit, ccy) : "") },
              { id: "credit", header: "Credit", accessorFn: (l) => (l.credit > 0 ? amountText(l.credit, ccy) : "") },
            ]}
          />
          <p className="text-sm text-muted-foreground">To change them, reverse that journal, then enter them again.</p>
        </div>
      </>
    );
  }

  if (date === undefined) {
    return (
      <>
        {header(`${name} · ${ccy}`)}
        <p className="mt-6">{NO_GO_LIVE}</p>
      </>
    );
  }
  const subtitle = `${name} · ${ccy} · dated ${longDate(date)}, the first day of the books.`;
  if (!can("money.post")) {
    return (
      <>
        {header(subtitle)}
        <p className="mt-6">Only finance or the founder can post opening balances.</p>
      </>
    );
  }

  const minor = (text: string) => {
    if (!AMOUNT.test(text.trim())) return 0;
    try {
      return toMinor(Number(text.trim()), ccy);
    } catch {
      return 0;
    }
  };
  const debits = accounts.reduce((s, a) => s + minor(amounts[a.code]?.debit ?? ""), 0);
  const credits = accounts.reduce((s, a) => s + minor(amounts[a.code]?.credit ?? ""), 0);
  const set = (code: string, side: "debit" | "credit", value: string) =>
    setAmounts((m) => ({ ...m, [code]: { ...(m[code] ?? { debit: "", credit: "" }), [side]: value } }));

  const post = async () => {
    setBusy(true);
    const rows: OpeningRow[] = accounts.map((a) => ({ account: a.code, debit: amounts[a.code]?.debit ?? "", credit: amounts[a.code]?.credit ?? "" }));
    const res = await postOpening(companyId, rows, ctx());
    setBusy(false);
    if (res.ok) {
      setProblems([]);
      await qc.invalidateQueries();
      toast(`Opening balances posted as ${res.number}.`);
    } else setProblems(sentences(res.error));
  };

  return (
    <>
      {header(subtitle)}
      <div className="mt-6 flex flex-col gap-4">
        <DataTable
          caption="Opening balances"
          data={accounts}
          emptyText="No accounts."
          columns={[
            { id: "account", header: "Account", accessorFn: (a) => `${a.code} ${a.name}` },
            { id: "type", header: "Type", accessorFn: (a) => TYPE_LABELS[a.type] },
            {
              id: "debit",
              header: "Debit",
              enableSorting: false,
              cell: ({ row: { original: a } }) => (
                <Input id={`ob-dr-${a.code}`} inputMode="decimal" aria-label={`Debit ${a.code} ${a.name}`} value={amounts[a.code]?.debit ?? ""} onChange={(e) => set(a.code, "debit", e.target.value)} />
              ),
            },
            {
              id: "credit",
              header: "Credit",
              enableSorting: false,
              cell: ({ row: { original: a } }) => (
                <Input id={`ob-cr-${a.code}`} inputMode="decimal" aria-label={`Credit ${a.code} ${a.name}`} value={amounts[a.code]?.credit ?? ""} onChange={(e) => set(a.code, "credit", e.target.value)} />
              ),
            },
          ]}
        />
        <div role="group" aria-label="Opening totals" aria-live="polite" className="flex gap-6 font-medium">
          <p>Total debits {amountText(debits, ccy)}</p>
          <p>Total credits {amountText(credits, ccy)}</p>
          <p>Difference {amountText(Math.abs(debits - credits), ccy)}</p>
        </div>
        {problems.length > 0 && (
          <ul role="alert" aria-label="Opening balance problems" className="list-disc pl-5 text-sm text-destructive">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        )}
        <div>
          <Button onClick={post} disabled={busy}>
            Post opening balances
          </Button>
        </div>
      </div>
    </>
  );
}
