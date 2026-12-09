import { ContractForm } from "@/src/modules/buying/contracts/contract-form";

export default async function EditContractPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ContractForm id={id} />;
}
