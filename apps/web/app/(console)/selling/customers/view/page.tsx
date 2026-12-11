"use client";

import { RecordRoute } from "@/src/shell/record-route";

import { CustomerDetail } from "@/src/modules/selling/customers/customer-detail";

export default function Page() {
  return <RecordRoute backHref="/selling/customers" backLabel="Customers" render={(id) => <CustomerDetail id={id} />} />;
}
