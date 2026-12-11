import { Suspense } from "react";

import { TransferForm } from "@/src/modules/stock/transfers/transfer-form";

export default function NewTransferPage() {
  return (
    <Suspense>
      <TransferForm />
    </Suspense>
  );
}
