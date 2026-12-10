"use client";

import { TEMPLATE_STATUSES, type PoTemplate } from "@enzi/domain/procurement/po-template";
import { Button, DataTable, FilterChips, formatDateTime } from "@enzi/ui";
import Link from "next/link";
import { useState, type ComponentProps } from "react";
import { useSession } from "@/src/data/session";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { useMasters } from "../masters";
import { canManageTemplates } from "./access";
import { templateHooks } from "./data";
import { TEMPLATE_STATUS, TemplateStatusPill } from "./status-pill";

const CHIPS = [{ value: "all", label: "All" }, ...TEMPLATE_STATUSES.map((s) => ({ value: s, label: TEMPLATE_STATUS[s].text }))];

export function TemplatesList() {
  const { user } = useSession();
  const m = useMasters();
  const { data, isPending } = templateHooks.useList({ pageSize: 10_000 });
  const [chip, setChip] = useState("all");

  const all = data?.items ?? [];
  const shown = all.filter((t) => chip === "all" || t.status === chip);

  const columns: ComponentProps<typeof DataTable<PoTemplate>>["columns"] = [
    {
      accessorKey: "name",
      header: "Template",
      cell: ({ row }) => (
        <Link href={recordHref("templates", row.original.id)} className="font-semibold text-primary-text underline">
          {row.original.name}
        </Link>
      ),
    },
    { id: "supplier", header: "Supplier", accessorFn: (t) => (t.supplierId ? m.supplierName(t.supplierId) : "Any supplier") },
    { id: "lines", header: "Lines", accessorFn: (t) => t.lines.length, meta: { numeric: true } },
    { accessorKey: "currency", header: "Currency" },
    { id: "updated", header: "Last change", accessorFn: (t) => (t.history[0] ? formatDateTime(t.history[0].at) : "") },
    { id: "status", header: "Status", accessorFn: (t) => TEMPLATE_STATUS[t.status].text, cell: ({ row }) => <TemplateStatusPill status={row.original.status} /> },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Buying"
        title="PO templates"
        subtitle="Orders we place again and again. An approved template starts a purchase order with the lines already filled in."
        actions={
          canManageTemplates(user) && (
            <Button asChild>
              <Link href="/buying/templates/new">New template</Link>
            </Button>
          )
        }
      />
      <FilterChips aria-label="Template status" options={CHIPS} value={chip} onValueChange={setChip} />
      <DataTable
        data={shown}
        columns={columns}
        caption={`${shown.length} of ${all.length} templates`}
        searchable
        loading={isPending || m.loading}
        emptyText="No template in this group."
      />
    </div>
  );
}
