import type { Location, Material, Supplier, UserRole } from "@enzi/domain";
import { canSee } from "@enzi/domain/access";
import type { CorrectiveAction } from "@enzi/domain/production/corrective-action";
import type { Inspection } from "@enzi/domain/production/inspection";
import type { ProductionOrder } from "@enzi/domain/production/order";
import type { TechPack } from "@enzi/domain/production/tech-pack";
import type { PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import type { Rfq } from "@enzi/domain/procurement/quote-request";
import type { Requisition } from "@enzi/domain/procurement/requisition";
import type { Sample } from "@enzi/domain/procurement/sample";
import { skusOf, type Style } from "@enzi/domain/product/style";
import type { Customer } from "@enzi/domain/sales/customer";
import type { CustomerReturn } from "@enzi/domain/sales/customer-return";
import type { Order } from "@enzi/domain/sales/order";
import { balances, type Movement } from "@enzi/domain/stock/ledger";
import type { Transfer } from "@enzi/domain/stock/transfer";
import type { Arrival } from "@enzi/domain/warehouse/arrival";
import type { Manifest } from "@enzi/domain/warehouse/manifest";
import type { TransferBatch } from "@enzi/domain/warehouse/transfer-batch";
import { STATUS_LABELS } from "@/src/modules/making/actions/data";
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
  arrivals?: Arrival[];
  batches?: TransferBatch[];
  manifests?: Manifest[];
  locations?: Location[];
  movements?: Movement[];
  techPacks?: TechPack[];
  productionOrders?: ProductionOrder[];
  inspections?: Inspection[];
  actions?: CorrectiveAction[];
  journals?: { id: string; number: string; date: string; memo?: string }[];
  paymentRuns?: { id: string; number: string; payDate: string; status: string }[];
  landedCosts?: { id: string; number: string; status: string }[];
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
  const warehouse = canSee(user, "warehouse");
  const making = canSee(user, "making");
  const money = canSee(user, "money");
  if (!buying && !stock && !selling && !warehouse && !making && !money) return [];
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
  const poNumber = (id: string) => d.pos.find((p) => p.id === id)?.number ?? "";
  const skuColour = new Map(styles.flatMap((st) => skusOf(st).map((k) => [k.id, `${st.name} · ${k.colour.name}`] as const)));
  /** Pieces in the bin now, in every state, and the two style-colours with most pieces. */
  let ledger: ReturnType<typeof balances> | undefined; // computed once, and only if a bin matches
  const binContents = (locationId: string, binId: string) => {
    ledger ??= balances(d.movements ?? [], {});
    const rows = ledger.filter((r) => r.locationId === locationId && r.binId === binId && r.qty > 0);
    const byColour = new Map<string, number>();
    for (const r of rows) byColour.set(skuColour.get(r.skuId) ?? r.skuId, (byColour.get(skuColour.get(r.skuId) ?? r.skuId) ?? 0) + r.qty);
    const top = [...byColour].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([name]) => name);
    const pieces = rows.reduce((n, r) => n + r.qty, 0);
    return `${pieces} ${pieces === 1 ? "piece" : "pieces"}${top.length ? ` · ${top.join(", ")}` : ""}`;
  };
  const warehouseGroups: SearchResult[][] = [
    (d.arrivals ?? [])
      .filter((a) => matches(needle, a.number, poNumber(a.poId), a.lrAwbNo))
      .sort((a, b) => b.number.localeCompare(a.number))
      .map((a) => ({ id: `arr-${a.id}`, group: "Arrivals", label: a.number, sub: [poNumber(a.poId), a.carrier].filter(Boolean).join(" · "), href: recordHref("arrivals", a.id) })),
    byNumber(d.batches).map((b) => ({ id: `tb-${b.id}`, group: "Transfer batches", label: b.number, sub: `${b.dispatchDay} · ${b.status}`, href: recordHref("transfer-batches", b.id) })),
    (d.manifests ?? [])
      .filter((m) => matches(needle, m.number, m.courier))
      .sort((a, b) => b.number.localeCompare(a.number))
      .map((m) => ({ id: `man-${m.id}`, group: "Manifests", label: m.number, sub: `${m.courier} · ${m.status}`, href: recordHref("manifests", m.id) })),
    (d.locations ?? [])
      .flatMap((l) => (l.bins ?? []).filter((b) => matches(needle, b.code)).map((b) => ({ l, b })))
      .sort((x, y) => x.b.code.localeCompare(y.b.code, undefined, { numeric: true }))
      .slice(0, PER_GROUP)
      .map(({ l, b }) => ({ id: `bin-${l.id}-${b.code}`, group: "Bins", label: b.code, sub: `${l.name} · ${binContents(l.id, b.code)}`, href: recordHref("locations", l.id) })),
  ];
  const style = (id: string) => styles.find((st) => st.id === id);
  const sentence = (s: string) => { const t = s.replace(/-/g, " "); return t.charAt(0).toUpperCase() + t.slice(1); };
  const placeName = (id: string) => d.locations?.find((l) => l.id === id)?.name ?? "Unknown place";
  const makingGroups: SearchResult[][] = [
    (d.techPacks ?? [])
      .filter((t) => matches(needle, t.number, style(t.styleId)?.name, style(t.styleId)?.code))
      .sort((a, b) => b.number.localeCompare(a.number))
      .map((t) => ({ id: `tp-${t.id}`, group: "Tech packs", label: t.number, sub: [style(t.styleId)?.name, `v${t.version}`].filter(Boolean).join(" ") + ` · ${sentence(t.status)}`, href: recordHref("tech-packs", t.id) })),
    (d.productionOrders ?? [])
      .filter((o) => matches(needle, o.number, style(o.styleId)?.name, style(o.styleId)?.code))
      .sort((a, b) => b.number.localeCompare(a.number))
      .map((o) => ({ id: `prd-${o.id}`, group: "Production orders", label: o.number, sub: `${style(o.styleId)?.name ?? ""} · ${sentence(o.status)}`, href: recordHref("production-orders", o.id) })),
    byNumber(d.inspections).map((i) => ({ id: `ins-${i.id}`, group: "Inspections", label: i.number, sub: `${sentence(i.kind)} · ${placeName(i.locationId)}`, href: recordHref("inspections", i.id) })),
    byNumber(d.actions).map((a) => ({ id: `ca-${a.id}`, group: "Corrective actions", label: a.number, sub: `${STATUS_LABELS[a.status]} · ${a.problem.length > 60 ? `${a.problem.slice(0, 60).trimEnd()}…` : a.problem}`, href: recordHref("actions", a.id) })),
  ];
  const moneyGroups: SearchResult[][] = [
    byNumber(d.journals).map((j) => ({ id: `je-${j.id}`, group: "Journals", label: j.number, sub: [j.date, j.memo].filter(Boolean).join(" · "), href: recordHref("journals", j.id) })),
    byNumber(d.paymentRuns).map((r) => ({ id: `pmt-${r.id}`, group: "Payment runs", label: r.number, sub: `${r.payDate} · ${sentence(r.status)}`, href: recordHref("payment-runs", r.id) })),
    byNumber(d.landedCosts).map((c) => ({ id: `lc-${c.id}`, group: "Landed costs", label: c.number, sub: sentence(c.status), href: recordHref("landed-costs", c.id) })),
  ];
  const groups = [...(buying ? buyingGroups : []), ...(stock ? stockGroups : []), ...(selling ? sellingGroups : []), ...(warehouse ? warehouseGroups : []), ...(making ? makingGroups : []), ...(money ? moneyGroups : [])];
  return groups.flatMap((g) => g.slice(0, PER_GROUP));
}
