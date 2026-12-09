import type { Supplier } from "@enzi/domain";
import { StatusPill, statusTone } from "@enzi/ui";

/** Active is green; on hold is the amber pill. */
export function SupplierStatusPill({ supplier }: { supplier: Pick<Supplier, "status"> }) {
  return supplier.status === "on-hold" ? (
    <StatusPill tone={statusTone("held")}>On hold</StatusPill>
  ) : (
    <StatusPill tone={statusTone("open")}>Active</StatusPill>
  );
}
