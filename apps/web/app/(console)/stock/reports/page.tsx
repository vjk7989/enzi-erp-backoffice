import { Suspense } from "react";

import { StockReportsPage } from "@/src/modules/stock/reports/reports-page";

export default function StockReportsRoute() {
  return (
    <Suspense>
      <StockReportsPage />
    </Suspense>
  );
}
