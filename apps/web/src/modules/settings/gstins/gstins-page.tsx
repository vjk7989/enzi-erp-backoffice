"use client";

import { can } from "@enzi/domain/access";
import { STATE_NAMES, type GstinRecord, type GstRegistration } from "@enzi/domain/sales/gst";
import { GST_ACCOUNTS } from "@enzi/domain/finance/gst-accounts";
import { Badge, Button, Card, DataTable } from "@enzi/ui";
import { useState, type ComponentProps } from "react";

import { useSession } from "@/src/data/session";
import { companyHooks, useMasters } from "@/src/modules/buying/masters";
import { useChart } from "@/src/modules/money/chart/data";
import { PageHeader } from "@/src/shell/page-header";

import { useGstRegistrations } from "./data";
import { GstinDialog } from "./gstin-dialog";

type Columns = ComponentProps<typeof DataTable<GstRegistration>>["columns"];

export function GstinsPage() {
  const { user } = useSession();
  const manage = can(user, "money.post");
  const { registrations, records } = useGstRegistrations();
  const { chart } = useChart();
  const { locations } = useMasters();
  const company = companyHooks.useList({ pageSize: 100 }).data?.items.find((c) => c.country === "India");
  const [editing, setEditing] = useState<GstinRecord | "new" | null>(null);

  const siteNames = (r: GstRegistration) => r.locationIds.map((id) => locations.find((l) => l.id === id)?.name ?? id).join(", ") || "No sites yet";
  const columns: Columns = [
    {
      accessorKey: "gstin",
      header: "GSTIN",
      cell: ({ row: { original: r } }) => (
        <span className="flex items-center gap-2">
          <span className="font-mono">{r.gstin}</span>
          {r.demo && <Badge>Demo</Badge>}
        </span>
      ),
    },
    { id: "state", header: "State", accessorFn: (r) => `${STATE_NAMES[r.state]} (${r.stateCode})` },
    { accessorKey: "legalName", header: "Legal name" },
    { id: "sites", header: "Sites", accessorFn: siteNames },
    ...(manage
      ? [
          {
            id: "edit",
            header: "",
            cell: ({ row: { original: r } }: { row: { original: GstRegistration } }) => (
              <Button variant="outline" onClick={() => setEditing(records.find((x) => x.gstin === r.gstin) ?? null)}>
                Edit {r.gstin}
              </Button>
            ),
          },
        ]
      : []),
  ] as Columns;

  const companyName = company?.name ?? "ENZI India";
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Settings"
        title="GSTINs"
        subtitle={`${companyName}'s GST registrations, one per state. Each site uses the GSTIN of its state.`}
        back={{ label: "Settings", href: "/settings" }}
        actions={manage && <Button onClick={() => setEditing("new")}>Add GSTIN</Button>}
      />
      {!manage && <p className="text-sm text-muted-foreground">Only finance and the founder can change company details and GSTINs.</p>}
      <DataTable
        data={registrations.map((r) => ({ ...r, id: r.gstin }))}
        columns={columns}
        caption="GSTINs"
        emptyText={`No GSTINs yet. Add one for each state where ${companyName} has a store, warehouse or office.`}
      />
      <Card className="flex flex-col gap-3 p-4">
        <h2 className="font-display text-base font-semibold">GST accounts</h2>
        <p className="text-sm text-muted-foreground">Every GSTIN of {companyName} posts to these accounts of the chart. They are set by the system and cannot be picked.</p>
        <ul className="m-0 flex list-none flex-col gap-1 p-0 text-sm">
          {GST_ACCOUNTS.map((a) => (
            <li key={a.key}>
              {a.label}: {a.code} {chart.find((c) => c.code === a.code)?.name ?? ""}
            </li>
          ))}
        </ul>
      </Card>
      {editing && (
        <GstinDialog
          record={editing === "new" ? undefined : editing}
          others={records}
          companyName={companyName}
          legalName={company?.legalName ?? ""}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
