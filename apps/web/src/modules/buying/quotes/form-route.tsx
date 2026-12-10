"use client";

import { useSearchParams } from "next/navigation";

import { QuoteForm } from "./form";

/** The new-quote page: `?fromRequisition=` starts it from a requisition (read in the browser, so the page can be exported). */
export function QuoteFormRoute() {
  return <QuoteForm fromRequisition={useSearchParams().get("fromRequisition") ?? undefined} />;
}
