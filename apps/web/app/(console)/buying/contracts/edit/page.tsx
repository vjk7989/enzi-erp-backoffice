"use client";

import { RecordRoute } from "@/src/shell/record-route";

import { ContractForm } from "@/src/modules/buying/contracts/contract-form";

export default function Page() {
  return <RecordRoute backHref="/buying/contracts" backLabel="Contracts" render={(id) => <ContractForm id={id} />} />;
}
