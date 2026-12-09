import { MaterialForm } from "@/src/modules/buying/materials/material-form";

export default async function EditMaterialPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <MaterialForm id={id} />;
}
