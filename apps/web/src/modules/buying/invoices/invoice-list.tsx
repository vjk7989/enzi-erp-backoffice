"use client";

import { canMatchInvoice, invoiceSubtotal, matchInvoice, type SupplierInvoice } from "@enzi/domain/procurement/supplier-invoice";
import { Button, DataTable, EmptyState, FilterChips, Input, formatDate, formatINR } from "@enzi/ui";
import { Plus } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";
import { useMasters } from "../masters";
import { ALL_ROWS, poHooks } from "../purchase-orders/data";
import type { Columns } from "../purchase-orders/ui";
import { invoiceHooks } from "./data";
import { InvoiceStatusPill } from "./ui";
import { recordHref } from "@/src/shell/links";

const GROUPS = [
  { value: "all", label: "All" },
  { value: "matched", label: "Matched" },
  { value: "difference", label: "Difference to resolve" },
  { value: "on-hold", label: "On hold" },
  { value: "approved", label: "Approved" },
  { value: "paid", label: "Paid" },
  { value: "rejected", label: "Rejected" },
] as const;

export function InvoiceList() {
  const router = useRouter();
  const params = useSearchParams();
  const { user } = useSession();
  const m = useMasters();
  const { data, isLoading } = invoiceHooks.useList(ALL_ROWS);
  const { data: pos } = poHooks.useList(ALL_ROWS);
  const status = params.get("status");
  const group = GROUPS.some((g) => g.value === status) ? status! : "all";
  const q = params.get("q") ?? "";

  const all = data?.items ?? [];
  const poOf = (id: string) => pos?.items.find((p) => p.id === id);
  const needle = q.trim().toLowerCase();
  const scoped = all.filter(
    (i) => !needle || [i.number, i.supplierRef, m.supplierName(i.supplierId), poOf(i.poId)?.number ?? ""].some((t) => t.toLowerCase().includes(needle)),
  );
  const rows = scoped.filter((i) => group === "all" || i.status === group).sort((a, b) => b.number.localeCompare(a.number));
  const differing = all.filter((i) => i.status === "difference").length;

  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params.toString());
    if (!value || (key === "status" && value === "all")) next.delete(key);
    else next.set(key, value);
    const qs = next.toString();
    router.replace(qs ? `/buying/invoices?${qs}` : "/buying/invoices");
  };

  const diffOf = (inv: SupplierInvoice) => {
    const po = poOf(inv.poId);
    return po ? matchInvoice(po, inv, all.filter((o) => o.poId === inv.poId)).difference * po.fxRate : 0;
  };

  const columns: Columns<SupplierInvoice> = [
    {
      id: "number",
      header: "Invoice",
      accessorFn: (i) => i.supplierRef,
      cell: ({ row }) => <span className="font-mono text-[13px] font-semibold">{row.original.supplierRef}</span>,
    },
    { id: "supplier", header: "Supplier", accessorFn: (i) => m.supplierName(i.supplierId) },
    { id: "order", header: "Order", accessorFn: (i) => poOf(i.poId)?.number ?? "—", cell: ({ row }) => <span className="font-mono text-[13px]">{poOf(row.original.poId)?.number ?? "—"}</span> },
    {
      id: "amount",
      header: "Amount",
      accessorFn: (i) => Math.round(invoiceSubtotal(i) * (poOf(i.poId)?.fxRate ?? 1)),
      cell: ({ getValue }) => formatINR(getValue<number>()),
      meta: { numeric: true },
    },
    {
      id: "difference",
      header: "Difference",
      accessorFn: (i) => diffOf(i),
      cell: ({ row }) => (["matched", "draft", "rejected"].includes(row.original.status) || Math.round(diffOf(row.original)) === 0 ? "—" : formatINR(diffOf(row.original))),
      meta: { numeric: true, highlight: (i) => i.status === "difference" },
    },
    { id: "due", header: "Due", accessorFn: (i) => i.dueDate, cell: ({ getValue }) => formatDate(getValue<string>()) },
    { id: "status", header: "Status", accessorFn: (i) => i.status, cell: ({ row }) => <InvoiceStatusPill status={row.original.status} /> },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Buying"
        title={isLoading ? "Supplier invoices" : differing > 0 ? `${differing} ${differing === 1 ? "invoice differs" : "invoices differ"} from what we ordered and received` : "No invoice needs resolving"}
        subtitle="Each invoice is checked against the order and the delivery before it is paid."
        actions={
          canMatchInvoice(user) ? (
            <>
              <Button variant="outline" asChild>
                <Link href="/buying/invoices/bill">Bill without a PO</Link>
              </Button>
              <Button asChild>
                <Link href="/buying/invoices/new">
                  <Plus aria-hidden /> Record an invoice
                </Link>
              </Button>
            </>
          ) : undefined
        }
      />
      <FilterChips
        aria-label="Show invoices"
        value={group}
        onValueChange={(v) => set("status", v)}
        options={GROUPS.map((g) => ({ value: g.value, label: `${g.label} ${scoped.filter((i) => g.value === "all" || i.status === g.value).length}` }))}
      />
      <Input type="search" aria-label="Search invoices" placeholder="Search by invoice, supplier or order" defaultValue={q} onChange={(e) => set("q", e.target.value)} className="h-8 max-w-xs" />
      {!isLoading && all.length === 0 ? (
        <EmptyState title="No supplier invoices yet." description="Record one when a supplier bills us for a delivery." />
      ) : (
        <DataTable
          data={rows}
          columns={columns}
          loading={isLoading}
          caption={`${rows.length} of ${all.length} invoices, newest number first`}
          emptyText="No invoices match. Try another group."
          onRowClick={(i) => router.push(recordHref("invoices", i.id))}
        />
      )}
    </div>
  );
}
