import { Suspense } from "react";

import { ArrivalForm } from "@/src/modules/warehouse/arrivals/arrival-form";

export default function NewArrivalPage() {
  return (
    <Suspense>
      <ArrivalForm />
    </Suspense>
  );
}
