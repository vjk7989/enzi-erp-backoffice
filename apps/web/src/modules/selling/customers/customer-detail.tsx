"use client";

import { localToday } from "@enzi/domain";
import { balance, expiringWithin } from "@enzi/domain/sales/loyalty";
import { creditBalance } from "@enzi/domain/sales/store-credit";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, DataTable, DetailPanel, EmptyState, Skeleton, formatDate } from "@enzi/ui";
import Link from "next/link";
import { MessagesPanel } from "../messages/messages-panel";
import { ReviewsCard } from "./reviews-card";
import { PageHeader } from "@/src/shell/page-header";
import { customerReturnHooks } from "../customer-returns/data";
import { ALL, creditHooks, customerHooks, pointsHooks } from "./data";

const back = { label: "Selling · Customers", href: "/selling/customers" };
const rupees = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const KIND = { earn: "Earned", redeem: "Redeemed", reverse: "Reversed", restore: "Restored", issue: "Issued", spend: "Spent" } as const;

export function CustomerDetail({ id }: { id: string }) {
  const { data: c, isLoading } = customerHooks.useOne(id);
  const { data: pts } = pointsHooks.useList({ filters: { customerId: id }, ...ALL });
  const { data: cr } = creditHooks.useList({ filters: { customerId: id }, ...ALL });

  const { data: rets } = customerReturnHooks.useList(ALL);
  const returnNumbers = new Map((rets?.items ?? []).flatMap((r) => (r.number ? [[r.id, r.number] as const] : [])));

  if (isLoading) return <Skeleton className="h-64 w-full" aria-busy />;
  if (!c) {
    return (
      <EmptyState
        title="We could not find this customer."
        action={
          <Button asChild variant="outline">
            <Link href={back.href}>Back to customers</Link>
          </Button>
        }
      />
    );
  }

  const today = localToday();
  const points = pts?.items ?? [];
  const credit = cr?.items ?? [];
  const m = c.member;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Customer"
        title={c.name ?? c.phone}
        subtitle={m ? "Member" : "Guest"}
        back={back}
        actions={
          <Button asChild variant="outline">
            <Link href={`/selling/orders?customer=${encodeURIComponent(c.id)}`}>See orders</Link>
          </Button>
        }
      />
      {m?.tier === "founding" && <Badge className="w-fit">Founding member</Badge>}
      <div className="grid gap-6 lg:grid-cols-2">
        <DetailPanel
          title="Profile"
          items={[
            { label: "Phone", value: c.phone },
            { label: "Email", value: c.email ?? "-" },
            ...(m
              ? [
                  { label: "Tier", value: m.tier === "founding" ? "Founding member" : "Member" },
                  { label: "Joined", value: `${formatDate(m.joinedAt)} (${m.via === "store" ? "in a store" : "online"})` },
                  { label: "Consent", value: [m.consent.whatsapp && "WhatsApp", m.consent.email && "Email"].filter(Boolean).join(", ") || "None" },
                  { label: "Channel", value: m.preferredChannel === "email" ? "Email" : "WhatsApp" },
                ]
              : []),
          ]}
        />
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Addresses</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {c.addresses.length === 0 ? (
              <p className="text-sm text-muted-foreground">No address saved.</p>
            ) : (
              <ul className="flex flex-col gap-3 text-sm">
                {c.addresses.map((a, i) => (
                  <li key={i}>
                    {a.name}, {a.line}, {a.city} {a.pin}, {a.stateCode}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
      {m && (
        <section className="flex flex-col gap-2" aria-label="Points">
          <h2 className="font-display text-base font-semibold">Points</h2>
          <p className="text-sm" data-numeric>
            Balance: {balance(points, c.id, today)} points · Expiring soon: {expiringWithin(points, c.id, 30, today)} points
          </p>
          <DataTable
            data={points}
            columns={[
              { accessorKey: "at", header: "Date", cell: ({ row }) => formatDate(row.original.at) },
              { id: "kind", header: "What", accessorFn: (e) => KIND[e.kind] },
              { accessorKey: "points", header: "Points", meta: { numeric: true } },
              { accessorKey: "ref", header: "Reference" },
            ]}
            caption={`${points.length} points entries`}
            emptyText="No points yet."
          />
        </section>
      )}
      <section className="flex flex-col gap-2" aria-label="Store credit">
        <h2 className="font-display text-base font-semibold">Store credit</h2>
        <p className="text-sm" data-numeric>
          Balance: {rupees(creditBalance(credit, c.id))}
        </p>
        <DataTable
          data={credit}
          columns={[
            { accessorKey: "at", header: "Date", cell: ({ row }) => formatDate(row.original.at) },
            { id: "kind", header: "What", accessorFn: (e) => KIND[e.kind] },
            { id: "amount", header: "Amount", meta: { numeric: true }, accessorFn: (e) => e.amount, cell: ({ row }) => rupees(row.original.amount) },
            { id: "ref", header: "Reference", accessorFn: (e) => returnNumbers.get(e.ref) ?? e.ref },
          ]}
          caption={`${credit.length} store credit entries`}
          emptyText="No store credit."
        />
      </section>
      <ReviewsCard customerId={c.id} />
      <MessagesPanel customerId={c.id} />
    </div>
  );
}
