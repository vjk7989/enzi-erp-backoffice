"use client";

import type { Supplier } from "@enzi/domain";
import { localToday } from "@enzi/domain/dates";
import { Button, DataTable, FilterChips, SelectFilter } from "@enzi/ui";
import Link from "next/link";
import { useState, type ComponentProps } from "react";
import { useSession } from "@/src/data/session";
import { ListScreen } from "@/src/shell/list-screen";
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
    <ListScreen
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
      filters={
        <>
          <FilterChips aria-label="Kind of supplier" options={KIND_CHIPS} value={kind} onValueChange={setKind} />
          <FilterChips aria-label="Supplier status" options={STATUS_CHIPS} value={status} onValueChange={setStatus} />
          <SelectFilter label="Country" allLabel="All countries" options={countries} value={country} onValueChange={setCountry} />
        </>
      }
      rows={shown}
      total={all.length}
      noun="suppliers"
      columns={columns}
      searchable
      loading={isPending}
      emptyText="No supplier matches these filters."
    />
  );
}
