"use client";

import { can } from "@enzi/domain/access";
import { ARRIVAL_DOCUMENTS, arrivalStatus, missingDocuments } from "@enzi/domain/warehouse/arrival";
import { Button, DetailPanel, EmptyState, Skeleton, StatusPill, formatDate } from "@enzi/ui";
import Link from "next/link";
import { useSession } from "@/src/data/session";
import { ALL_ROWS, poHooks } from "@/src/modules/buying/purchase-orders/data";
import { receiptHooks } from "@/src/modules/buying/receipts/data";
import { PageHeader } from "@/src/shell/page-header";
import { arrivalHooks } from "./data";
import { PackingScan } from "./packing-scan";

const back = { label: "Warehouse · Arrivals", href: "/warehouse/arrivals" };

export function ArrivalDetail({ id }: { id: string }) {
  const { user } = useSession();
  const { data: arrival, isLoading } = arrivalHooks.useOne(id);
  const { data: receipts } = receiptHooks.useList(ALL_ROWS);
  const { data: pos } = poHooks.useList(ALL_ROWS);

  if (isLoading || !receipts || !pos) return <Skeleton className="h-64 w-full" aria-busy />;
  if (!arrival) {
    return <EmptyState title="We could not find this arrival." action={<Button asChild variant="outline"><Link href={back.href}>Back to arrivals</Link></Button>} />;
  }

  const status = arrivalStatus(arrival, receipts.items);
  const missing = missingDocuments(arrival);
  const po = pos.items.find((p) => p.id === arrival.poId);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Arrival"
        title={arrival.number}
        subtitle={po ? `For order ${po.number}` : undefined}
        back={back}
        actions={
          can(user, "receipt.post") && status === "arrived" ? (
            <Button asChild>
              <Link href={`/buying/receipts/new?po=${encodeURIComponent(arrival.poId)}&arrival=${encodeURIComponent(arrival.id)}`}>Receive goods</Link>
            </Button>
          ) : undefined
        }
      />
      <StatusPill tone={status === "received" ? "green" : "neutral"}>{status === "received" ? "Received" : "Waiting to receive"}</StatusPill>
      {missing.length > 0 && (
        <div role="status" className="rounded-md bg-status-amber px-4 py-3 text-sm text-status-amber-foreground">
          <p className="font-semibold">Documents missing</p>
          <ul className="mt-1 list-disc pl-5">
            {missing.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
        </div>
      )}
      <PackingScan arrival={arrival} po={po} status={status} />
      <DetailPanel
        title="Gate entry"
        items={[
          { label: "Arrived", value: formatDate(arrival.arrivedAt.slice(0, 10)) },
          { label: "Order", value: po?.number ?? "—" },
          { label: "Vehicle", value: arrival.vehicleNo },
          { label: "Carrier", value: arrival.carrier },
          { label: "LR or airway bill", value: arrival.lrAwbNo },
          { label: "Bill of entry", value: arrival.billOfEntryNo ?? "—" },
          { label: "Cartons", value: arrival.cartons },
          ...ARRIVAL_DOCUMENTS.map((d) => ({ label: d.label, value: arrival.documents[d.key] ? "Received" : "Missing" })),
          ...(arrival.note ? [{ label: "Note", value: arrival.note }] : []),
        ]}
      />
    </div>
  );
}
