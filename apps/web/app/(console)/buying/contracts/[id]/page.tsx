import { ContractDetail } from "@/src/modules/buying/contracts/contract-detail";

export default async function ContractPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ContractDetail id={id} />;
}
