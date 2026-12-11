import { Suspense } from "react";

import { SellingReportsPage } from "@/src/modules/selling/reports/reports-page";

export default function SellingReportsRoute() {
  return (
    <Suspense>
      <SellingReportsPage />
    </Suspense>
  );
}
