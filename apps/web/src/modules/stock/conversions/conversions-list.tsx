"use client";

import { conversionKind, type Conversion, type ConversionLine } from "@enzi/domain/stock/conversion";
import { Button, DataTable, SelectFilter, formatDateTime } from "@enzi/ui";
import Link from "next/link";
import { useState, type ComponentProps } from "react";
import { useSession } from "@/src/data/session";
import { ListScreen } from "@/src/shell/list-screen";
import { locationHooks } from "../locations/data";
import { skuLabel, stylesHooks } from "../styles/data";
import { ALL, conversionHooks, conversionHref, rupees } from "./data";

export function ConversionsList() {
  const { can } = useSession();
  const { data, isPending } = conversionHooks.useList(ALL);
  const styles = stylesHooks.useList(ALL).data?.items ?? [];
  const places = locationHooks.useList(ALL).data?.items ?? [];
  const [placeId, setPlaceId] = useState("all");

  const place = (id: string) => places.find((p) => p.id === id)?.name ?? id;
  const line = (l: ConversionLine) => `${skuLabel(l.skuId, styles)} × ${l.qty}`;
  const columns: ComponentProps<typeof DataTable<Conversion>>["columns"] = [
    {
      accessorKey: "number",
      header: "Number",
      cell: ({ row }) => (
        <Link href={conversionHref(row.original.id)} className="font-mono text-[13px] font-semibold text-primary-text underline">
          {row.original.number}
        </Link>
      ),
    },
    { id: "at", header: "Date", accessorFn: (c) => c.at, cell: ({ getValue }) => formatDateTime(getValue<string>()) },
    { id: "kind", header: "Kind", accessorFn: (c) => conversionKind(c) },
    { id: "place", header: "Place", accessorFn: (c) => place(c.locationId) },
    { id: "from", header: "From", accessorFn: (c) => line(c.from) },
    { id: "makes", header: "Makes", accessorFn: (c) => c.outputs.map(line).join(", ") },
    { id: "extra", header: "Extra cost", meta: { numeric: true }, accessorFn: (c) => c.extraCost, cell: ({ getValue }) => rupees(getValue<number>()) },
    { accessorKey: "by", header: "By" },
  ];

  const all = [...(data?.items ?? [])].sort((a, b) => b.at.localeCompare(a.at) || b.number.localeCompare(a.number));
  const shown = all.filter((c) => placeId === "all" || c.locationId === placeId);
  const options = places.filter((p) => p.kind === "warehouse" || p.kind === "store").map((p) => ({ value: p.id, label: p.name }));

  return (
    <ListScreen
      eyebrow="Stock"
      title="Conversions"
      subtitle="Pieces of one item turned into another. A conversion is never edited: convert a mistake back."
      actions={
        can("stock.adjust") && (
          <Button asChild>
            <Link href="/stock/conversions/new">New conversion</Link>
          </Button>
        )
      }
      filters={<SelectFilter label="Place" allLabel="All places" options={options} value={placeId} onValueChange={setPlaceId} />}
      rows={shown}
      total={all.length}
      noun="conversions"
      columns={columns}
      searchable
      loading={isPending}
      emptyText="No conversions yet."
    />
  );
}
