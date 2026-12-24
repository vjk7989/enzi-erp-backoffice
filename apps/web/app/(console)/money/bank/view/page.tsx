"use client";

import { BankDetail } from "@/src/modules/money/bank/detail";
import { RecordRoute } from "@/src/shell/record-route";

export default function Page() {
  return <RecordRoute backHref="/money/bank" backLabel="Bank and cash" render={(id) => <BankDetail id={id} />} />;
}
