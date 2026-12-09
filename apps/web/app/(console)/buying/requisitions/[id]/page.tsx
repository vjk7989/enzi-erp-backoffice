import { RequisitionDetail } from "@/src/modules/buying/requisitions/detail";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <RequisitionDetail id={id} />;
}
