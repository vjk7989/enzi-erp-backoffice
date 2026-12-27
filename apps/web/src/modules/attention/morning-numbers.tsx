"use client";

import { localToday } from "@enzi/domain/dates";
import { skusOf } from "@enzi/domain/product/style";
import { KpiStrip, KpiStripItem, Skeleton, formatINR } from "@enzi/ui";
import { useSession } from "@/src/data/session";
import { ALL_ROWS, poHooks } from "@/src/modules/buying/purchase-orders/data";
import { useMasters } from "@/src/modules/buying/masters";
import { addDays, returnsRate, salesByChannel, unshippedOrders } from "@/src/modules/selling/reports/aggregate";
import { useSellingData } from "@/src/modules/selling/reports/use-selling-data";
import { ALL as ALL_LEVELS, levelHooks } from "@/src/modules/stock/levels/data";
import { useMovements } from "@/src/modules/stock/ledger/data";
import { stockOuts } from "@/src/modules/stock/reports/aggregate";
import { ALL as ALL_STYLES, stylesHooks } from "@/src/modules/stock/styles/data";
import { buyingOverview } from "./buying-numbers";
import { seesEveryonesItems } from "./engine";

const LINKS = {
  sales: "/selling/reports?report=daily-sales",
  stockOuts: "/stock/reports?report=stock-outs",
  notShipped: "/selling/orders?chip=not-shipped",
  latePos: "/buying",
  returns: "/selling/reports?report=returns",
} as const;

/** The five numbers the founder and auditor look at first: yesterday's sales, stock-outs, unshipped orders, late POs, returns rate. */
export function MorningNumbers() {
  const { user } = useSession();
  return seesEveryonesItems(user) ? <Tiles /> : null;
}

function Tiles() {
  const d = useSellingData();
  const pos = poHooks.useList(ALL_ROWS);
  const movements = useMovements();
  const levels = levelHooks.useList(ALL_LEVELS);
  const styles = stylesHooks.useList(ALL_STYLES);
  const m = useMasters();

  if (d.loading || pos.isPending || movements.isPending || levels.isPending || styles.isPending || m.loading) {
    return <Skeleton className="h-24 w-full" aria-busy aria-label="Morning numbers" />;
  }

  const today = localToday();
  const yesterday = addDays(today, -1);
  const sales = salesByChannel(d.invoices, d.notes, yesterday, yesterday);
  const online = sales.filter((r) => r.channel === "W").reduce((s, r) => s + r.net, 0);
  const business = sales.find((r) => r.channel === "B")!;
  const store = sales.filter((r) => r.channel !== "W" && r.channel !== "B").reduce((s, r) => s + r.net, 0);
  // businesses get their own part, only on a day with an invoice or a credit note for one
  const businessPart = business.gross || business.credit ? ` · Business ${formatINR(business.net)}` : "";
  const outs = stockOuts(
    movements.data ?? [],
    m.locations.filter((l) => l.kind === "store" && l.status !== "inactive").map((l) => l.id),
    (styles.data?.items ?? []).filter((s) => s.status === "active").flatMap(skusOf).map((k) => k.id),
    levels.data?.items ?? [],
  ).length;
  const unshipped = unshippedOrders(d.orders, d.status, today, "", "").length;
  const late = buyingOverview({ pos: pos.data?.items ?? [], rfqs: [], requisitions: [], awaitingDecision: 0 }, today).late.length;
  const rate = returnsRate(d.returns, d.shipments, today);

  return (
    <section aria-label="Morning numbers" className="mt-6">
      <KpiStrip>
        <KpiStripItem tone="info" label="Yesterday's sales" value={formatINR(store + online + business.net)} meta={`Store ${formatINR(store)} · Online ${formatINR(online)}${businessPart}`} href={LINKS.sales} />
        <KpiStripItem tone="warning" label="Stock-outs now" value={outs} attention={outs > 0} meta="SKUs at 0 ready in a store" href={LINKS.stockOuts} />
        <KpiStripItem tone="warning" label="Orders not shipped" value={unshipped} attention={unshipped > 0} href={LINKS.notShipped} />
        <KpiStripItem tone="warning" label="Late POs" value={late} attention={late > 0} href={LINKS.latePos} />
        <KpiStripItem
          tone="info"
          label="Returns rate, 30 days"
          value={rate.shipped === 0 ? "—" : `${(rate.rate * 100).toFixed(1)}%`}
          meta={`${rate.returned} of ${rate.shipped} pieces`}
          href={LINKS.returns}
        />
      </KpiStrip>
    </section>
  );
}
