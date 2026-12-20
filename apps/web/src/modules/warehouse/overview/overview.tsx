"use client";

import { canSee } from "@enzi/domain/access";
import { Button, KpiStrip, KpiStripItem, Skeleton } from "@enzi/ui";
import Link from "next/link";
import { useSession } from "@/src/data/session";
import { AccessDenied } from "@/src/shell/access-denied";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { useWarehouseOverview } from "./data";

export function WarehouseOverview() {
  const { user } = useSession();
  const d = useWarehouseOverview();
  if (!canSee(user, "warehouse")) return <AccessDenied area="Warehouse" />;
  const header = (
    <PageHeader
      eyebrow="Warehouse"
      title="Overview"
      subtitle="What waits at the warehouse, and where to deal with it."
      actions={
        <div className="flex gap-2">
          <Button asChild variant="outline">
            <Link href="/warehouse/store-split">Split a receipt to stores</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/warehouse/transfer-docs">Transfer tax invoices</Link>
          </Button>
        </div>
      }
    />
  );
  if (d.loading) return <div className="flex flex-col gap-6">{header}<Skeleton className="h-32 w-full" aria-busy /></div>;
  const n = d.numbers;
  const couriers = n.openManifestsByCourier.map((c) => `${c.courier} ${c.count}`).join(", ");

  return (
    <div className="flex flex-col gap-6">
      {header}
      <KpiStrip>
        <KpiStripItem tone="warning" label="To put away" value={n.toPutAway} meta="pieces waiting for a bin" attention={n.toPutAway > 0} href="/warehouse/putaway" />
        <KpiStripItem
          tone="info"
          label="Transfers to pick"
          value={n.transfersToPick}
          meta={`${n.openBatches} open batches · Next dispatch: ${n.nextDispatch.day} ${n.nextDispatch.date} (demo)`}
          href="/warehouse/transfer-batches"
        />
        <KpiStripItem tone="info" label="Online orders to pick" value={n.onlineToPick} href="/warehouse/order-picks" />
        <KpiStripItem
          tone="warning"
          label="Packed, not on a manifest"
          value={n.packedNotManifested}
          meta={couriers ? `Open manifests: ${couriers}` : "No open manifests"}
          attention={n.packedNotManifested > 0}
          href="/warehouse/manifests"
        />
        <KpiStripItem
          tone="warning"
          label="Bins breaking their rules"
          value={n.binBreaches}
          meta="over the limit or mixed style and colour"
          attention={n.binBreaches > 0}
          href={d.warehouseId ? recordHref("locations", d.warehouseId) : "/stock/locations"}
        />
        <KpiStripItem tone="info" label="Arrivals waiting" value={n.arrivalsWaiting} meta={`${n.documentsMissing} documents missing`} href="/warehouse/arrivals" />
      </KpiStrip>
    </div>
  );
}
