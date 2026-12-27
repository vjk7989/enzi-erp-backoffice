"use client";

import type { BusinessCustomer } from "@enzi/domain/sales/business";
import { Badge, Button, DataTable, FilterChips, formatINR } from "@enzi/ui";
import Link from "next/link";
import { useState, type ComponentProps } from "react";
import { useSession } from "@/src/data/session";
import { recordHref } from "@/src/shell/links";
import { ListScreen } from "@/src/shell/list-screen";
import { ALL, businessHooks } from "./data";

const CHIPS = [
  { value: "in-use", label: "In use" },
  { value: "off", label: "Not in use" },
  { value: "all", label: "All" },
];

const columns: ComponentProps<typeof DataTable<BusinessCustomer>>["columns"] = [
  {
    accessorKey: "name",
    header: "Business",
    cell: ({ row }) => (
      <span className="flex items-center gap-2">
        <Link href={recordHref("business-customers", row.original.id)} className="font-semibold text-primary-text underline">
          {row.original.name}
        </Link>
        {!row.original.active && <Badge>Not in use</Badge>}
      </span>
    ),
  },
  { id: "city", header: "City", accessorFn: (c) => c.delivery.city },
  { id: "gstin", header: "GSTIN", accessorFn: (c) => c.gstin ?? "–" },
  { accessorKey: "phone", header: "Mobile" },
  { accessorKey: "termsDays", header: "Days to pay", meta: { numeric: true } },
  { accessorKey: "creditLimit", header: "Credit limit", meta: { numeric: true }, cell: ({ row }) => formatINR(row.original.creditLimit) },
];

export function BusinessCustomerList() {
  const { can } = useSession();
  const { data, isPending } = businessHooks.useList(ALL);
  const [show, setShow] = useState("in-use");
  const all = data?.items ?? [];
  const rows = all.filter((c) => show === "all" || c.active === (show === "in-use"));

  return (
    <ListScreen
      eyebrow="Selling"
      title="Business customers"
      subtitle="Businesses that buy from us, with their GSTIN, payment terms and credit limit."
      actions={
        can("customer.manage") && (
          <Button asChild>
            <Link href="/selling/business-customers/new">New business customer</Link>
          </Button>
        )
      }
      filters={<FilterChips aria-label="Show" options={CHIPS} value={show} onValueChange={setShow} />}
      rows={rows}
      total={all.length}
      noun="business customers"
      columns={columns}
      searchable
      loading={isPending}
      emptyText="No business customer matches."
    />
  );
}
