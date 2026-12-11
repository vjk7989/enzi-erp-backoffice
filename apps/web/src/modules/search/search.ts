import type { Material, Supplier, UserRole } from "@enzi/domain";
import { canSee } from "@enzi/domain/access";
import type { PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import type { Rfq } from "@enzi/domain/procurement/quote-request";
import type { Requisition } from "@enzi/domain/procurement/requisition";
import type { Sample } from "@enzi/domain/procurement/sample";
import { skusOf, type Style } from "@enzi/domain/product/style";
import type { Customer } from "@enzi/domain/sales/customer";
import type { CustomerReturn } from "@enzi/domain/sales/customer-return";
import type { Order } from "@enzi/domain/sales/order";
import type { Transfer } from "@enzi/domain/stock/transfer";
import { recordHref, skuHref } from "@/src/shell/links";

export interface SearchData {
  pos: PurchaseOrder[];
  suppliers: Supplier[];
  materials: Material[];
  requisitions: Requisition[];
  rfqs: Rfq[];
  samples: Sample[];
  styles?: Style[];
  transfers?: Transfer[];
  salesOrders?: Order[];
  customers?: Customer[];
  invoices?: { id: string; number: string; date: string; recipient: { name: string } }[];
  creditNotes?: { id: string; number: string; date: string; recipient: { name: string } }[];
  returns?: (Pick<CustomerReturn, "id" | "orderNumber" | "status"> & { number?: string })[];
  sales?: { id: string; number: string; at: string }[];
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

/** Matches across orders, suppliers, materials, requisitions, quote requests, samples, styles, SKUs and transfers; up to five per group. */
export function searchAll(d: SearchData, query: string, user: { role: UserRole; status?: "active" | "inactive" } | null | undefined): SearchResult[] {
  const needle = fold(query.trim());
  if (!needle) return [];
  const buying = canSee(user, "buying");
  const stock = canSee(user, "stock");
  const selling = canSee(user, "selling");
  if (!buying && !stock && !selling) return [];
  const supplier = (id: string) => d.suppliers.find((s) => s.id === id)?.name ?? "";
  const material = (id: string) => materialText(d.materials.find((m) => m.id === id));

  const styles = d.styles ?? [];
  const stockGroups: SearchResult[][] = [
    styles
      .filter((st) => matches(needle, st.name, st.code))
      .map((st) => ({ id: `sty-${st.id}`, group: "Styles", label: st.name, sub: st.code, href: recordHref("styles", st.id) })),
    styles
      .flatMap((st) => skusOf(st).map((k) => ({ st, k })))
      .filter(({ k }) => matches(needle, k.code, k.id))
      .map(({ st, k }) => ({ id: `sku-${k.id}`, group: "SKUs", label: k.code, sub: `${st.name} · ${k.colour.name} · ${k.size}`, href: skuHref(k.id) })),
    (d.transfers ?? [])
      .filter((t) => matches(needle, t.number))
      .sort((a, b) => b.number.localeCompare(a.number))
      .map((t) => ({ id: `tr-${t.id}`, group: "Transfers", label: t.number, sub: t.status, href: recordHref("transfers", t.id) })),
  ];

  const buyingGroups: SearchResult[][] = [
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
  // Phone numbers match on their ten digits, however typed: "+91 98200-12345", "098200 12345", "98200".
  const digits = query.replace(/[\s\-()]/g, "").replace(/^(\+91|0)/, "");
  const phoneHit = (phone: string | undefined) => digits !== "" && /^\d+$/.test(digits) && phone !== undefined && phone.slice(3).includes(digits);
  const byNumber = <T extends { number: string }>(rows: T[] | undefined) => (rows ?? []).filter((r) => matches(needle, r.number)).sort((a, b) => b.number.localeCompare(a.number));
  const sellingGroups: SearchResult[][] = [
    (d.salesOrders ?? [])
      .filter((o) => matches(needle, o.number) || phoneHit(o.shipTo.phone))
      .sort((a, b) => b.number.localeCompare(a.number))
      .map((o) => ({ id: `ord-${o.id}`, group: "Sales orders", label: o.number, sub: `${o.shipTo.name} · ${o.shipTo.city}`, href: recordHref("orders", o.id) })),
    (d.customers ?? [])
      .filter((c) => matches(needle, c.name) || phoneHit(c.phone))
      .map((c) => ({ id: `cus-${c.id}`, group: "Customers", label: c.name ?? c.phone, sub: c.phone, href: recordHref("customers", c.id) })),
    byNumber(d.invoices).map((i) => ({ id: `tin-${i.id}`, group: "Tax invoices", label: i.number, sub: `${i.recipient.name} · ${i.date}`, href: recordHref("tax-invoices", i.id) })),
    byNumber(d.creditNotes).map((n) => ({ id: `cn-${n.id}`, group: "Credit notes", label: n.number, sub: `${n.recipient.name} · ${n.date}`, href: recordHref("credit-notes", n.id) })),
    (d.returns ?? [])
      .filter((r) => matches(needle, r.number ?? r.id))
      .map((r) => ({ id: `ret-${r.id}`, group: "Customer returns", label: r.number ?? r.id, sub: `${r.orderNumber} · ${r.status}`, href: recordHref("customer-returns", r.id) })),
    byNumber(d.sales).map((s) => ({ id: `sale-${s.id}`, group: "Till receipts", label: s.number, sub: s.at.slice(0, 10), href: recordHref("sales", s.id) })),
  ];
  const groups = [...(buying ? buyingGroups : []), ...(stock ? stockGroups : []), ...(selling ? sellingGroups : [])];
  return groups.flatMap((g) => g.slice(0, PER_GROUP));
}
