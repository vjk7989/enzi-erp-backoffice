import type { Material } from "../masters";
import { issuedQty } from "../procurement/work-order";
import type { PurchaseOrder } from "../procurement/purchase-order";
import { explodeBom } from "./bom";
import type { ProductionOrder } from "./order";
import type { TechPack } from "./tech-pack";

export interface MaterialNeed {
  materialId: string;
  locationId: string;
  qty: number;
  /** Production order numbers that add to this need, sorted. */
  orders: string[];
}

type NeedOrder = Pick<ProductionOrder, "number" | "poId" | "status" | "fabricBy" | "colourCode" | "techPackId" | "sizeRatio">;
type NeedPo = Pick<PurchaseOrder, "id" | "status" | "deliverToId" | "components" | "issues" | "lines">;

const NOT_OPEN = ["cancelled", "received", "closed"];
/** Never -0, 3 decimals. */
const r3 = (n: number) => Math.round(n * 1000) / 1000 || 0;

/**
 * The material ENZI still has to hand over to factories for open production orders: what the pinned tech pack needs
 * for the order, only the materials on the job-work PO's components, less what was already issued. Sits at the PO's delivery place.
 */
export function productionNeeds(i: {
  orders: readonly NeedOrder[];
  pos: readonly NeedPo[];
  techPacks: readonly Pick<TechPack, "id" | "bom">[];
  materials: readonly Material[];
}): { needs: MaterialNeed[]; problems: string[] } {
  const sums = new Map<string, { materialId: string; locationId: string; qty: number; orders: Set<string> }>();
  const problems: string[] = [];
  const kindOf = new Map(i.materials.map((m) => [m.id, m.kind]));
  for (const o of [...i.orders].sort((a, b) => a.number.localeCompare(b.number))) {
    if (o.status !== "planned" && o.status !== "in-production") continue;
    const po = i.pos.find((p) => p.id === o.poId);
    if (!po || NOT_OPEN.includes(po.status) || o.fabricBy === "factory") continue;
    const left = `${o.number} is left out of production needs:`;
    const pack = i.techPacks.find((t) => t.id === o.techPackId);
    if (!pack) {
      problems.push(`${left} its tech pack is not loaded.`);
      continue;
    }
    const pieces = o.sizeRatio.reduce((n, s) => n + s.qty, 0);
    const { lines, problem } = explodeBom(pack.bom, o.colourCode, i.materials, pieces);
    if (problem) {
      problems.push(`${left} ${problem}`);
      continue;
    }
    for (const c of po.components ?? []) {
      const leaf = lines.find((l) => l.materialId === c.materialId);
      if (!leaf || kindOf.get(leaf.materialId) === "garment" || kindOf.get(leaf.materialId) === "service") continue;
      const qty = r3(Math.max(0, leaf.qty - issuedQty(po, leaf.materialId)));
      if (qty <= 0) continue;
      const key = `${po.deliverToId}|${leaf.materialId}`;
      const s = sums.get(key) ?? { materialId: leaf.materialId, locationId: po.deliverToId, qty: 0, orders: new Set<string>() };
      s.qty += qty;
      s.orders.add(o.number);
      sums.set(key, s);
    }
  }
  const needs = [...sums.values()].map((s) => ({ materialId: s.materialId, locationId: s.locationId, qty: r3(s.qty), orders: [...s.orders].sort() }));
  return { needs, problems };
}
