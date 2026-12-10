import type { Material, Supplier, UserRole } from "@enzi/domain";
import { canSee } from "@enzi/domain/access";
import type { PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import type { Rfq } from "@enzi/domain/procurement/quote-request";
import type { Requisition } from "@enzi/domain/procurement/requisition";
import type { Sample } from "@enzi/domain/procurement/sample";
import { recordHref } from "@/src/shell/links";

export interface SearchData {
  pos: PurchaseOrder[];
  suppliers: Supplier[];
  materials: Material[];
  requisitions: Requisition[];
  rfqs: Rfq[];
  samples: Sample[];
}

export interface SearchResult {
  id: string;
  group: string;
  label: string;
  sub: string;
  href: string;
}

export const PER_GROUP = 5;

const materialText = (m: Pick<Material, "name" | "colour"> | undefined) => (m ? (m.colour ? `${m.name} in ${m.colour}` : m.name) : "");

/** Lower case with accents removed, so "como" finds "Comò". */
const fold = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

const matches = (needle: string, ...fields: (string | undefined)[]) => fields.some((f) => f !== undefined && fold(f).includes(needle));

/** Matches across orders, suppliers, materials, requisitions, quote requests and samples; up to five per group. */
export function searchAll(d: SearchData, query: string, user: { role: UserRole; status?: "active" | "inactive" } | null | undefined): SearchResult[] {
  const needle = fold(query.trim());
  if (!needle) return [];
  // Every kind searched here lives in Buying; when more areas are searched, check each group against its own area.
  if (!canSee(user, "buying")) return [];
  const supplier = (id: string) => d.suppliers.find((s) => s.id === id)?.name ?? "";
  const material = (id: string) => materialText(d.materials.find((m) => m.id === id));

  const groups: SearchResult[][] = [
    d.pos
      .filter((po) => matches(needle, po.number, supplier(po.supplierId), po.purpose, ...po.lines.map((l) => material(l.materialId))))
      .sort((a, b) => b.number.localeCompare(a.number))
      .map((po) => ({ id: `po-${po.id}`, group: "Orders", label: po.number, sub: [supplier(po.supplierId), po.lines[0] ? material(po.lines[0].materialId) : ""].filter(Boolean).join(" · "), href: recordHref("purchase-orders", po.id) })),
    d.suppliers
      .filter((s) => matches(needle, s.name, s.country, s.kind))
      .map((s) => ({ id: `sup-${s.id}`, group: "Suppliers", label: s.name, sub: `${s.country} · ${s.kind}`, href: recordHref("suppliers", s.id) })),
    d.materials
      .filter((m) => matches(needle, m.name, m.code, m.colour))
      .map((m) => ({ id: `mat-${m.id}`, group: "Materials", label: materialText(m), sub: m.code, href: recordHref("materials", m.id) })),
    d.requisitions
      .filter((r) => matches(needle, r.number, r.reason, ...r.lines.map((l) => l.description)))
      .map((r) => ({ id: `req-${r.id}`, group: "Requisitions", label: r.number, sub: r.reason, href: recordHref("requisitions", r.id) })),
    d.rfqs
      .filter((r) => matches(needle, r.number, r.title, ...r.supplierIds.map(supplier)))
      .map((r) => ({ id: `rfq-${r.id}`, group: "Quote requests", label: r.number, sub: r.title, href: recordHref("quotes", r.id) })),
    d.samples
      .filter((s) => matches(needle, s.number, material(s.materialId), supplier(s.supplierId)))
      .map((s) => ({ id: `smp-${s.id}`, group: "Samples", label: s.number, sub: `${material(s.materialId)} · ${supplier(s.supplierId)}`, href: recordHref("samples", s.id) })),
  ];
  return groups.flatMap((g) => g.slice(0, PER_GROUP));
}
