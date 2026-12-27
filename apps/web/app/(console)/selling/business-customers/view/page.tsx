"use client";

import { RecordRoute } from "@/src/shell/record-route";

import { BusinessCustomerDetail } from "@/src/modules/selling/business-customers/detail";

export default function Page() {
  return <RecordRoute backHref="/selling/business-customers" backLabel="Business customers" render={(id) => <BusinessCustomerDetail id={id} />} />;
}
