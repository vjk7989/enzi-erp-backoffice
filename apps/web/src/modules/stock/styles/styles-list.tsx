"use client";

import { skusOf, STYLE_CATEGORIES, type Style } from "@enzi/domain/product/style";
import { Button, DataTable, FilterChips, StatusPill, Swatch, formatINR, statusTone } from "@enzi/ui";
import Link from "next/link";
import { useState, type ComponentProps } from "react";
import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";
import { recordHref } from "@/src/shell/links";
import { canManageStyles } from "./access";
import { ALL, stylesHooks } from "./data";

const CHIPS = [{ value: "all", label: "All" }, ...STYLE_CATEGORIES.map((c) => ({ value: c, label: c[0].toUpperCase() + c.slice(1) }))];

export function StylesList() {
  const { user } = useSession();
  const manage = canManageStyles(user);
  const { data, isPending } = stylesHooks.useList(ALL);
  const [category, setCategory] = useState("all");

  const all = data?.items ?? [];
  const shown = all.filter((s) => category === "all" || s.category === category);

  const columns: ComponentProps<typeof DataTable<Style>>["columns"] = [
    {
      accessorKey: "name",
      header: "Style",
      cell: ({ row: { original: s } }) => (
        <Link href={recordHref("styles", s.id)} className="font-semibold text-primary-text underline">
          {s.name}
        </Link>
      ),
    },
    { accessorKey: "code", header: "Code", cell: ({ getValue }) => <span className="font-mono text-[13px]">{getValue<string>()}</span> },
    { accessorKey: "category", header: "Category", cell: ({ getValue }) => <span className="capitalize">{getValue<string>()}</span> },
    {
      id: "colours",
      header: "Colours",
      enableSorting: false,
      accessorFn: (s) => s.colours.map((c) => c.name).join(" "),
      cell: ({ row: { original: s } }) => (
        <span className="inline-flex items-center gap-1">
          {s.colours.map((c) => (
            <Swatch key={c.code} color={c.swatch} />
          ))}
          <span className="sr-only">{s.colours.map((c) => c.name).join(", ")}</span>
        </span>
      ),
    },
    { id: "skus", header: "SKUs", accessorFn: (s) => skusOf(s).length },
    { accessorKey: "mrp", header: "MRP", cell: ({ getValue }) => formatINR(getValue<number>()) },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ getValue }) => <StatusPill tone={statusTone(getValue<string>())}>{getValue<string>() === "active" ? "Active" : "Discontinued"}</StatusPill>,
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Stock"
        title="Styles and sizes"
        subtitle="Every style we sell, with its colours and sizes. Each colour in each size is one SKU."
        actions={
          manage && (
            <Button asChild>
              <Link href="/stock/styles/new">New style</Link>
            </Button>
          )
        }
      />
      <FilterChips aria-label="Category" options={CHIPS} value={category} onValueChange={setCategory} />
      <DataTable
        data={shown}
        columns={columns}
        caption={`${shown.length} of ${all.length} styles`}
        searchable
        loading={isPending}
        emptyText="No style matches this filter."
      />
    </div>
  );
}
