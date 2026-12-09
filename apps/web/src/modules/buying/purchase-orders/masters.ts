import {
  CompanySchema,
  FxRateSchema,
  LocationSchema,
  MaterialSchema,
  SupplierSchema,
  type Company,
  type FxRate,
  type Location,
  type Material,
  type Supplier,
} from "@enzi/domain";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import companies from "@/src/data/seed/companies.json";
import fx from "@/src/data/seed/fx.json";
import locations from "@/src/data/seed/locations.json";
import materials from "@/src/data/seed/materials.json";
import suppliers from "@/src/data/seed/suppliers.json";
import users from "@/src/data/seed/users.json";

// Seed JSON is typed as plain strings; the repository validates it against the schema on load.
const supplierHooks = createEntityHooks(
  "suppliers",
  createLocalRepository<Supplier>({ name: "suppliers", schema: SupplierSchema, seed: suppliers as never, version: 1 }),
);
const materialHooks = createEntityHooks(
  "materials",
  createLocalRepository<Material>({ name: "materials", schema: MaterialSchema, seed: materials as never, version: 1 }),
);
const locationHooks = createEntityHooks(
  "locations",
  createLocalRepository<Location>({ name: "locations", schema: LocationSchema, seed: locations as never, version: 1 }),
);
const companyHooks = createEntityHooks(
  "companies",
  createLocalRepository<Company>({ name: "companies", schema: CompanySchema, seed: companies as never, version: 1 }),
);
const fxHooks = createEntityHooks(
  "fx",
  createLocalRepository<FxRate>({ name: "fx", schema: FxRateSchema, seed: fx as never, version: 1 }),
);

const ALL = { pageSize: 500 };

export const userName = (id: string) => users.find((u) => u.id === id)?.name ?? "Someone";

/** The master records the Buying screens look names up in. */
export function useMasters() {
  const s = supplierHooks.useList(ALL);
  const m = materialHooks.useList(ALL);
  const l = locationHooks.useList(ALL);
  const c = companyHooks.useList(ALL);
  const f = fxHooks.useList(ALL);
  const suppliers = s.data?.items ?? [];
  const materials = m.data?.items ?? [];
  const locations = l.data?.items ?? [];
  const companies = c.data?.items ?? [];
  return {
    loading: [s, m, l, c, f].some((q) => q.isLoading),
    suppliers,
    materials,
    locations,
    companies,
    fx: f.data?.items ?? [],
    supplier: (id: string) => suppliers.find((x) => x.id === id),
    material: (id: string) => materials.find((x) => x.id === id),
    location: (id: string) => locations.find((x) => x.id === id),
    company: (id: string) => companies.find((x) => x.id === id),
  };
}
