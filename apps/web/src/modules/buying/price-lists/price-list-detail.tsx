"use client";

import { localToday } from "@enzi/domain/dates";
import { priceStatus } from "@enzi/domain/procurement/price-list";
import { Button, ConfirmDialog, DetailPanel, EmptyState, Skeleton, toast } from "@enzi/ui";
import Link from "next/link";
import { useSession } from "@/src/data/session";
import { editHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { formatDay } from "../contracts/format";
import { useMasters } from "../masters";
import { formatRate } from "../purchase-orders/format";
import { canManagePriceLists } from "../templates/access";
import { priceListHooks } from "./data";
import { PriceStatusPill } from "./status-pill";

export function PriceListDetail({ id }: { id: string }) {
  const { user } = useSession();
  const m = useMasters();
  const { data: p, isPending } = priceListHooks.useOne(id);
  const update = priceListHooks.useUpdate();

  if (isPending || m.loading) return <Skeleton className="h-40 w-full" aria-busy />;
  if (!p) {
    return <EmptyState title="We could not find this rate." action={<Link href="/buying/price-lists" className="text-sm font-medium text-primary-text underline">Back to price lists</Link>} />;
  }
  const today = localToday();
  const status = priceStatus(p, today);
  const manage = canManagePriceLists(user);
  const expire = async () => {
    await update.mutateAsync({ id: p.id, patch: { validTo: today } });
    toast("The rate ends today.");
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={m.supplierName(p.supplierId)}
        title={`${m.materialLabel(p.materialId)} at ${formatRate(p.rate, p.currency)}`}
        subtitle={p.validTo ? `Valid ${formatDay(p.validFrom)} to ${formatDay(p.validTo)}.` : `Valid from ${formatDay(p.validFrom)}, with no end date.`}
        back={{ label: "Buying · Price lists", href: "/buying/price-lists" }}
        actions={
          <>
            <PriceStatusPill status={status} />
            {manage && (
              <Button asChild>
                <Link href={editHref("price-lists", p.id)}>Edit rate</Link>
              </Button>
            )}
            {manage && status === "active" && (!p.validTo || p.validTo > today) && (
              <ConfirmDialog
                trigger={<Button variant="outline">End this rate today</Button>}
                title="End this rate today?"
                description="New orders stop using it from tomorrow. Orders already placed keep their rate."
                confirmLabel="End this rate"
                onConfirm={expire}
              />
            )}
          </>
        }
      />
      <div className="max-w-md">
        <DetailPanel
          title="Details"
          items={[
            { label: "Supplier", value: m.supplierName(p.supplierId) },
            { label: "Material", value: m.materialLabel(p.materialId) },
            { label: "Rate", value: formatRate(p.rate, p.currency) },
            { label: "From quantity", value: p.minQty === undefined ? "Any quantity" : String(p.minQty) },
            { label: "Smallest order", value: p.moq === undefined ? "None" : String(p.moq) },
            { label: "Valid from", value: formatDay(p.validFrom) },
            { label: "Valid to", value: p.validTo ? formatDay(p.validTo) : "No end date" },
          ]}
        />
      </div>
    </div>
  );
}
