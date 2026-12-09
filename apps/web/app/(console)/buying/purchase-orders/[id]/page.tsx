import { PurchaseOrderDetail } from "@/src/modules/buying/purchase-orders/po-detail";

export default async function PurchaseOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <PurchaseOrderDetail id={id} />
  );
}
