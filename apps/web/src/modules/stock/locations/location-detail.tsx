"use client";

import type { Bin, Zone } from "@enzi/domain";
import { Button, Card, CardContent, CardHeader, CardTitle, DataTable, DetailPanel, EmptyState } from "@enzi/ui";
import Link from "next/link";
import { useSession } from "@/src/data/session";
import { editHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { locationHooks } from "./data";

export function LocationDetail({ id }: { id: string }) {
  const { can } = useSession();
  const { data: loc, isPending } = locationHooks.useOne(id);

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
            <Button asChild>
              <Link href={editHref("locations", id)}>Edit location</Link>
            </Button>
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
          ]}
        />
      </div>
    </div>
  );
}
