"use client";

import { localToday } from "@enzi/domain";
import { skusOf } from "@enzi/domain/product/style";
import { STATE_CODES, type StateAbbr } from "@enzi/domain/sales/gst";
import {
  confirmPicked,
  createShipment,
  markDelivered,
  markUndelivered,
  nextShipmentNumber,
  outForDelivery,
  packShipment,
  shipShipment,
  type ShipmentLine,
  type ShipmentStep,
} from "@enzi/domain/sales/shipment";
import type { Movement } from "@enzi/domain/stock/ledger";
import { useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";
import { useSession } from "@/src/data/session";
import { ledgerRepo, MOVEMENTS_KEY } from "@/src/modules/stock/ledger/data";
import { skuLabel, styleRepo } from "@/src/modules/stock/styles/data";
import { customerRepo } from "../customers/data";
import { useSendMessages } from "../messages/data";
import { inLine, orderRepo, type Outcome } from "../orders/data";
import { issueTaxInvoice, TAX_INVOICES_KEY } from "../tax-invoices/data";
import { shipmentRepo, SHIPMENTS_KEY } from "./repo";

export { shipmentHooks, shipmentRepo } from "./repo";

const EVERYTHING = { pageSize: Number.MAX_SAFE_INTEGER };

export type ShipmentOp =
  | { kind: "create"; orderId: string; lines: ShipmentLine[] }
  | { kind: "pick"; id: string }
  | { kind: "pack"; id: string }
  | { kind: "ship"; id: string; carrier: string; trackingNo: string; shippedAt: string }
  | { kind: "out"; id: string }
  | { kind: "delivered"; id: string }
  | { kind: "undelivered"; id: string; reason: string };

const fail = (error: string): Outcome => ({ ok: false, error });
const ledgerReason = (e: unknown) => {
  const errors = (e as { fieldErrors?: Record<string, string[]> }).fieldErrors;
  return (errors ? Object.values(errors).flat()[0] : undefined) ?? "The stock could not be moved.";
};

const inFlight = new Map<string, Promise<Outcome>>(); // a double click joins the first request

/**
 * One action per shipment step. Each runs in the order queue, so two clicks cannot both pass the same check; a second click
 * on a step already running joins it. A refusal writes nothing. Ship moves the ledger first, then saves the shipment and the
 * order, then sends the message; pack issues the tax invoice (series W) before saving the shipment.
 */
export function useShipmentAction() {
  const { user } = useSession();
  const qc = useQueryClient();
  const ctx = useRef({ at: "", refType: "shipment", refId: "", orderNumber: "" });
  const sendShipped = useSendMessages("shipped", () => ctx.current);
  const sendOut = useSendMessages("out-for-delivery", () => ctx.current);
  const sendDelivered = useSendMessages("delivered", () => ctx.current);

  const refresh = () => Promise.all([SHIPMENTS_KEY, "sales-orders", MOVEMENTS_KEY, TAX_INVOICES_KEY].map((k) => qc.invalidateQueries({ queryKey: [k] })));

  const run = async (op: ShipmentOp): Promise<Outcome> => {
    const now = new Date();
    const c = { at: now.toISOString(), by: user.name };
    const shipments = (await shipmentRepo.list(EVERYTHING)).items;

    if (op.kind === "create") {
      const order = await orderRepo.get(op.orderId);
      if (!order) return fail("We could not find this order.");
      const stock = (await ledgerRepo.list(EVERYTHING)).items as Movement[];
      const id = `shp-${globalThis.crypto.randomUUID()}`;
      const made = createShipment(order, op.lines, shipments, stock, { ...c, id, number: nextShipmentNumber(shipments.map((s) => s.number)) });
      if (!made.ok) return fail(made.error);
      const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = made.shipment;
      await shipmentRepo.createWithId(id, rest);
      await refresh();
      return { ok: true, id };
    }

    const shipment = shipments.find((s) => s.id === op.id);
    if (!shipment) return fail("We could not find this shipment.");
    const order = await orderRepo.get(shipment.orderId);
    if (!order) return fail("We could not find this shipment's order.");

    let step: ShipmentStep;
    switch (op.kind) {
      case "pick":
        step = confirmPicked(shipment, c);
        break;
      case "pack":
        step = packShipment(shipment, order, c);
        break;
      case "ship":
        step = shipShipment(shipment, order, (await ledgerRepo.list(EVERYTHING)).items as Movement[], op, c);
        break;
      case "out":
        step = outForDelivery(shipment, order, c);
        break;
      case "delivered":
        step = markDelivered(shipment, order, c);
        break;
      case "undelivered":
        step = markUndelivered(shipment, op.reason, c);
        break;
    }
    if (!step.ok) return fail(step.error);

    let patch = step.patch;
    if (step.invoiceSource) {
      const src = step.invoiceSource;
      if (!(src.stateCode in STATE_CODES)) return fail(`We cannot invoice a delivery to state ${src.stateCode}.`);
      const styles = (await styleRepo.list(EVERYTHING)).items;
      const hsn = new Map(styles.flatMap((s) => skusOf(s).map((k) => [k.id, s.hsn] as const)));
      const invoice = await issueTaxInvoice({
        series: "W",
        locationId: "loc-bhiwandi",
        date: localToday(now),
        recipient: { name: order.shipTo.name, address: `${order.shipTo.line}, ${order.shipTo.city} ${order.shipTo.pin}` },
        placeOfSupplyState: src.stateCode as StateAbbr,
        lines: src.lines.map((l) => ({ skuId: l.skuId, hsn: hsn.get(l.skuId) ?? "", description: skuLabel(l.skuId, styles), qty: l.qty, unitPrice: l.unitPrice })),
        refType: "shipment",
        refId: shipment.id,
      });
      patch = { ...patch, invoiceId: invoice.id };
    }
    if (step.movements.length > 0) {
      try {
        await ledgerRepo.append(step.movements);
      } catch (e) {
        return fail(ledgerReason(e));
      }
    }
    await shipmentRepo.update(shipment.id, patch);
    if (step.orderPatch) await orderRepo.update(order.id, step.orderPatch);

    const customer = await customerRepo.get(order.customerId);
    for (const m of step.messages) {
      ctx.current = m.ctx;
      if (customer) await (m.event === "shipped" ? sendShipped : m.event === "out-for-delivery" ? sendOut : sendDelivered)([customer]);
    }
    await refresh();
    return { ok: true, id: shipment.id };
  };

  /** `inLine: true` is for a caller already inside the order queue that writes several steps as one unit; queueing again would wait on itself. */
  return (op: ShipmentOp, opts?: { inLine?: boolean }): Promise<Outcome> => {
    if (opts?.inLine) return run(op);
    const key = JSON.stringify(op);
    const running = inFlight.get(key);
    if (running) return running;
    const result = inLine(() => run(op)).finally(() => inFlight.delete(key));
    inFlight.set(key, result);
    return result;
  };

}
