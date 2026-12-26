"use client";

import { ACTION_SOURCES } from "@enzi/domain/production/corrective-action";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";

import { ActionForm } from "@/src/modules/making/actions/form";

function Filled() {
  const q = useSearchParams();
  const type = ACTION_SOURCES.find((t) => t === q.get("type"));
  const id = q.get("source");
  return <ActionForm supplier={q.get("supplier") ?? undefined} problem={q.get("problem") ?? undefined} source={type && id ? { type, id } : undefined} />;
}

export default function Page() {
  return (
    <Suspense>
      <Filled />
    </Suspense>
  );
}
