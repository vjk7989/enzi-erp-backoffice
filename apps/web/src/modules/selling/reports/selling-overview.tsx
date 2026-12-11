"use client";

import { canSee } from "@enzi/domain/access";
import { localToday } from "@enzi/domain/dates";
import { KpiStrip, KpiStripItem, Skeleton, formatINR } from "@enzi/ui";
import { useSession } from "@/src/data/session";
import { AccessDenied } from "@/src/shell/access-denied";
import { PageHeader } from "@/src/shell/page-header";
import { addDays, CHANNELS, openDifferences, returnsRate, salesByChannel, unshippedOrders } from "./aggregate";
import { sessionsVisibleTo } from "../till/sessions-list";
import { useSellingData } from "./use-selling-data";

export const TILE_LINKS = {
  sales: "/selling/reports?report=daily-sales",
  notShipped: "/selling/orders?chip=not-shipped",
  returns: "/selling/reports?report=returns",
  differences: "/selling/till-sessions?chip=difference",
} as const;

export function SellingOverview() {
  const { user } = useSession();
  const d = useSellingData();
  if (!canSee(user, "selling")) return <AccessDenied area="Selling" />;

  const today = localToday();
  const week = addDays(today, -6);
  const now = salesByChannel(d.invoices, d.notes, today, today);
  const last7 = salesByChannel(d.invoices, d.notes, week, today);
  const unshipped = unshippedOrders(d.orders, d.status, today, "", "");
  const rate = returnsRate(d.returns, d.shipments, today);
  const diffs = openDifferences(sessionsVisibleTo(user, d.sessions));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Selling" title="Overview" subtitle="Sales by channel, orders waiting to ship, returns and till differences." />
      {d.loading ? (
        <Skeleton className="h-32 w-full" aria-busy />
      ) : (
        <>
          <section aria-label="Sales by channel">
            <h2 className="mb-3 font-display text-lg font-semibold">Sales by channel</h2>
            <KpiStrip>
              {CHANNELS.map((c, i) => (
                <KpiStripItem key={c.key} tone="info" label={c.label} value={formatINR(now[i].net)} meta={`${formatINR(last7[i].net)} in the last 7 days`} href={TILE_LINKS.sales} />
              ))}
            </KpiStrip>
            <p className="mt-2 text-xs text-muted-foreground">Today, net of credit notes, including GST.</p>
          </section>
          <KpiStrip>
            <KpiStripItem
              tone="warning"
              label="Orders not yet shipped"
              value={unshipped.length}
              meta={`${formatINR(unshipped.reduce((s, r) => s + r.paid, 0))} paid`}
              attention={unshipped.length > 0}
              href={TILE_LINKS.notShipped}
            />
            <KpiStripItem
              tone="info"
              label="Returns rate, 30 days"
              value={rate.shipped === 0 ? "-" : `${(rate.rate * 100).toFixed(1)}%`}
              meta={`${rate.returned} returned of ${rate.shipped} shipped pieces, web`}
              href={TILE_LINKS.returns}
            />
            <KpiStripItem
              tone="warning"
              label="Open till differences"
              value={diffs.length}
              meta="closed, not yet reviewed"
              attention={diffs.length > 0}
              href={TILE_LINKS.differences}
            />
          </KpiStrip>
        </>
      )}
    </div>
  );
}
