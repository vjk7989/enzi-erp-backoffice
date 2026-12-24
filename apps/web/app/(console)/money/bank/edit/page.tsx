"use client";

import { BankForm } from "@/src/modules/money/bank/form";
import { RecordRoute } from "@/src/shell/record-route";

export default function Page() {
  return <RecordRoute backHref="/money/bank" backLabel="Bank and cash" render={(id) => <BankForm id={id} />} />;
}
