"use client";

import { RecordRoute } from "@/src/shell/record-route";

import { ContractDetail } from "@/src/modules/buying/contracts/contract-detail";

export default function Page() {
  return <RecordRoute backHref="/buying/contracts" backLabel="Contracts" render={(id) => <ContractDetail id={id} />} />;
}
