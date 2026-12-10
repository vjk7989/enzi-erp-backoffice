"use client";

import { RecordRoute } from "@/src/shell/record-route";

import { SupplierDetail } from "@/src/modules/buying/suppliers/supplier-detail";

export default function Page() {
  return <RecordRoute backHref="/buying/suppliers" backLabel="Suppliers" render={(id) => <SupplierDetail id={id} />} />;
}
