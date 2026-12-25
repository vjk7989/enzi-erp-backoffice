"use client";

import { contractStatus, dayCount, daysLeft, type Contract } from "@enzi/domain/procurement/contract";
import { Button, DataTable, FilterChips, formatINR } from "@enzi/ui";
import Link from "next/link";
import { useState, type ComponentProps } from "react";
import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";
import { ALL, supplierHooks } from "../suppliers/data";
import { contractHooks, today } from "./data";
import { formatDay } from "./format";
import { ContractStatusPill } from "./status-pill";
import { recordHref } from "@/src/shell/links";
import { policy } from "@enzi/domain/policy";

const CHIPS = [
  { value: "all", label: "All" },
  { value: "expiring", label: "Expiring" },
  { value: "active", label: "Active" },
  { value: "expired", label: "Expired" },
];

export function ContractsList() {
  const { can } = useSession();
  const { data, isPending } = contractHooks.useList(ALL);
  const { data: suppliers } = supplierHooks.useList(ALL);
  const [chip, setChip] = useState("all");
  const now = today();

  const supplierName = (id: string) => suppliers?.items.find((s) => s.id === id)?.name ?? "";
  const all = data?.items ?? [];
  const shown = all.filter((c) => chip === "all" || contractStatus(c, now) === chip);
  const expiring = all.filter((c) => contractStatus(c, now) === "expiring").length;

  const columns: ComponentProps<typeof DataTable<Contract>>["columns"] = [
    {
      accessorKey: "title",
      header: "Contract",
      cell: ({ row }) => (
        <Link href={recordHref("contracts", row.original.id)} className="font-semibold text-primary-text underline">
          {row.original.title}
        </Link>
      ),
    },
    { id: "supplier", header: "Supplier", accessorFn: (c) => supplierName(c.supplierId) },
    { accessorKey: "startDate", header: "Starts", cell: ({ getValue }) => formatDay(getValue<string>()) },
    {
      accessorKey: "endDate",
      header: "Ends",
      cell: ({ row }) => {
        const left = daysLeft(row.original, now);
        return `${formatDay(row.original.endDate)}${contractStatus(row.original, now) === "expiring" ? (left === 0 ? " · ends today" : ` · ${dayCount(left)} left`) : ""}`;
      },
    },
    {
      accessorKey: "valueInr",
      header: "Value",
      meta: { numeric: true },
      cell: ({ getValue }) => {
        const v = getValue<number | undefined>();
        return v === undefined ? "–" : formatINR(v);
      },
    },
    { id: "status", header: "Status", accessorFn: (c) => contractStatus(c, now), cell: ({ row }) => <ContractStatusPill status={contractStatus(row.original, now)} /> },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Buying"
        title="Contracts"
        subtitle={
          expiring === 0
            ? `No contract ends in the next ${dayCount(policy("buying.contractExpiringDays"))}.`
            : `${expiring} ${expiring === 1 ? "contract ends" : "contracts end"} within ${dayCount(policy("buying.contractExpiringDays"))}. Renew them before they lapse.`
        }
        actions={
          can("contract.manage") && (
            <Button asChild>
              <Link href="/buying/contracts/new">New contract</Link>
            </Button>
          )
        }
      />
      <FilterChips aria-label="Contract status" options={CHIPS} value={chip} onValueChange={setChip} />
      <DataTable
        data={shown}
        columns={columns}
        caption={`${shown.length} of ${all.length} contracts`}
        searchable
        loading={isPending}
        emptyText="No contract in this group."
      />
    </div>
  );
}
