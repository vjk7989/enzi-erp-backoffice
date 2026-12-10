"use client";

import type { Material } from "@enzi/domain";
import { Button, DataTable, FilterChips, StatusPill, Swatch, statusTone } from "@enzi/ui";
import Link from "next/link";
import { useState, type ComponentProps } from "react";
import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";
import { ALL, supplierHooks } from "../suppliers/data";
import { materialHooks } from "./data";
import { editHref } from "@/src/shell/links";

const KIND_CHIPS = [
  { value: "all", label: "All" },
  { value: "fabric", label: "Fabrics" },
  { value: "trim", label: "Trims" },
  { value: "packaging", label: "Packaging" },
  { value: "garment", label: "Garments" },
];

export function MaterialsList() {
  const { can } = useSession();
  const manage = can("material.manage");
  const { data, isPending } = materialHooks.useList({ ...ALL });
  const { data: suppliers } = supplierHooks.useList(ALL);
  const [kind, setKind] = useState("all");

  const supplierName = (id?: string) => suppliers?.items.find((s) => s.id === id)?.name ?? "";
  const all = data?.items ?? [];
  const shown = all.filter((m) => kind === "all" || m.kind === kind);

  const columns: ComponentProps<typeof DataTable<Material>>["columns"] = [
    {
      accessorKey: "name",
      header: "Material",
      cell: ({ row: { original: m } }) => {
        const label = (
          <>
            {m.colour && <Swatch color={m.colour.toLowerCase()} />}
            {m.name}
            {m.colour ? ` · ${m.colour}` : ""}
          </>
        );
        return manage ? (
          <Link href={editHref("materials", m.id)} className="inline-flex items-center gap-2 font-semibold text-primary-text underline">
            {label}
          </Link>
        ) : (
          <span className="inline-flex items-center gap-2 font-semibold">{label}</span>
        );
      },
    },
    { accessorKey: "code", header: "Code", cell: ({ getValue }) => <span className="font-mono text-[13px]">{getValue<string>()}</span> },
    { accessorKey: "kind", header: "Kind", cell: ({ getValue }) => <span className="capitalize">{getValue<string>()}</span> },
    { accessorKey: "uom", header: "Unit" },
    {
      accessorKey: "needsSample",
      header: "Sample",
      cell: ({ row }) => (row.original.needsSample ? <StatusPill tone={statusTone("requested")}>Needs approval</StatusPill> : "Not needed"),
    },
    { id: "preferred", header: "Preferred supplier", accessorFn: (m) => supplierName(m.preferredSupplierId) },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Buying"
        title="Materials"
        subtitle="Fabrics, trims and packaging we order, with their units and sample rules."
        actions={
          manage && (
            <Button asChild>
              <Link href="/buying/materials/new">New material</Link>
            </Button>
          )
        }
      />
      <FilterChips aria-label="Kind of material" options={KIND_CHIPS} value={kind} onValueChange={setKind} />
      <DataTable
        data={shown}
        columns={columns}
        caption={`${shown.length} of ${all.length} materials`}
        searchable
        loading={isPending}
        emptyText="No material matches this filter."
      />
    </div>
  );
}
