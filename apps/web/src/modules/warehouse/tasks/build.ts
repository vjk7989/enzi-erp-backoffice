import { can } from "@enzi/domain/access";
import type { UserRole } from "@enzi/domain";
import type { CustomerReturn } from "@enzi/domain/sales/customer-return";
import type { Shipment } from "@enzi/domain/sales/shipment";
import { canCountAt, type Count } from "@enzi/domain/stock/count";
import { balances, isMaterialSku, type Movement } from "@enzi/domain/stock/ledger";
import type { Transfer } from "@enzi/domain/stock/transfer";
import { arrivalStatus, type Arrival } from "@enzi/domain/warehouse/arrival";
import type { Manifest } from "@enzi/domain/warehouse/manifest";
import { putawayQueue } from "@enzi/domain/warehouse/putaway";
import type { TransferBatch } from "@enzi/domain/warehouse/transfer-batch";

/** The order the groups appear in, following the flow of the work. */
export const GROUP_ORDER = ["Receiving", "Picking", "Dispatch", "Counts and returns"] as const;

export interface Task {
  id: string;
  group: (typeof GROUP_ORDER)[number];
  title: string;
  count: number;
  unit: "pieces" | "orders" | "transfers" | "shipments" | "manifests" | "arrivals" | "returns" | "counts" | "rolls";
  /** A plain hint when the document has a due day. */
  due?: string;
  href: string;
}

export interface TaskData {
  /** The warehouse that has bins: the place the warehouse work happens at. */
  warehouseId?: string;
  arrivals: readonly Pick<Arrival, "id" | "number">[];
  receipts: readonly { arrivalId?: string; status: string }[];
  ledger: readonly Movement[];
  transfers: readonly Pick<Transfer, "id" | "number" | "status" | "toLocationId">[];
  batches: readonly Pick<TransferBatch, "id" | "number" | "status" | "dispatchDay" | "transferIds">[];
  shipments: readonly Pick<Shipment, "id" | "status">[];
  manifests: readonly Pick<Manifest, "id" | "status" | "shipmentIds">[];
  returns: readonly Pick<CustomerReturn, "id" | "status" | "locationId">[];
  counts: readonly Pick<Count, "id" | "status" | "locationId" | "dueDate">[];
}

type Who = { role: UserRole; status?: "active" | "inactive"; locationId?: string };

/** What waits for this user, derived from the documents as they are; nothing is stored. Only tasks the user may act on, at their own place. */
export function buildTasks(data: TaskData, user: Who): Task[] {
  const tasks: Task[] = [];
  const add = (t: Omit<Task, "count"> & { count: number }) => t.count > 0 && tasks.push(t);
  // A store matches only its own place; only users who are not stores and have no place (warehouse, founder) match everywhere.
  const here = (locationId: string | undefined) => (user.locationId ? user.locationId === locationId : user.role !== "store");
  const atWarehouse = here(data.warehouseId);

  if (can(user, "receipt.post") && atWarehouse) {
    add({ id: "arrivals", group: "Receiving", title: "Arrivals to receive", count: data.arrivals.filter((a) => arrivalStatus(a, data.receipts) === "arrived").length, unit: "arrivals", href: "/warehouse/arrivals" });
  }
  if (can(user, "stock.release")) {
    const waiting = balances(data.ledger, { state: "awaiting-inspection" }).filter((r) => r.qty > 0 && here(r.locationId));
    add({ id: "qc", group: "Receiving", title: "Stock awaiting inspection", count: waiting.filter((r) => !isMaterialSku(r.skuId)).reduce((n, r) => n + r.qty, 0), unit: "pieces", href: "/stock/inspection" });
    add({ id: "rolls", group: "Receiving", title: "Fabric rolls to inspect", count: new Set(waiting.filter((r) => isMaterialSku(r.skuId) && r.lotId).map((r) => `${r.skuId}|${r.locationId}|${r.lotId}`)).size, unit: "rolls", href: "/stock/rolls" });
  }
  if (can(user, "stock.move") && data.warehouseId && atWarehouse) {
    add({ id: "putaway", group: "Receiving", title: "Pieces to put away", count: putawayQueue(data.ledger, data.warehouseId).reduce((n, r) => n + r.qty, 0), unit: "pieces", href: "/warehouse/putaway" });
  }
  if (can(user, "transfer.dispatch") && atWarehouse) {
    for (const b of data.batches) {
      if (b.status === "open") add({ id: `batch-pick-${b.id}`, group: "Picking", title: `Pick ${b.number}`, count: b.transferIds.length, unit: "transfers", due: `Dispatch ${b.dispatchDay}`, href: `/warehouse/transfer-batches/view?id=${encodeURIComponent(b.id)}` });
      if (b.status === "picked") add({ id: `batch-dispatch-${b.id}`, group: "Dispatch", title: `Pack and dispatch ${b.number}`, count: b.transferIds.length, unit: "transfers", due: `Dispatch ${b.dispatchDay}`, href: `/warehouse/transfer-batches/view?id=${encodeURIComponent(b.id)}` });
    }
  }
  if (can(user, "order.fulfil") && atWarehouse) {
    const n = (status: Shipment["status"]) => data.shipments.filter((s) => s.status === status).length;
    add({ id: "online-pick", group: "Picking", title: "Online orders to pick", count: n("pick"), unit: "orders", href: "/warehouse/order-picks" });
    add({ id: "online-pack", group: "Picking", title: "Online orders to pack", count: n("picked"), unit: "orders", href: "/warehouse/order-picks" });
    const manifested = new Set(data.manifests.filter((m) => m.status === "open").flatMap((m) => m.shipmentIds));
    add({ id: "unmanifested", group: "Dispatch", title: "Packed shipments not on a manifest", count: data.shipments.filter((s) => s.status === "packed" && !manifested.has(s.id)).length, unit: "shipments", href: "/warehouse/manifests" });
    add({ id: "manifests", group: "Dispatch", title: "Open manifests to close", count: data.manifests.filter((m) => m.status === "open").length, unit: "manifests", href: "/warehouse/manifests" });
  }
  if (can(user, "salesReturn.inspect")) {
    add({ id: "returns", group: "Counts and returns", title: "Customer returns to inspect", count: data.returns.filter((r) => r.status === "received" && here(r.locationId)).length, unit: "returns", href: "/selling/customer-returns" });
  }
  const counting = data.counts.filter((c) => c.status === "counting" && canCountAt(user, c.locationId) && here(c.locationId));
  add({ id: "counts", group: "Counts and returns", title: "Counts in progress", count: counting.length, unit: "counts", due: counting.map((c) => c.dueDate).sort()[0] && `Due ${counting.map((c) => c.dueDate).sort()[0]}`, href: "/stock/counts" });
  if (can(user, "transfer.receive")) {
    add({ id: "receive", group: "Receiving", title: "Transfers to receive", count: data.transfers.filter((t) => t.status === "dispatched" && here(t.toLocationId)).length, unit: "transfers", href: "/stock/transfers" });
  }
  return GROUP_ORDER.flatMap((g) => tasks.filter((t) => t.group === g));
}
