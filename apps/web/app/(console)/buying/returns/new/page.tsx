import { Suspense } from "react";

import { ReturnForm } from "@/src/modules/buying/returns/return-form";

export default function NewReturnPage() {
  return (
    <Suspense>
      <ReturnForm />
    </Suspense>
  );
}
