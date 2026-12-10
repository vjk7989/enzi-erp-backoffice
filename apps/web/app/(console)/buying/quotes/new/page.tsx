import { Suspense } from "react";

import { QuoteFormRoute } from "@/src/modules/buying/quotes/form-route";

export default function Page() {
  return (
    <Suspense>
      <QuoteFormRoute />
    </Suspense>
  );
}
