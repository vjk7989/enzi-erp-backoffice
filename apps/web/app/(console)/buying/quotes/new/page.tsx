import { QuoteForm } from "@/src/modules/buying/quotes/form";

export default async function Page({ searchParams }: { searchParams: Promise<{ fromRequisition?: string }> }) {
  const { fromRequisition } = await searchParams;
  return <QuoteForm fromRequisition={fromRequisition} />;
}
