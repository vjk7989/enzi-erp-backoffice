import { SupplierForm } from "@/src/modules/buying/suppliers/supplier-form";

export default async function EditSupplierPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <SupplierForm id={id} />;
}
