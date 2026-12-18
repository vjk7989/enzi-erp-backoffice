import type { Supplier } from "@enzi/domain";
import { StatusPill, statusTone } from "@enzi/ui";

/** On hold and awaiting approval are the amber pills; otherwise active is green. */
export function SupplierStatusPill({ supplier }: { supplier: Pick<Supplier, "status" | "onboarding"> }) {
  if (supplier.status === "on-hold") return <StatusPill tone={statusTone("held")}>On hold</StatusPill>;
  if (supplier.onboarding === "pending") return <StatusPill tone={statusTone("held")}>Awaiting approval</StatusPill>;
  return <StatusPill tone={statusTone("open")}>Active</StatusPill>;
}
