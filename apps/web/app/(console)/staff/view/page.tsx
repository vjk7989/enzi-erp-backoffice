"use client";

import { RecordRoute } from "@/src/shell/record-route";

import { StaffRecord } from "@/src/modules/staff/record";

export default function Page() {
  return <RecordRoute backHref="/staff" backLabel="Staff" render={(id) => <StaffRecord id={id} />} />;
}
