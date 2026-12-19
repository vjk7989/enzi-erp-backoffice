"use client";

import { SETTING_KEYS, type BookSetting, type SettingKey } from "@enzi/domain/finance/books";
import { Button, Card, CardContent, CardHeader, CardTitle, DataTable, DetailPanel, EmptyState, Skeleton, StatusPill } from "@enzi/ui";
import Link from "next/link";

import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";

import { useMasters } from "../../buying/masters";
import { SUBTYPE_LABELS, TYPE_LABELS } from "../chart/account-dialog";
import { useChart } from "../chart/data";
import { bookHooks } from "../data";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SETTING_LABELS: Record<SettingKey, string> = {
  transferMarkupPct: "Transfer markup %",
  importIgstRecoverable: "Import IGST recoverable",
};
const shown = (v: BookSetting["value"]) => (typeof v === "boolean" ? (v ? "Yes" : "No") : String(v));

export function BookDetail({ id }: { id: string }) {
  const { company } = useMasters();
  const { chart } = useChart();
  const { can } = useSession();
  const q = bookHooks.useOne(id);
  if (q.isPending) return <Skeleton className="h-40 w-full" />;
  const book = q.data;
  if (!book) {
    return (
      <EmptyState
        title="We could not find that book."
        description="It may have been removed when the demo data was reset."
        action={
          <Button asChild variant="outline">
            <Link href="/money/books">Back to books</Link>
          </Button>
        }
      />
    );
  }
  return (
    <>
      <PageHeader
        eyebrow="Money"
        title={company(book.companyId)?.name ?? book.name}
        subtitle={book.status === "active" ? "This book is live." : "Third country — not set up. Nothing can be posted to it."}
      />
      <div className="mt-6 flex flex-col gap-6">
        <DetailPanel
          title="Book"
          items={[
            { label: "Company", value: company(book.companyId)?.name ?? book.name },
            { label: "Currency", value: book.currency },
            { label: "Fiscal year starts", value: MONTHS[book.fiscalStartMonth - 1] },
          ]}
        />
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Settings</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <DataTable
              caption="Book settings"
              data={SETTING_KEYS.map((key) => ({ key, setting: book.settings.find((s) => s.key === key) }))}
              emptyText="No settings."
              columns={[
                { id: "setting", header: "Setting", accessorFn: (r) => SETTING_LABELS[r.key] },
                { id: "value", header: "Value", accessorFn: (r) => (r.setting ? shown(r.setting.value) : "Not set") },
                {
                  id: "status",
                  header: "Status",
                  accessorFn: (r) => r.setting?.status ?? "",
                  cell: ({ row: { original: r } }) =>
                    !r.setting ? null : r.setting.status === "confirmed" ? (
                      <StatusPill tone="green">Confirmed</StatusPill>
                    ) : (
                      <StatusPill tone="amber">Placeholder</StatusPill>
                    ),
                },
              ]}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center justify-between gap-2">
              <h2>Chart of accounts</h2>
              <span className="flex items-center gap-2">
                <Button asChild size="sm" variant="outline">
                  <Link href={`/money/books/opening?id=${book.companyId}`}>Opening balances</Link>
                </Button>
                {can("money.post") && (
                  <Button asChild size="sm" variant="outline">
                    <Link href="/money/books/chart">Edit chart</Link>
                  </Button>
                )}
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <DataTable
              caption="Chart of accounts"
              data={chart}
              emptyText="No accounts."
              columns={[
                { id: "code", header: "Code", accessorFn: (a) => a.code },
                { id: "name", header: "Name", accessorFn: (a) => a.name },
                { id: "type", header: "Type", accessorFn: (a) => TYPE_LABELS[a.type] },
                { id: "subType", header: "Sub-type", accessorFn: (a) => SUBTYPE_LABELS[a.subType] },
                { id: "normal", header: "Normal side", accessorFn: (a) => a.normal },
                { id: "status", header: "Status", accessorFn: (a) => (a.status === "retired" ? "Retired" : "Active") },
              ]}
            />
          </CardContent>
        </Card>
      </div>
    </>
  );
}
