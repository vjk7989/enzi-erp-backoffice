"use client";

import { priceStatus, type PriceListEntry } from "@enzi/domain/procurement/price-list";
import { Button, DataTable, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@enzi/ui";
import Link from "next/link";
import { useState, type ComponentProps } from "react";
import { useSession } from "@/src/data/session";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { useMasters } from "../masters";
import { formatDay } from "../contracts/format";
import { formatRate } from "../purchase-orders/format";
import { canManagePriceLists } from "../templates/access";
import { priceListHooks } from "./data";
import { PriceStatusPill } from "./status-pill";
import { localToday } from "@enzi/domain/dates";

const ALL = "all";

export function PriceListsList() {
  const { user } = useSession();
  const m = useMasters();
  const { data, isPending } = priceListHooks.useList({ pageSize: 10_000 });
  const [supplierId, setSupplierId] = useState(ALL);
  const [materialId, setMaterialId] = useState(ALL);
  const today = localToday();

  const all = data?.items ?? [];
  const shown = all.filter((p) => (supplierId === ALL || p.supplierId === supplierId) && (materialId === ALL || p.materialId === materialId));

  const columns: ComponentProps<typeof DataTable<PriceListEntry>>["columns"] = [
    {
      id: "material",
      header: "Material",
      accessorFn: (p) => m.materialLabel(p.materialId),
      cell: ({ row }) => (
        <Link href={recordHref("price-lists", row.original.id)} className="font-semibold text-primary-text underline">
          {m.materialLabel(row.original.materialId)}
        </Link>
      ),
    },
    { id: "supplier", header: "Supplier", accessorFn: (p) => m.supplierName(p.supplierId) },
    { id: "rate", header: "Rate", meta: { numeric: true }, accessorFn: (p) => formatRate(p.rate, p.currency) },
    { id: "minQty", header: "From quantity", meta: { numeric: true }, accessorFn: (p) => (p.minQty === undefined ? "Any" : p.minQty) },
    { accessorKey: "validFrom", header: "Valid from", cell: ({ getValue }) => formatDay(getValue<string>()) },
    { accessorKey: "validTo", header: "Valid to", cell: ({ getValue }) => (getValue<string | undefined>() ? formatDay(getValue<string>()) : "Open") },
    { id: "status", header: "Status", accessorFn: (p) => priceStatus(p, today), cell: ({ row }) => <PriceStatusPill status={priceStatus(row.original, today)} /> },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Buying"
        title="Price lists"
        subtitle="The rates agreed with each supplier. A new order fills the rate from here and flags anything above it."
        actions={
          canManagePriceLists(user) && (
            <Button asChild>
              <Link href="/buying/price-lists/new">Add a rate</Link>
            </Button>
          )
        }
      />
      <div className="flex flex-wrap gap-3">
        <Select value={supplierId} onValueChange={setSupplierId}>
          <SelectTrigger aria-label="Supplier" className="w-64">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All suppliers</SelectItem>
            {m.suppliers.map((s) => (
              <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={materialId} onValueChange={setMaterialId}>
          <SelectTrigger aria-label="Material" className="w-64">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All materials</SelectItem>
            {m.materials.map((x) => (
              <SelectItem key={x.id} value={x.id}>{x.code} · {m.materialLabel(x.id)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <DataTable
        data={shown}
        columns={columns}
        caption={`${shown.length} of ${all.length} rates`}
        loading={isPending || m.loading}
        emptyText="No rate matches these filters."
      />
    </div>
  );
}
