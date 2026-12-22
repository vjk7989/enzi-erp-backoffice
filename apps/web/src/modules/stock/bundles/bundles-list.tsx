"use client";

import { bundleMoney, bundleMrp, type Bundle } from "@enzi/domain/product/bundle";
import { Button, SelectFilter, StatusPill, statusTone, type DataTable } from "@enzi/ui";
import Link from "next/link";
import { useState, type ComponentProps } from "react";
import { useSession } from "@/src/data/session";
import { ListScreen } from "@/src/shell/list-screen";
import { canManageStyles } from "../styles/access";
import { ALL, stylesHooks } from "../styles/data";
import { bundleHooks, bundleHref } from "./data";

const STATUS_LABELS: Record<Bundle["status"], string> = { active: "Active", discontinued: "Discontinued" };

export function BundlesList() {
  const { user } = useSession();
  const { data, isPending } = bundleHooks.useList(ALL);
  const styles = stylesHooks.useList(ALL).data?.items ?? [];
  const [status, setStatus] = useState("all");
  const all = data?.items ?? [];
  const shown = all.filter((b) => status === "all" || b.status === status);

  const columns: ComponentProps<typeof DataTable<Bundle>>["columns"] = [
    {
      accessorKey: "code",
      header: "Code",
      cell: ({ row }) => (
        <Link href={bundleHref(row.original.id)} className="font-mono text-[13px] font-semibold text-primary-text underline">
          {row.original.code}
        </Link>
      ),
    },
    { accessorKey: "name", header: "Name" },
    { id: "items", header: "Items", meta: { numeric: true }, accessorFn: (b) => b.skuIds.length },
    { accessorKey: "price", header: "Price", meta: { numeric: true }, cell: ({ getValue }) => bundleMoney(getValue<number>()) },
    {
      id: "mrp",
      header: "MRP of items",
      meta: { numeric: true },
      accessorFn: (b) => bundleMrp(b.skuIds, styles),
      cell: ({ getValue }) => bundleMoney(getValue<number>()),
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row: { original: b } }) => <StatusPill tone={statusTone(b.status)}>{STATUS_LABELS[b.status]}</StatusPill>,
    },
  ];

  return (
    <ListScreen
      eyebrow="Stock"
      title="Bundles"
      subtitle="Items sold together at one price. A bundle has no stock of its own: it sells what its items have."
      actions={
        canManageStyles(user) && (
          <Button asChild>
            <Link href="/stock/bundles/edit">New bundle</Link>
          </Button>
        )
      }
      filters={
        <SelectFilter
          label="Status"
          allLabel="All"
          options={Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label }))}
          value={status}
          onValueChange={setStatus}
        />
      }
      rows={shown}
      total={all.length}
      noun="bundles"
      columns={columns}
      searchable
      loading={isPending}
      emptyText="No bundle matches this filter."
    />
  );
}
