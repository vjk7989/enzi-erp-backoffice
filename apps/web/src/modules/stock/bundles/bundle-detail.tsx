"use client";

import { bundleAvailable, bundleMoney, bundleMrp, bundleSplit } from "@enzi/domain/product/bundle";
import { skusOf } from "@enzi/domain/product/style";
import { Button, DetailPanel, SimpleTable } from "@enzi/ui";
import Link from "next/link";
import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";
import { gateFor } from "@/src/shell/record-gate";
import { useMovements } from "../ledger/data";
import { locationHooks, ALL as PLACES } from "../locations/data";
import { canManageStyles } from "../styles/access";
import { ALL, skuLabel, stylesHooks } from "../styles/data";
import { bundleHooks } from "./data";

const back = { label: "Back to bundles", href: "/stock/bundles" };

export function BundleDetail({ id }: { id: string }) {
  const { user } = useSession();
  const { data: bundle, isPending } = bundleHooks.useOne(id);
  const stylesList = stylesHooks.useList(ALL);
  const places = locationHooks.useList(PLACES).data?.items ?? [];
  const movements = useMovements().data;

  const gate = gateFor({ id, isPending: isPending || stylesList.isPending, record: bundle, noun: "bundle", back, loading: { eyebrow: "Stock", title: "Bundle" } });
  if (gate || !bundle) return gate;

  const styles = stylesList.data?.items ?? [];
  const known = new Set(styles.flatMap(skusOf).map((s) => s.id));
  // A style edit can take a colour or size away; then no share can be worked out.
  const shares = bundle.skuIds.every((s) => known.has(s)) ? bundleSplit(bundle, styles) : undefined;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Bundle"
        title={bundle.name}
        back={back}
        actions={
          canManageStyles(user) && (
            <Button asChild>
              <Link href={`/stock/bundles/edit?id=${encodeURIComponent(bundle.id)}`}>Edit</Link>
            </Button>
          )
        }
      />
      <DetailPanel
        title="Details"
        items={[
          { label: "Code", value: bundle.code },
          { label: "Name", value: bundle.name },
          { label: "Price", value: bundleMoney(bundle.price) },
          { label: "Status", value: bundle.status === "active" ? "Active" : "Discontinued" },
        ]}
      />
      <h2 className="text-lg font-semibold">Items</h2>
      <SimpleTable
        caption="Items"
        columns={[
          { key: "item", header: "Item" },
          { key: "mrp", header: "MRP", align: "right" },
          { key: "share", header: "Share of the bundle price", align: "right" },
        ]}
        rows={bundle.skuIds.map((skuId, i) => ({
          item: skuLabel(skuId, styles),
          mrp: shares ? bundleMoney(shares[i]!.listPrice) : "Not known",
          share: shares ? bundleMoney(shares[i]!.unitPrice) : "Not known",
        }))}
        footer={[{ item: "Total", mrp: bundleMoney(bundleMrp(bundle.skuIds, styles)), share: bundleMoney(bundle.price) }]}
      />
      <h2 className="text-lg font-semibold">Can sell now</h2>
      <SimpleTable
        caption="Can sell now"
        columns={[
          { key: "store", header: "Store" },
          { key: "qty", header: "Bundles", align: "right" },
        ]}
        rows={places
          .filter((l) => l.kind === "store")
          .map((l) => ({ store: l.name, qty: movements ? bundleAvailable(bundle, movements, l.id) : "" }))}
      />
    </div>
  );
}
