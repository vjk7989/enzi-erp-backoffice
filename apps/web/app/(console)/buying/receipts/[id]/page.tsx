import { ReceiptDetail } from "@/src/modules/buying/receipts/receipt-detail";

export default async function ReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <ReceiptDetail id={id} />
  );
}
