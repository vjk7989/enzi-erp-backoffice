"use client";

import { findBySource, sourceKey } from "@enzi/domain/finance/journal";
import { conversionKind } from "@enzi/domain/stock/conversion";
import { Card, CardContent, CardHeader, CardTitle, DetailPanel, SimpleTable, formatDateTime } from "@enzi/ui";
import Link from "next/link";
import { journalHooks } from "../../money/data";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { gateFor } from "@/src/shell/record-gate";
import { useMovements } from "../ledger/data";
import { locationHooks } from "../locations/data";
import { skuLabel, stylesHooks } from "../styles/data";
import { ALL, conversionHooks, rupees } from "./data";

const back = { label: "Stock · Conversions", href: "/stock/conversions" };

export function ConversionDetail({ id }: { id: string }) {
  const { data: conv, isPending } = conversionHooks.useOne(id);
  const styles = stylesHooks.useList(ALL).data?.items ?? [];
  const places = locationHooks.useList(ALL).data?.items ?? [];
  const movements = useMovements().data ?? [];
  const journals = journalHooks.useList(ALL).data?.items ?? [];

  const gate = gateFor({ id, isPending, record: conv, noun: "conversion", back, loading: { eyebrow: "Stock", title: "Conversion" } });
  if (gate || !conv) return gate;

  const kind = conversionKind(conv);
  const journal = findBySource(journals, sourceKey("stock-conversion", conv.id));
  const place = places.find((p) => p.id === conv.locationId)?.name ?? conv.locationId;
  const moved = movements.filter((m) => m.refType === "conversion" && m.refId === conv.id).sort((a, b) => a.qty - b.qty);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Conversion" title={conv.number} subtitle={`${kind} at ${place}`} back={back} />
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Stock moved</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <SimpleTable
              caption="Stock moved"
              columns={[
                { key: "item", header: "Item" },
                { key: "bin", header: "Bin" },
                { key: "qty", header: "Pieces", align: "right" },
              ]}
              rows={moved.map((m) => ({ item: skuLabel(m.skuId, styles), bin: m.binId ?? "No bin", qty: `${m.qty > 0 ? "+" : ""}${m.qty}` }))}
            />
          </CardContent>
        </Card>
        <DetailPanel
          title="Details"
          items={[
            { label: "Number", value: conv.number },
            { label: "Kind", value: kind },
            { label: "Place", value: place },
            { label: "Date", value: formatDateTime(conv.at) },
            { label: "Posted by", value: conv.by },
            { label: "Note", value: conv.note || "None" },
            { label: "Extra cost", value: rupees(conv.extraCost) },
            {
              label: "Money",
              value: journal ? (
                <Link href={recordHref("journals", journal.number)} className="text-primary-text underline">
                  {journal.number}
                </Link>
              ) : (
                "Waiting for the next Money posting run."
              ),
            },
          ]}
        />
      </div>
    </div>
  );
}
