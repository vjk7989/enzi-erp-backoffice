import {
  CompanySchema,
  FxRateSchema,
  LocationSchema,
  type Company,
  type FxRate,
  type Location,
} from "@enzi/domain";
import { latestRateToInr } from "@enzi/domain/procurement/purchase-order";
import { useMemo } from "react";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import companies from "@/src/data/seed/companies.json";
import fx from "@/src/data/seed/fx.json";
import locations from "@/src/data/seed/locations.json";
import users from "@/src/data/seed/users.json";
import { materialHooks } from "./materials/data";
import { supplierHooks } from "./suppliers/data";

// Suppliers and materials are owned by their own modules; the locations repository is shared with Stock (which edits it), and companies and exchange rates have no screen yet, so their repositories live here.
export const locationRepo = createLocalRepository<Location>({ name: "locations", schema: LocationSchema, seed: locations as never, version: 3 });
export const locationHooks = createEntityHooks("locations", locationRepo);
export const companyRepo = createLocalRepository<Company>({ name: "companies", schema: CompanySchema, seed: companies as never, version: 1 });
export const companyHooks = createEntityHooks("companies", companyRepo);
export const fxRepo = createLocalRepository<FxRate>({ name: "fx", schema: FxRateSchema, seed: fx as never, version: 1 });
const fxHooks = createEntityHooks("fx", fxRepo);

const ALL = { pageSize: 10_000 };

export const userName = (id: string) => users.find((u) => u.id === id)?.name ?? "Someone";
export const roleName = (role: string) => users.find((u) => u.role === role)?.name ?? "Nobody yet";

/** The master records the Buying screens look names up in, read from the same repositories the master screens edit. */
export function useMasters() {
  const s = supplierHooks.useList(ALL);
  const m = materialHooks.useList(ALL);
  const l = locationHooks.useList(ALL);
  const c = companyHooks.useList(ALL);
  const f = fxHooks.useList(ALL);
  const loading = [s, m, l, c, f].some((q) => q.isLoading);
  // Stable identity: the object only changes when the underlying lists do.
  return useMemo(() => {
    const suppliers = s.data?.items ?? [];
    const materials = m.data?.items ?? [];
    const locations = l.data?.items ?? [];
    const companies = c.data?.items ?? [];
    const rates = f.data?.items ?? [];
    const supplier = (id: string) => suppliers.find((x) => x.id === id);
    const material = (id: string) => materials.find((x) => x.id === id);
    return {
      loading,
      suppliers,
      materials,
      locations,
      companies,
      fx: rates,
      supplier,
      material,
      location: (id: string) => locations.find((x) => x.id === id),
      company: (id: string) => companies.find((x) => x.id === id),
      /** "Single jersey 180 gsm · Ember" */
      materialLabel: (id: string | undefined) => {
        const x = id ? material(id) : undefined;
        return x ? (x.colour ? `${x.name} · ${x.colour}` : x.name) : "A material that is no longer listed";
      },
      supplierName: (id: string) => supplier(id)?.name ?? "A supplier that is no longer listed",
      supplierCurrency: (id: string) => supplier(id)?.currency ?? "INR",
      /** Rupees per one unit of a currency, from the newest rate. */
      fxToInr: (currency: string) => latestRateToInr(rates, currency) ?? 1,
    };
  }, [loading, s.data, m.data, l.data, c.data, f.data]);
}
