"use client";

import { ExpenseDetail } from "@/src/modules/money/expenses/expense-detail";
import { RecordRoute } from "@/src/shell/record-route";

export default function Page() {
  return <RecordRoute backHref="/money/expenses" backLabel="Direct expenses" render={(id) => <ExpenseDetail id={id} />} />;
}
