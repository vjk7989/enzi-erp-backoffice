import { Suspense } from "react";
import { IncomingForm } from "@/src/modules/buying/shipments/form";

export default function NewIncomingShipmentPage() {
  return (
    <Suspense>
      <IncomingForm />
    </Suspense>
  );
}
