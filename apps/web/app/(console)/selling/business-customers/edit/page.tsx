"use client";

import { RecordRoute } from "@/src/shell/record-route";

import { BusinessCustomerForm } from "@/src/modules/selling/business-customers/form";

export default function Page() {
  return <RecordRoute backHref="/selling/business-customers" backLabel="Business customers" render={(id) => <BusinessCustomerForm id={id} />} />;
}
