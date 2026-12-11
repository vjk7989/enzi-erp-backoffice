"use client";

import { DEMO_COURIERS, type Manifest } from "@enzi/domain/warehouse/manifest";
import { Button, DataTable, Field, FilterChips, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, formatDateTime } from "@enzi/ui";
import Link from "next/link";
import { useState, type ComponentProps } from "react";
import { useSession } from "@/src/data/session";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { manifestHooks, useManifestAction } from "./data";

const CHIPS = [
  { value: "open", label: "Open" },
  { value: "closed", label: "Closed" },
];

const columns: ComponentProps<typeof DataTable<Manifest>>["columns"] = [
  {
    accessorKey: "number",
    header: "Manifest",
    cell: ({ row }) => (
      <Link href={recordHref("manifests", row.original.id)} className="font-semibold text-primary-text underline">
        {row.original.number}
      </Link>
    ),
  },
  { accessorKey: "courier", header: "Courier (demo)" },
  { id: "count", header: "Shipments", accessorFn: (m) => m.shipmentIds.length, meta: { numeric: true } },
  { id: "closed", header: "Closed", accessorFn: (m) => (m.closedAt ? formatDateTime(m.closedAt) : "") },
];

export function ManifestList() {
  const { can } = useSession();
  const act = useManifestAction();
  const { data, isPending } = manifestHooks.useList({ pageSize: 10_000 });
  const [status, setStatus] = useState("open");
  const [courier, setCourier] = useState<string>(DEMO_COURIERS[0]);
  const [error, setError] = useState("");
  const all = data?.items ?? [];
  const shown = all.filter((m) => m.status === status);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Warehouse" title="Manifests" subtitle="One manifest per courier pickup. Closing it hands every shipment over." />
      {can("order.fulfil") && (
        <div className="flex items-end gap-3">
          <Field label="Courier" htmlFor="m-courier">
            <Select value={courier} onValueChange={setCourier}>
              <SelectTrigger id="m-courier">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DEMO_COURIERS.map((c) => (
                  <SelectItem key={c} value={c}>
                    {c} (demo)
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Button
            onClick={async () => {
              const r = await act({ kind: "create", courier: courier as Manifest["courier"] });
              setError(r.ok ? "" : r.error);
            }}
          >
            New manifest
          </Button>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <FilterChips aria-label="Manifest status" options={CHIPS} value={status} onValueChange={setStatus} />
      <DataTable data={shown} columns={columns} caption={`${shown.length} ${status} manifests`} loading={isPending} emptyText={`No ${status} manifests.`} />
    </div>
  );
}
