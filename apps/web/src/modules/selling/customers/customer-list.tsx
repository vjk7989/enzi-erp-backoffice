"use client";

import { localToday } from "@enzi/domain";
import { can } from "@enzi/domain/access";
import type { Customer } from "@enzi/domain/sales/customer";
import { balance, expiringWithin, nextExpiry } from "@enzi/domain/sales/loyalty";
import { Badge, Button, DataTable, FilterChips, Input, toast } from "@enzi/ui";
import Link from "next/link";
import { useState, type ComponentProps } from "react";
import { useSession } from "@/src/data/session";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { useSendMessages } from "../messages/data";
import { ALL, customerHooks, pointsHooks } from "./data";
import { EnrolDialog } from "./enrol-dialog";

const SOON_DAYS = 30;
const FILTERS = [
  { value: "members", label: "Members" },
  { value: "guests", label: "Guests" },
  { value: "expiring", label: "Points expiring soon" },
  { value: "all", label: "All" },
];

export function CustomerList() {
  const { user } = useSession();
  const { data, isPending } = customerHooks.useList(ALL);
  const { data: pointsData } = pointsHooks.useList(ALL);
  const [filter, setFilter] = useState("members");
  const [query, setQuery] = useState("");
  const [enrolling, setEnrolling] = useState(false);
  const today = localToday();
  const points = pointsData?.items ?? [];
  const all = data?.items ?? [];
  const soon = (c: Customer) => expiringWithin(points, c.id, SOON_DAYS, today);

  const remind = useSendMessages("points-expiring", (c) => ({
    at: new Date().toISOString(),
    refType: "customer",
    refId: c.id,
    orderNumber: "",
    points: soon(c),
    expiresOn: nextExpiry(points, c.id, today) ?? undefined,
  }));
  const sendReminders = async () => {
    const n = await remind(all.filter((c) => c.member && soon(c) > 0));
    toast(n === 0 ? "No reminder was written: nobody with expiring points has agreed to messages, or each already has one today." : `${n} ${n === 1 ? "reminder" : "reminders"} written to the outbox (demo – not sent).`);
  };

  const q = query.trim().toLowerCase();
  const digits = q.replace(/[\s\-()]/g, "").replace(/^(\+91|0)/, "");
  const matches = (c: Customer) => !q || (c.name ?? "").toLowerCase().includes(q) || (digits !== "" && /^\d+$/.test(digits) && c.phone.slice(3).includes(digits));
  const rows = all.filter(matches).filter((c) => (filter === "members" ? c.member : filter === "guests" ? !c.member : filter === "expiring" ? soon(c) > 0 : true));
  const columns: ComponentProps<typeof DataTable<Customer>>["columns"] = [
    {
      id: "name",
      header: "Name",
      accessorFn: (c) => c.name ?? c.phone,
      cell: ({ row }) => (
        <Link href={recordHref("customers", row.original.id)} className="font-semibold text-primary-text underline">
          {row.original.name ?? row.original.phone}
        </Link>
      ),
    },
    { accessorKey: "phone", header: "Phone" },
    { id: "city", header: "City", accessorFn: (c) => c.addresses[0]?.city ?? "" },
    {
      id: "type",
      header: "Type",
      accessorFn: (c) => (c.member ? (c.member.tier === "founding" ? "Founding member" : "Member") : "Guest"),
      cell: ({ row, getValue }) => (row.original.member?.tier === "founding" ? <Badge>{getValue<string>()}</Badge> : getValue<string>()),
    },
    { id: "points", header: "Points", meta: { numeric: true }, accessorFn: (c) => balance(points, c.id, today) },
    { id: "soon", header: "Expiring soon", meta: { numeric: true }, accessorFn: (c) => soon(c) },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Selling"
        title="Customers and members"
        subtitle={`${all.filter((c) => c.member).length} members and ${all.filter((c) => !c.member).length} guests.`}
        actions={
          can(user, "customer.manage") && (
            <>
              <Button variant="outline" disabled={isPending || !pointsData} onClick={sendReminders}>
                Send expiry reminders (demo)
              </Button>
              <Button onClick={() => setEnrolling(true)}>Enrol a member</Button>
            </>
          )
        }
      />
      <FilterChips aria-label="Show" options={FILTERS} value={filter} onValueChange={setFilter} />
      <Input type="search" aria-label="Search by phone or name" placeholder="Search by phone or name" value={query} onChange={(e) => setQuery(e.target.value)} className="max-w-xs" />
      <DataTable data={rows} columns={columns} caption={`${rows.length} of ${all.length} customers`} loading={isPending} emptyText="No customer matches this filter." />
      {enrolling && <EnrolDialog open onOpenChange={setEnrolling} />}
    </div>
  );
}
