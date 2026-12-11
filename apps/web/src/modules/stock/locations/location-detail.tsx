"use client";

import type { Bin, Zone } from "@enzi/domain";
import { parseSkuId } from "@enzi/domain/product/style";
import { Button, Card, CardContent, CardHeader, CardTitle, DataTable, DetailPanel, EmptyState } from "@enzi/ui";
import Link from "next/link";
import { useSession } from "@/src/data/session";
import { editHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { useBalances } from "../ledger/data";
import { locationHooks } from "./data";

export function LocationDetail({ id }: { id: string }) {
  const { can } = useSession();
  const { data: loc, isPending } = locationHooks.useOne(id);
  const { data: held } = useBalances({ locationId: id });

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
  const inBin = (code: string) => (held ?? []).filter((r) => r.binId === code && r.qty > 0);
  const styleColours = (code: string) => new Set(inBin(code).map((r) => { const p = parseSkuId(r.skuId); return p ? `${p.styleCode}/${p.colourCode}` : r.skuId; }));
  const pieces = (code: string) => inBin(code).reduce((n, r) => n + r.qty, 0);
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
                      const over = b.maxPieces ? pieces(b.code) - b.maxPieces : 0;
                      return (
                        <span className="flex flex-col">
                          <span>{b.oneStyleColour ? "One style and colour" : "None"}</span>
                          {over > 0 && <span role="alert" className="text-destructive">Over the limit by {over}</span>}
                          {b.oneStyleColour && styleColours(b.code).size > 1 && <span role="alert" className="text-destructive">Holds more than one style and colour</span>}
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
          ]}
        />
      </div>
    </div>
  );
}
