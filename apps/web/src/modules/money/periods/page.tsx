"use client";

import type { Period } from "@enzi/domain/finance/calendar";
import { Button, DataTable, ErrorState, StatusPill, formatDate } from "@enzi/ui";
import Link from "next/link";

import { useSession } from "@/src/data/session";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";

import { useMasters } from "../../buying/masters";
import { periodHooks } from "../data";
import { ReopenDialog } from "./close-dialog";
import { LocksSection } from "./locks-section";

const BOOKS = ["co-sg", "co-in"] as const;
const FY = 2026;

/** Money › Periods: each book's months for the fiscal year, with who closed them and who reopened them. */
export function Periods() {
  const { can, users } = useSession();
  const who = (id: string) => users.find((u) => u.id === id)?.name ?? id;
  const { company } = useMasters();
  const q = periodHooks.useList({ pageSize: 10_000 });
  if (q.isError) return <ErrorState message="The periods could not be loaded." onRetry={() => void q.refetch()} />;
  const items = q.data?.items ?? [];

  return (
    <>
      <PageHeader
        eyebrow="Money"
        title="Periods"
        subtitle="Close a month once everything in it is posted. Months close in order."
        actions={
          <Button asChild variant="outline">
            <Link href="/money/fx">Exchange rates</Link>
          </Button>
        }
      />
      <div className="mt-6 flex flex-col gap-6">
        {BOOKS.map((id) => {
          const rows = items.filter((p) => p.companyId === id && p.fiscalYear === FY).sort((a, b) => a.start.localeCompare(b.start));
          const name = company(id)?.name ?? id;
          return (
            <section key={id} aria-label={`${name} periods`} className="flex flex-col gap-2">
              <h2 className="text-lg font-bold">
                {name} FY {FY}-{String((FY + 1) % 100).padStart(2, "0")}
              </h2>
              <DataTable<Period>
                caption={`${name} periods`}
                data={rows}
                emptyText="No periods."
                columns={[
                  { id: "period", header: "Period", accessorFn: (p) => p.id },
                  { id: "dates", header: "Dates", accessorFn: (p) => `${p.start} to ${p.end}` },
                  {
                    id: "status",
                    header: "Status",
                    accessorFn: (p) => p.status,
                    cell: ({ row: { original: p } }) => <StatusPill tone={p.status === "closed" ? "neutral" : "green"}>{p.status === "closed" ? "Closed" : "Open"}</StatusPill>,
                  },
                  {
                    id: "closed",
                    header: "Closed by",
                    accessorFn: (p) => (p.status === "closed" && p.closedBy ? `${who(p.closedBy)}, ${formatDate(p.closedAt ?? "")}` : ""),
                  },
                  {
                    id: "history",
                    header: "Reopened",
                    accessorFn: (p) => p.reopens.map((r) => `${who(r.by)}, ${formatDate(r.at)}: ${r.reason}`).join("; "),
                    cell: ({ row: { original: p } }) =>
                      p.reopens.length === 0 ? null : (
                        <ul className="text-xs">
                          {p.reopens.map((r) => (
                            <li key={r.at}>
                              {who(r.by)}, {formatDate(r.at)}: {r.reason}
                            </li>
                          ))}
                        </ul>
                      ),
                  },
                  {
                    id: "actions",
                    header: "Actions",
                    enableSorting: false,
                    cell: ({ row: { original: p } }) =>
                      p.status === "open" ? can("period.close") && (
                          <Button asChild size="sm" variant="outline">
                            <Link href={recordHref("periods", p.id)}>Checklist</Link>
                          </Button>
                        ) : can("period.reopen") && <ReopenDialog period={p} />,
                  },
                ]}
              />
            </section>
          );
        })}
        <LocksSection companyIds={BOOKS} />
      </div>
    </>
  );
}
