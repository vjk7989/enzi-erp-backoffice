import { Suspense } from "react";

import { SessionsList } from "@/src/modules/selling/till/sessions-list";

export default function Page() {
  return (
    <Suspense>
      <SessionsList />
    </Suspense>
  );
}
