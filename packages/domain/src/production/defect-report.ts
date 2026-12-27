// Which defects happen most, per type and supplier, in a period (E32.7).
import { localToday } from "../dates";
import type { PurchaseOrder } from "../procurement/purchase-order";
import { stockUomOf, type Receipt } from "../procurement/receipt";
import { round3, type Movement } from "../stock/ledger";
import type { DefectType } from "./defect-type";
import type { Inspection } from "./inspection";
import type { ProductionOrder } from "./order";

/** Never added to each other. */
export const REPORT_UNITS = ["pcs", "m", "kg", "roll"] as const;
export type ReportUnit = (typeof REPORT_UNITS)[number];
export type UnitQty = Partial<Record<ReportUnit, number>>;

export type DefectReportRow = {
  /** Missing: recorded before defects had types ("Not typed"). */
  typeId?: string;
  /** Missing: goods that did not come from a supplier's receipt or order ("No supplier"). */
  supplierId?: string;
  /** Defective pieces found in inspection samples; not a stock quantity. */
  found: number;
  held: UnitQty;
  rejected: UnitQty;
  inspectionIds: string[];
};

type Hold = { day: string; typeId?: string; supplierId?: string; unit: ReportUnit; counted: number; left: number };

const sum = (q: UnitQty, unit: ReportUnit, n: number) => {
  q[unit] = round3((q[unit] ?? 0) + n);
};

/**
 * One row per defect type and supplier, over `from`..`to` in local days (both count; "" leaves that end open).
 * Inspections count on the day their result was recorded. Holds and rejects are the ledger's state changes, which must be
 * given in ledger order (the two rows of a change next to each other). Only what happened up to `to` is looked at; pieces
 * held and later rejected leave the held count (oldest hold first) and count as rejected. Most found first.
 */
export function defectReport(i: {
  inspections: readonly Pick<Inspection, "id" | "status" | "defects" | "history" | "plannedOn" | "poId" | "productionOrderId">[];
  productionOrders: readonly Pick<ProductionOrder, "id" | "poId">[];
  movements: readonly Pick<Movement, "kind" | "state" | "qty" | "at" | "skuId" | "lotId" | "refType" | "refId" | "defectTypeId">[];
  receipts: readonly Pick<Receipt, "id" | "poId" | "lines">[];
  pos: readonly Pick<PurchaseOrder, "id" | "supplierId">[];
  suppliers: readonly { id: string; name: string }[];
  types: readonly Pick<DefectType, "id" | "name">[];
  from: string;
  to: string;
}): DefectReportRow[] {
  const inPeriod = (day: string) => (!i.from || day >= i.from) && (!i.to || day <= i.to);
  const supplierOfPo = (poId: string | undefined) => i.pos.find((p) => p.id === poId)?.supplierId;
  const rows = new Map<string, DefectReportRow>();
  const row = (typeId: string | undefined, supplierId: string | undefined) => {
    const key = `${typeId ?? ""}|${supplierId ?? ""}`;
    const found = rows.get(key) ?? { typeId, supplierId, found: 0, held: {}, rejected: {}, inspectionIds: [] };
    rows.set(key, found);
    return found;
  };

  for (const insp of i.inspections) {
    if (insp.status === "planned") continue;
    const recorded = [...insp.history].reverse().find((h) => h.text.includes("recorded the result"))?.at;
    if (!inPeriod(recorded ? localToday(new Date(recorded)) : insp.plannedOn)) continue;
    const supplierId = supplierOfPo(insp.poId ?? i.productionOrders.find((o) => o.id === insp.productionOrderId)?.poId);
    for (const d of insp.defects) {
      const r = row(d.typeId, supplierId);
      r.found += d.qty;
      if (!r.inspectionIds.includes(insp.id)) r.inspectionIds.push(insp.id);
    }
  }

  const changes = i.movements
    .filter((m) => m.kind === "state-change")
    .map((m) => ({ ...m, day: localToday(new Date(m.at)) }))
    .filter((m) => !i.to || m.day <= i.to)
    .sort((a, b) => a.at.localeCompare(b.at));
  const holds = new Map<string, Hold[]>();
  changes.forEach((m, n) => {
    const receipt = m.refType === "receipt" ? i.receipts.find((r) => r.id === m.refId) : undefined;
    const supplierId = supplierOfPo(receipt?.poId);
    const line = receipt?.lines.find((l) => l.materialId === m.skuId);
    // the ledger quantity is in the unit the goods went into stock in
    const unit: ReportUnit = line ? stockUomOf(line) : "pcs";
    const key = [m.refType, m.refId, m.skuId, m.lotId ?? ""].join("|");
    if (m.qty > 0 && m.state === "held") {
      holds.set(key, [...(holds.get(key) ?? []), { day: m.day, typeId: m.defectTypeId, supplierId, unit, counted: m.qty, left: m.qty }]);
    } else if (m.qty > 0 && m.state === "rejected") {
      if (inPeriod(m.day)) sum(row(m.defectTypeId, supplierId).rejected, unit, m.qty);
    } else if (m.qty < 0 && m.state === "held") {
      // The next row says where the pieces went. A pass leaves them counted as held; a reject does not.
      const rejected = changes[n + 1]?.state === "rejected";
      let gone = -m.qty;
      for (const h of holds.get(key) ?? []) {
        const take = Math.min(h.left, gone);
        h.left = round3(h.left - take);
        if (rejected) h.counted = round3(h.counted - take);
        gone = round3(gone - take);
      }
    }
  });
  for (const h of [...holds.values()].flat()) {
    if (h.counted > 0 && inPeriod(h.day)) sum(row(h.typeId, h.supplierId).held, h.unit, h.counted);
  }

  const typeName = (r: DefectReportRow) => i.types.find((t) => t.id === r.typeId)?.name ?? "Not typed";
  const supplierName = (r: DefectReportRow) => i.suppliers.find((s) => s.id === r.supplierId)?.name ?? "No supplier";
  const stopped = (r: DefectReportRow, u: ReportUnit) => (r.held[u] ?? 0) + (r.rejected[u] ?? 0);
  return [...rows.values()].sort(
    (a, b) =>
      b.found - a.found ||
      // Unit by unit, pieces first: metres and pieces are never added up, even to order rows.
      REPORT_UNITS.reduce((diff, u) => diff || stopped(b, u) - stopped(a, u), 0) ||
      typeName(a).localeCompare(typeName(b)) ||
      supplierName(a).localeCompare(supplierName(b)),
  );
}

/** Each column of the rows added up, one unit at a time. */
export function defectTotals(rows: readonly DefectReportRow[]): Pick<DefectReportRow, "found" | "held" | "rejected"> {
  const total = { found: 0, held: {} as UnitQty, rejected: {} as UnitQty };
  for (const r of rows) {
    total.found += r.found;
    for (const u of REPORT_UNITS) {
      if (r.held[u]) sum(total.held, u, r.held[u]);
      if (r.rejected[u]) sum(total.rejected, u, r.rejected[u]);
    }
  }
  return total;
}
