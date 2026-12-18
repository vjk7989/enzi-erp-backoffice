"use client";

import type { Bin, Zone } from "@enzi/domain";
import { Button, Card, CardContent, CardHeader, CardTitle, DataTable, DetailPanel, EmptyState } from "@enzi/ui";
import Link from "next/link";
import { useSession } from "@/src/data/session";
import { editHref, openingHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { binBreach, binUsage } from "./bin-rules";
import { useBalances, useMovements } from "../ledger/data";
import { openOpeningTransfer } from "@enzi/domain/stock/opening";
import { ALL, transferHooks } from "../transfers/data";
import { STATE_NAMES, type StateAbbr } from "@enzi/domain/sales/gst";
import { useGstRegistrations } from "@/src/modules/settings/gstins/data";
import { locationHooks } from "./data";

export function LocationDetail({ id }: { id: string }) {
  const { can } = useSession();
  const { data: loc, isPending } = locationHooks.useOne(id);
  const { data: held } = useBalances({ locationId: id });
  const { data: moved } = useMovements({ locationId: id });
  const { data: transfers } = transferHooks.useList(ALL);
  const { records } = useGstRegistrations();

  if (isPending) return <PageHeader eyebrow="Stock" title="Location" />;
  if (!loc) {
    return (
      <EmptyState
        title="We could not find this location."
        action={
          <Link href="/stock/locations" className="text-sm font-medium text-primary-text underline">
            Back to locations
          </Link>
        }
      />
    );
  }
  const zones = loc.zones ?? [];
  const bins = loc.bins ?? [];
  const usage = binUsage(held ?? []);
  const pieces = (code: string) => usage.get(code)?.pieces ?? 0;
  const zoneName = (code: string) => zones.find((z) => z.code === code)?.name ?? code;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={loc.kind}
        title={loc.name}
        subtitle={[loc.city, loc.country].filter(Boolean).join(", ")}
        back={{ label: "Stock · Locations", href: "/stock/locations" }}
        actions={
          can("location.manage") && (
            <>
              {loc.kind === "store" && moved?.length === 0 && transfers && !openOpeningTransfer(transfers.items, id) && (
                <Button asChild variant="outline">
                  <Link href={openingHref(id)}>Plan opening stock</Link>
                </Button>
              )}
              <Button asChild>
                <Link href={editHref("locations", id)}>Edit location</Link>
              </Button>
            </>
          )
        }
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Zones</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <DataTable<Zone>
                data={zones}
                caption={`${zones.length} zones`}
                emptyText="This location has no zones."
                columns={[
                  { accessorKey: "code", header: "Code" },
                  { accessorKey: "name", header: "Zone" },
                  { accessorKey: "kind", header: "Kind", cell: ({ getValue }) => <span className="capitalize">{getValue<string>()}</span> },
                ]}
              />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Bins</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <DataTable<Bin>
                data={bins}
                caption={`${bins.length} bins`}
                emptyText="This location has no bins."
                columns={[
                  { accessorKey: "code", header: "Bin" },
                  { id: "zone", header: "Zone", accessorFn: (b) => zoneName(b.zone) },
                  {
                    id: "pieces",
                    header: "Pieces now",
                    accessorFn: (b) => pieces(b.code),
                    cell: ({ row: { original: b } }) => (b.maxPieces ? `${pieces(b.code)} of ${b.maxPieces}` : `${pieces(b.code)}`),
                  },
                  {
                    id: "rules",
                    header: "Rules",
                    accessorFn: (b) => (b.oneStyleColour ? "One style and colour" : "None"),
                    cell: ({ row: { original: b } }) => {
                      const { over, mixed } = binBreach(b, usage.get(b.code));
                      return (
                        <span className="flex flex-col">
                          <span>{b.oneStyleColour ? "One style and colour" : "None"}</span>
                          {over > 0 && <span role="alert" className="text-destructive">Over the limit by {over}</span>}
                          {mixed && <span role="alert" className="text-destructive">Holds more than one style and colour</span>}
                        </span>
                      );
                    },
                  },
                ]}
              />
            </CardContent>
          </Card>
        </div>
        <DetailPanel
          title="Profile"
          items={[
            { label: "Kind", value: <span className="capitalize">{loc.kind}</span> },
            { label: "City", value: loc.city ?? "Not set" },
            { label: "Country", value: loc.country },
            { label: "Status", value: <span className="capitalize">{loc.status ?? "active"}</span> },
            ...(loc.country === "India" && ["store", "warehouse", "office"].includes(loc.kind)
              ? [
                  { label: "State", value: loc.state ? `${STATE_NAMES[loc.state as StateAbbr]} (${loc.state})` : "Not set" },
                  { label: "PIN code", value: loc.pin ?? "Not set" },
                  { label: "GSTIN", value: records.find((r) => r.state === loc.state)?.gstin ?? "None yet" },
                ]
              : []),
          ]}
        />
      </div>
    </div>
  );
}
