"use client";

import { RecordRoute } from "@/src/shell/record-route";

import { StaffForm } from "@/src/modules/staff/record";

export default function Page() {
  return <RecordRoute backHref="/staff" backLabel="Staff" render={(id) => <StaffForm id={id} />} />;
}
