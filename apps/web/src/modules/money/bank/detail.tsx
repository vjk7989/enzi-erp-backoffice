"use client";

import { amountText } from "@enzi/domain/finance/chart";
import { Button, ConfirmDialog, DataTable, FactCell, FactRow, Skeleton, toast } from "@enzi/ui";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useMemo, useState } from "react";

import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";
import { gateFor } from "@/src/shell/record-gate";

import { useMasters } from "../../buying/masters";
import { useChart } from "../chart/data";
import { bookHooks, journalHooks } from "../data";
import { balanceOf, bankHooks } from "./data";
import { lineHooks, removeImport } from "./lines";

const back = { label: "Money · Bank and cash", href: "/money/bank" };
const ALL = { pageSize: 10_000 } as const;

type Import = { id: string; count: number; from: string; to: string };

/** One bank or cash account: its balance in the books and its imported statement lines. */
export function BankDetail({ id }: { id: string }) {
  const { user, can } = useSession();
  const qc = useQueryClient();
  const q = bankHooks.useOne(id);
  const lines = lineHooks.useList({ filters: { accountId: id }, pageSize: 100_000 });
  const journals = journalHooks.useList(ALL);
  const books = bookHooks.useList(ALL);
  const { chart, isPending: chartPending } = useChart();
  const { companies } = useMasters();
  const [removing, setRemoving] = useState<Import | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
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

  const gate = gateFor({ id, isPending: q.isPending, record: q.data, noun: "bank account", back });
  if (gate || !q.data) return gate;
  if (lines.isPending || journals.isPending || books.isPending || chartPending) return <Skeleton className="h-64 w-full" aria-busy />;
  const account = q.data;
  const currency = books.data?.items.find((b) => b.companyId === account.companyId)?.currency;

  const remove = async () => {
    if (!removing) return;
    const res = await removeImport(account.id, removing.id, { user, at: new Date().toISOString() });
    setRemoving(null);
    setRefusal(res.ok ? null : res.error);
    await qc.invalidateQueries({ queryKey: ["bank-lines"] });
    if (res.ok) toast("The import is removed.");
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Money"
        title={account.name}
        back={back}
        actions={
          manage ? (
            <Button asChild>
              <Link href={`/money/bank/import?id=${account.id}`}>Import statement</Link>
            </Button>
          ) : undefined
        }
      />
      <FactRow>
        <FactCell label="Company" value={companies.find((c) => c.id === account.companyId)?.name ?? account.companyId} />
        <FactCell label="Book balance" value={amountText(balanceOf(account, journals.data?.items ?? [], chart), currency)} />
        <FactCell label="Reconciled to" value="Never" />
      </FactRow>
      {refusal && (
        <p role="alert" className="text-sm text-destructive">
          {refusal}
        </p>
      )}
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
