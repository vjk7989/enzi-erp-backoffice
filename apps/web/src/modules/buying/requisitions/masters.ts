// Read-only lookups over the demo masters, shared by the requisition, quote and sample screens.
import fx from "@/src/data/seed/fx.json";
import materialRows from "@/src/data/seed/materials.json";
import supplierRows from "@/src/data/seed/suppliers.json";
import userRows from "@/src/data/seed/users.json";

type MaterialRef = { id: string; name: string; colour?: string; uom: "m" | "kg" | "roll" | "pcs" };
type SupplierRef = { id: string; name: string; currency: string };

export const materials = materialRows as MaterialRef[];
export const suppliers = supplierRows as SupplierRef[];

export const materialLabel = (id: string | undefined): string => {
  const m = materials.find((x) => x.id === id);
  return m ? (m.colour ? `${m.name} · ${m.colour}` : m.name) : "A material that is no longer listed";
};

export const supplierName = (id: string): string => suppliers.find((s) => s.id === id)?.name ?? "A supplier that is no longer listed";
export const supplierCurrency = (id: string): string => suppliers.find((s) => s.id === id)?.currency ?? "INR";
export const roleName = (role: string): string => userRows.find((u) => u.role === role)?.name ?? "Nobody yet";
export const userName = (id: string): string => userRows.find((u) => u.id === id)?.name ?? "Someone who has left";

/** Rupees per one unit of a currency, from the newest rate in the demo FX table. */
export function fxToInr(currency: string): number {
  if (currency === "INR") return 1;
  const rates = fx.filter((r) => r.from === currency && r.to === "INR").sort((a, b) => b.date.localeCompare(a.date));
  return rates[0]?.rate ?? 1;
}

/** Today's date on the local calendar as YYYY-MM-DD (not UTC, which can be a day off). Swap for `localToday` from @enzi/domain when it lands. */
export const today = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
