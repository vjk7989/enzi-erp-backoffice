"use client";

import type { Supplier } from "@enzi/domain";
import { localToday } from "@enzi/domain/dates";
import { Button, DataTable, FilterChips, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@enzi/ui";
import Link from "next/link";
import { useState, type ComponentProps } from "react";
import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";
import { ALL, supplierHooks } from "./data";
import { ALL_ROWS, poHooks } from "../purchase-orders/data";
import { receiptHooks } from "../receipts/data";
import { returnHooks } from "../returns/data";
import { scorecardRows } from "../reports/aggregate";
import { SupplierStatusPill } from "./status-pill";
import { recordHref } from "@/src/shell/links";

const KIND_CHIPS = [
  { value: "all", label: "All" },
  { value: "mill", label: "Mills" },
  { value: "factory", label: "Factories" },
  { value: "trims", label: "Trims" },
  { value: "forwarder", label: "Forwarders" },
  { value: "packaging", label: "Packaging" },
];
const STATUS_CHIPS = [
  { value: "all", label: "Any status" },
  { value: "active", label: "Active" },
  { value: "on-hold", label: "On hold" },
];

const makeColumns = (standingOf: (id: string) => string): ComponentProps<typeof DataTable<Supplier>>["columns"] => [
  {
    accessorKey: "name",
    header: "Supplier",
    cell: ({ row }) => (
      <Link href={recordHref("suppliers", row.original.id)} className="font-semibold text-primary-text underline">
        {row.original.name}
      </Link>
    ),
  },
  { accessorKey: "kind", header: "Kind", cell: ({ getValue }) => <span className="capitalize">{getValue<string>()}</span> },
  { accessorKey: "country", header: "Country" },
  { accessorKey: "currency", header: "Currency" },
  { accessorKey: "paymentTerms", header: "Payment terms" },
  { accessorKey: "status", header: "Status", cell: ({ row }) => <SupplierStatusPill supplier={row.original} /> },
  { id: "standing", header: "Standing", accessorFn: (s) => standingOf(s.id) },
];

export function SuppliersList() {
  const { can } = useSession();
  const { data, isPending } = supplierHooks.useList(ALL);
  const { data: pos } = poHooks.useList(ALL_ROWS);
  const { data: receipts } = receiptHooks.useList(ALL_ROWS);
  const { data: returns } = returnHooks.useList(ALL_ROWS);
  const standings = new Map(scorecardRows(pos?.items ?? [], receipts?.items ?? [], returns?.items ?? [], localToday()).map((r) => [r.supplierId, r.standing]));
  const columns = makeColumns((id) => standings.get(id) ?? "New");
  const [kind, setKind] = useState("all");
  const [status, setStatus] = useState("all");
  const [country, setCountry] = useState("all");

  const all = data?.items ?? [];
  const countries = [...new Set(all.map((s) => s.country))].sort();
  const shown = all.filter(
    (s) => (kind === "all" || s.kind === kind) && (status === "all" || s.status === status) && (country === "all" || s.country === country),
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Buying"
        title="Suppliers"
        subtitle="Everyone we buy cloth, trims, packaging and freight from."
        actions={
          can("supplier.manage") && (
            <Button asChild>
              <Link href="/buying/suppliers/new">New supplier</Link>
            </Button>
          )
        }
      />
      <div className="flex flex-wrap items-center gap-4">
        <FilterChips aria-label="Kind of supplier" options={KIND_CHIPS} value={kind} onValueChange={setKind} />
        <FilterChips aria-label="Supplier status" options={STATUS_CHIPS} value={status} onValueChange={setStatus} />
        <Select value={country} onValueChange={setCountry}>
          <SelectTrigger aria-label="Country" className="h-8 w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All countries</SelectItem>
            {countries.map((c) => (
              <SelectItem key={c} value={c}>
                {c}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <DataTable
        data={shown}
        columns={columns}
        caption={`${shown.length} of ${all.length} suppliers`}
        searchable
        loading={isPending}
        emptyText="No supplier matches these filters."
      />
    </div>
  );
}
