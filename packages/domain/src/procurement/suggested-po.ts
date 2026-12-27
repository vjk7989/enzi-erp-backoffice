import type { FxRate, Material, Supplier } from "../masters";
import { agreedRate, belowMoqText, buyingMoq, type PriceListEntry } from "./price-list";
import { latestRateToInr, type PurchaseOrder } from "./purchase-order";
import { ratePerMaterialUnit } from "./suggested-buy";

/** One ticked suggestion line, with what the buyer chose. */
export type PickedBuy = {
  materialId: string;
  materialCode: string;
  locationId: string;
  uom: "m" | "kg" | "roll" | "pcs";
  suggestedQty: number;
  defaultSupplierId?: string;
  why: string;
  qty: number;
  supplierId?: string;
  overrideReason?: string;
};

export type DraftOrder = Omit<PurchaseOrder, "id" | "createdAt" | "updatedAt" | "number">;

const supplierChanged = (p: PickedBuy) => p.defaultSupplierId !== undefined && p.supplierId !== p.defaultSupplierId;
const isOverride = (p: PickedBuy) => p.qty !== p.suggestedQty || supplierChanged(p);
const n = (x: number) => x.toLocaleString("en-IN");

/** The one sentence that refuses this line, or null when it can be bought. */
export function pickProblem(p: PickedBuy, suppliers: readonly Supplier[]): string | null {
  if (!p.supplierId) return `Choose a supplier for ${p.materialCode}.`;
  const s = suppliers.find((x) => x.id === p.supplierId);
  if (!s) return `Choose a supplier for ${p.materialCode}.`;
  if (s.status === "on-hold") return `${s.name} is on hold: pick another supplier for ${p.materialCode}.`;
  if (s.onboarding === "pending") return `${s.name} is waiting for approval: pick another supplier for ${p.materialCode}.`;
  if (!Number.isFinite(p.qty) || !(p.qty > 0) || (p.uom === "pcs" && !Number.isInteger(p.qty))) {
    return p.uom === "pcs" ? `Enter a whole number of pieces above zero for ${p.materialCode}.` : `Enter a quantity above zero for ${p.materialCode}.`;
  }
  if (isOverride(p) && !p.overrideReason?.trim()) return `Say why you changed ${p.materialCode}.`;
  return null;
}

function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

type Ctx = {
  suppliers: readonly Supplier[];
  priceLists: readonly PriceListEntry[];
  pos: readonly PurchaseOrder[];
  /** To read a last order's rate in the material's unit; a material not listed keeps the rate as it stands. */
  materials?: readonly Pick<Material, "id" | "uom" | "mPerKg" | "mPerRoll">[];
  fx: readonly FxRate[];
  user: { id: string; name: string };
  at: string;
  today: string;
  /** Due-date days when the price-list row has no lead time. */
  leadDays?: number;
  companyOf: (locationId: string) => string;
};

/** Draft goods orders, one per supplier and delivery place in the order first ticked. Every line is checked before anything is built. */
export function draftPos(picked: readonly PickedBuy[], ctx: Ctx): { ok: true; orders: DraftOrder[] } | { ok: false; error: string } {
  if (picked.length === 0) return { ok: false, error: "Tick at least one line to buy." };
  const { suppliers, priceLists, pos, fx, user, at, today, companyOf } = ctx;
  for (const p of picked) {
    const problem = pickProblem(p, suppliers);
    if (problem) return { ok: false, error: problem };
  }
  const groups = new Map<string, PickedBuy[]>();
  for (const p of picked) {
    const key = `${p.supplierId}|${p.locationId}`;
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }
  const rates = new Map<string, number>();
  for (const [key, lines] of groups) {
    const s = suppliers.find((x) => x.id === lines[0].supplierId)!;
    const rate = s.currency === "INR" ? 1 : latestRateToInr(fx, s.currency);
    if (rate === undefined) return { ok: false, error: `There is no exchange rate for ${s.currency} yet; add one before buying from ${s.name}.` };
    rates.set(key, rate);
  }
  const name = (id: string | undefined) => suppliers.find((x) => x.id === id)?.name ?? "no supplier";
  const lastPoRate = (supplierId: string, materialId: string) => {
    const line = pos
      .filter((o) => o.supplierId === supplierId && o.status !== "cancelled")
      .sort((a, b) => b.orderDate.localeCompare(a.orderDate))
      .flatMap((o) => o.lines.filter((l) => l.materialId === materialId))[0];
    const m = ctx.materials?.find((x) => x.id === materialId);
    return line && m ? ratePerMaterialUnit(m, line) : line?.rate;
  };

  const orders: DraftOrder[] = [];
  for (const [key, lines] of groups) {
    const s = suppliers.find((x) => x.id === lines[0].supplierId)!;
    const sentences = lines.map((p) => {
      const row = agreedRate(priceLists, s.id, p.materialId, today, p.qty);
      const rate = row?.rate ?? lastPoRate(s.id, p.materialId) ?? 0;
      let text = `${p.materialCode}: ${p.why}`;
      if (isOverride(p)) {
        const parts: string[] = [];
        if (p.qty !== p.suggestedQty) parts.push(`Changed from ${n(p.suggestedQty)} to ${n(p.qty)} ${p.uom}`);
        if (supplierChanged(p)) parts.push(`${parts.length ? "supplier" : "Supplier"} changed from ${name(p.defaultSupplierId)} to ${s.name}`);
        text += ` ${parts.join(" and ")}: ${p.overrideReason!.trim()}.`;
      }
      const below = belowMoqText(p.qty, buyingMoq(priceLists, s.id, p.materialId, p.uom, today), p.uom);
      if (below) text += ` ${below}.`;
      if (rate === 0) text += " No agreed price; set it on the PO.";
      return { text, rate, p, leadDays: row?.leadDays ?? ctx.leadDays ?? 21 };
    });
    orders.push({
      status: "draft",
      companyId: companyOf(lines[0].locationId),
      supplierId: s.id,
      deliverToId: lines[0].locationId,
      currency: s.currency,
      fxRate: rates.get(key)!,
      paymentTerms: s.paymentTerms,
      purpose: `Suggested buys, ${today}`,
      ownerId: user.id,
      orderDate: today,
      lines: sentences.map(({ p, rate, leadDays }) => ({
        id: crypto.randomUUID(),
        materialId: p.materialId,
        qty: p.qty,
        uom: p.uom,
        rate,
        taxPct: 5,
        tolerancePct: 5,
        dueDate: addDays(today, leadDays),
        receivedQty: 0,
        invoicedQty: 0,
      })),
      charges: { freight: 0, insurance: 0, duty: 0, other: 0 },
      notes: sentences.map((x) => x.text).join("\n"),
      history: [{ at, by: user.name, text: `Created from Suggested buys (${lines.length} ${lines.length === 1 ? "line" : "lines"}).` }],
    });
  }
  return { ok: true, orders };
}
