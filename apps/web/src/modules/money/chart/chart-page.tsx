"use client";

import type { ChartAccount } from "@enzi/domain/finance/books";
import { accountProblem, isSystem, postedCodes, retireBlocker, type Account } from "@enzi/domain/finance/chart";
import { trialBalance } from "@enzi/domain/finance/journal";
import { Button, ConfirmDialog, DataTable, ErrorState, StatusPill, toast } from "@enzi/ui";
import { useMemo, useState } from "react";

import { useLogActivity } from "@/src/data/activity";
import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";

import { useMasters } from "../../buying/masters";
import { bookHooks, journalHooks } from "../data";
import { AccountDialog, SUBTYPE_LABELS, TYPE_LABELS, type AccountValues } from "./account-dialog";
import { accountHooks, useChart } from "./data";

const ALL = { pageSize: 10_000 } as const;

/** Headings first, each followed by its accounts. */
const inTreeOrder = (chart: readonly ChartAccount[]): ChartAccount[] =>
  chart.filter((a) => !a.parentCode).flatMap((a) => [a, ...chart.filter((c) => c.parentCode === a.code)]);

export function ChartPage() {
  const { chart, records, isPending, isError } = useChart();
  const data = useMemo(() => inTreeOrder(chart).map((a) => ({ ...a, id: a.code })), [chart]);
  const { company } = useMasters();
  const books = bookHooks.useList(ALL);
  const journals = journalHooks.useList(ALL);
  const { user, can } = useSession();
  const log = useLogActivity();
  const create = accountHooks.useCreate();
  const update = accountHooks.useUpdate();
  const [editing, setEditing] = useState<Account | "new" | null>(null);
  const [retiring, setRetiring] = useState<Account | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const manage = can("money.post");
  const posted = postedCodes(journals.data?.items ?? []);
  const recordOf = (code: string) => records.find((r) => r.code === code);
  const record = (id: string, text: string) => log({ recordType: "money-account", recordId: id, by: user.name, text });

  const save = async (values: AccountValues) => {
    const label = `${values.code} ${values.name}`;
    if (editing === "new" || editing === null) {
      const row = await create.mutateAsync({ ...values, status: "active" });
      await record(row.id, `Added account ${label}`);
    } else {
      await update.mutateAsync({ id: editing.id, patch: values });
      await record(editing.id, `Edited account ${label}`);
    }
    toast(`${label} is saved.`);
    setEditing(null);
  };

  const closingIn = (code: string) =>
    (books.data?.items ?? [])
      .filter((b) => b.status === "active")
      .map((b) => ({
        companyId: b.companyId,
        companyName: company(b.companyId)?.name,
        currency: b.currency,
        closing: trialBalance(journals.data?.items ?? [], { companyId: b.companyId, from: "0001-01-01", to: "9999-12-31" }, chart).find((r) => r.code === code)?.closing ?? 0,
      }));

  const confirmRetire = async () => {
    if (!retiring) return;
    const blocker = retireBlocker(retiring, records, closingIn(retiring.code));
    if (blocker) setRefusal(blocker);
    else {
      setRefusal(null);
      await update.mutateAsync({ id: retiring.id, patch: { status: "retired" } });
      await record(retiring.id, `Retired account ${retiring.code} ${retiring.name}`);
    }
    setRetiring(null);
  };

  const bringBack = async (r: Account) => {
    const problem = accountProblem({ ...r, status: "active" }, r, records, posted);
    if (problem) {
      setRefusal(problem);
      return;
    }
    setRefusal(null);
    await update.mutateAsync({ id: r.id, patch: { status: "active" } });
    await record(r.id, `Brought back account ${r.code} ${r.name}`);
  };

  if (isError) return <ErrorState message="The chart of accounts could not be loaded." />;

  return (
    <>
      <PageHeader
        eyebrow="Money"
        title="Chart of accounts"
        subtitle="The accounts every journal posts to. Both books share one chart."
        back={{ label: "Books", href: "/money/books" }}
        actions={manage ? <Button onClick={() => setEditing("new")}>Add account</Button> : undefined}
      />
      {!manage && <p className="mt-4 text-sm text-muted-foreground">You can view this but not change it.</p>}
      {refusal && <p role="alert" className="mt-4 text-sm text-destructive">{refusal}</p>}
      <div className="mt-6">
        <DataTable
          caption="Chart of accounts"
          searchable
          loading={isPending}
          data={data}
          emptyText="No accounts."
          columns={[
            { id: "code", header: "Code", accessorFn: (a) => a.code },
            {
              id: "name",
              header: "Name",
              accessorFn: (a) => a.name,
              cell: ({ row: { original: a } }) => (
                <span className={`flex items-center gap-2 ${a.parentCode ? "pl-6" : ""} ${chart.some((c) => c.parentCode === a.code) ? "font-semibold" : ""}`}>
                  {a.name}
                  {isSystem(a.code) && <StatusPill tone="neutral">System</StatusPill>}
                </span>
              ),
            },
            { id: "type", header: "Type", accessorFn: (a) => TYPE_LABELS[a.type] },
            { id: "subType", header: "Sub-type", accessorFn: (a) => SUBTYPE_LABELS[a.subType] },
            { id: "heading", header: "Heading", accessorFn: (a) => { const h = chart.find((c) => c.code === a.parentCode); return h ? `${h.code} ${h.name}` : ""; } },
            {
              id: "status",
              header: "Status",
              accessorFn: (a) => (a.status === "retired" ? "Retired" : "Active"),
              cell: ({ row: { original: a } }) =>
                a.status === "retired" ? <StatusPill tone="neutral">Retired</StatusPill> : <StatusPill tone="green">Active</StatusPill>,
            },
            ...(manage
              ? [
                  {
                    id: "actions",
                    header: "Actions",
                    cell: ({ row: { original: a } }: { row: { original: ChartAccount } }) => {
                      const r = recordOf(a.code);
                      if (!r) return null;
                      const label = `${a.code} ${a.name}`;
                      return (
                        <div className="flex gap-2">
                          <Button size="sm" variant="outline" aria-label={`Edit ${label}`} onClick={() => setEditing(r)}>Edit</Button>
                          {a.status === "retired" ? (
                            <Button size="sm" variant="outline" aria-label={`Bring back ${label}`} onClick={() => void bringBack(r)}>Bring back</Button>
                          ) : (
                            <Button size="sm" variant="outline" aria-label={`Retire ${label}`} onClick={() => { setRefusal(null); setRetiring(r); }}>Retire</Button>
                          )}
                        </div>
                      );
                    },
                  },
                ]
              : []),
          ]}
        />
      </div>
      {editing && (
        <AccountDialog
          existing={editing === "new" ? undefined : editing}
          records={records}
          posted={posted}
          onSave={save}
          onClose={() => setEditing(null)}
        />
      )}
      <ConfirmDialog
        open={retiring !== null}
        onOpenChange={(open) => !open && setRetiring(null)}
        title={`Retire ${retiring ? `${retiring.code} ${retiring.name}` : ""}?`}
        description="It leaves the pickers for new journals. Reports still show it, and you can bring it back."
        confirmLabel="Retire"
        destructive
        onConfirm={confirmRetire}
      />
    </>
  );
}
