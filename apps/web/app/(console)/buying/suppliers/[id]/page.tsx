import { SupplierDetail } from "@/src/modules/buying/suppliers/supplier-detail";

export default async function SupplierPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <SupplierDetail id={id} />;
}
