import { ReturnDetail } from "@/src/modules/buying/returns/return-detail";

export default async function ReturnPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ReturnDetail id={id} />;
}
