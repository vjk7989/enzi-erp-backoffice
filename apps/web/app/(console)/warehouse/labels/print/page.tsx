"use client";

import { Suspense } from "react";
import { LabelSheet } from "@/src/modules/warehouse/labels/label-sheet";

export default function Page() {
  return (
    <Suspense>
      <LabelSheet />
    </Suspense>
  );
}
