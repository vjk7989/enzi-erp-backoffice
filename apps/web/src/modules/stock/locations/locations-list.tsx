"use client";

import type { Location } from "@enzi/domain";
import { Button, DataTable, FilterChips } from "@enzi/ui";
import Link from "next/link";
import { useState, type ComponentProps } from "react";
import { useSession } from "@/src/data/session";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { ALL, locationHooks } from "./data";

const KIND_CHIPS = [
  { value: "all", label: "All" },
  { value: "warehouse", label: "Warehouse" },
  { value: "store", label: "Stores" },
  { value: "factory", label: "Factories" },
  { value: "mill", label: "Mills" },
  { value: "office", label: "Offices" },
];

const columns: ComponentProps<typeof DataTable<Location>>["columns"] = [
  {
    accessorKey: "name",
    header: "Location",
    cell: ({ row }) => (
      <Link href={recordHref("locations", row.original.id)} className="font-semibold text-primary-text underline">
        {row.original.name}
      </Link>
    ),
  },
  { accessorKey: "kind", header: "Kind", cell: ({ getValue }) => <span className="capitalize">{getValue<string>()}</span> },
  { id: "place", header: "City", accessorFn: (l) => [l.city, l.country].filter(Boolean).join(", ") },
  { id: "zones", header: "Zones", accessorFn: (l) => l.zones?.length ?? 0, meta: { numeric: true } },
  { id: "bins", header: "Bins", accessorFn: (l) => l.bins?.length ?? 0, meta: { numeric: true } },
];

export function LocationsList() {
  const { can } = useSession();
  const { data, isPending } = locationHooks.useList(ALL);
  const [kind, setKind] = useState("all");
  const all = data?.items ?? [];
  const shown = all.filter((l) => kind === "all" || l.kind === kind);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Stock"
        title="Locations"
        subtitle="The warehouse, the stores and the other places we keep or make goods."
        actions={
          can("location.manage") && (
            <Button asChild>
              <Link href="/stock/locations/new">New location</Link>
            </Button>
          )
        }
      />
      <FilterChips aria-label="Kind of location" options={KIND_CHIPS} value={kind} onValueChange={setKind} />
      <DataTable
        data={shown}
        columns={columns}
        caption={`${shown.length} of ${all.length} locations`}
        searchable
        loading={isPending}
        emptyText="No location matches these filters."
      />
    </div>
  );
}
