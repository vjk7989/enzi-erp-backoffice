"use client";

import { RecordRoute } from "@/src/shell/record-route";

import { SupplierForm } from "@/src/modules/buying/suppliers/supplier-form";

export default function Page() {
  return <RecordRoute backHref="/buying/suppliers" backLabel="Suppliers" render={(id) => <SupplierForm id={id} />} />;
}
