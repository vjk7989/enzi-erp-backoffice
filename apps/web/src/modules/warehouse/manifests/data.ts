"use client";

import { localToday, nextNumber } from "@enzi/domain";
import type { MessageCtx } from "@enzi/domain/sales/message";
import type { Order } from "@enzi/domain/sales/order";
import { shipShipment, type Shipment } from "@enzi/domain/sales/shipment";
import type { Movement } from "@enzi/domain/stock/ledger";
import { addShipment, closeManifest, ManifestSchema, removeShipment, type Manifest, type ManifestResult } from "@enzi/domain/warehouse/manifest";
import { useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import { useSession } from "@/src/data/session";
import { customerRepo } from "@/src/modules/selling/customers/data";
import { useSendMessages } from "@/src/modules/selling/messages/data";
import { ledgerRepo, MOVEMENTS_KEY } from "@/src/modules/stock/ledger/data";
import { inLine, orderRepo, type Outcome } from "@/src/modules/selling/orders/data";
import { shipmentRepo, SHIPMENTS_KEY } from "@/src/modules/selling/shipments/repo";

export const manifestRepo = createLocalRepository<Manifest>({
  name: "manifests",
  schema: ManifestSchema as never,
  seed: [] as never,
  version: 1,
  idPrefix: "man",
});
export const manifestHooks = createEntityHooks("manifests", manifestRepo);
export const MANIFESTS_KEY = "manifests";

const EVERYTHING = { pageSize: Number.MAX_SAFE_INTEGER };
const fail = (error: string): Outcome => ({ ok: false, error });
const ledgerReason = (e: unknown) => {
  const errors = (e as { fieldErrors?: Record<string, string[]> }).fieldErrors;
  return (errors ? Object.values(errors).flat()[0] : undefined) ?? "The stock could not be moved.";
};

export type ManifestOp =
  | { kind: "create"; courier: Manifest["courier"] }
  | { kind: "add"; id: string; number: string }
  | { kind: "remove"; id: string; shipmentId: string }
  | { kind: "close"; id: string };

const inFlight = new Map<string, Promise<Outcome>>(); // a double click joins the first request

async function run(op: ManifestOp, by: string, send: (customerId: string, ctx: MessageCtx) => Promise<void>): Promise<Outcome> {
  const now = new Date();
  const manifests = (await manifestRepo.list(EVERYTHING)).items;
  if (op.kind === "create") {
    const made = await manifestRepo.create({
      number: nextNumber("MAN", manifests.map((m) => m.number)),
      courier: op.courier,
      shipmentIds: [],
      status: "open",
    });
    return { ok: true, id: made.id };
  }
  const manifest = manifests.find((m) => m.id === op.id);
  if (!manifest) return fail("We could not find this manifest.");
  const shipments = (await shipmentRepo.list(EVERYTHING)).items as Shipment[];
  const save = async (r: ManifestResult): Promise<Outcome> => {
    if (!r.ok) return fail(r.error);
    const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = r.value;
    await manifestRepo.update(manifest.id, rest);
    return { ok: true, id: manifest.id };
  };

  if (op.kind === "add") {
    const number = op.number.trim().toUpperCase();
    const shipment = shipments.find((s) => s.number === number);
    if (!shipment) return fail(`We could not find shipment ${op.number.trim()}.`);
    return save(addShipment(manifest, shipment, manifests));
  }
  if (op.kind === "remove") return save(removeShipment(manifest, op.shipmentId));

  // Close: ship every shipment in one ledger batch, or none.
  const closed = closeManifest(manifest, now.toISOString());
  if (!closed.ok) return fail(closed.error);
  let ledger = (await ledgerRepo.list(EVERYTHING)).items as Movement[];
  const orders = new Map<string, Order>();
  const steps: { shipment: Shipment; orderId: string; patch: object; orderPatch?: object; messages: { ctx: MessageCtx }[] }[] = [];
  const movements: Parameters<typeof ledgerRepo.append>[0] = [];
  for (const id of manifest.shipmentIds) {
    const shipment = shipments.find((s) => s.id === id);
    if (!shipment) return fail("A shipment on this manifest could not be found.");
    if (!orders.has(shipment.orderId)) {
      const order = await orderRepo.get(shipment.orderId);
      if (!order) return fail(`We could not find the order of ${shipment.number}.`);
      orders.set(order.id, order);
    }
    const order = orders.get(shipment.orderId) as Order;
    const step = shipShipment(shipment, order, ledger, { carrier: manifest.courier, trackingNo: `DEMO-AWB-${shipment.number}`, shippedAt: localToday(now) }, { at: now.toISOString(), by });
    if (!step.ok) return fail(`${shipment.number}: ${step.error}`);
    if (step.orderPatch) orders.set(order.id, { ...order, ...step.orderPatch } as Order); // the next shipment of this order sees these lines
    ledger = [...ledger, ...(step.movements as unknown as Movement[])];
    movements.push(...step.movements);
    steps.push({ shipment, orderId: order.id, patch: step.patch, orderPatch: step.orderPatch, messages: step.messages.filter((m) => m.event === "shipped") });
  }
  try {
    await ledgerRepo.append(movements);
  } catch (e) {
    return fail(ledgerReason(e));
  }
  for (const s of steps) {
    await shipmentRepo.update(s.shipment.id, s.patch as never);
    if (s.orderPatch) await orderRepo.update(s.orderId, s.orderPatch as never);
  }
  const done = await save(closed);
  for (const s of steps) for (const m of s.messages) await send(orders.get(s.orderId)!.customerId, m.ctx);
  return done;
}

/** One action per manifest change; each runs in the order queue and a second click on the same one joins the first. */
export function useManifestAction() {
  const { user } = useSession();
  const qc = useQueryClient();
  const ctx = useRef<MessageCtx | undefined>(undefined);
  const sendShipped = useSendMessages("shipped", () => ctx.current as MessageCtx);
  const send = async (customerId: string, c: MessageCtx) => {
    const customer = await customerRepo.get(customerId);
    ctx.current = c;
    if (customer) await sendShipped([customer]);
  };
  return async (op: ManifestOp): Promise<Outcome> => {
    const key = JSON.stringify(op);
    const running = inFlight.get(key);
    if (running) return running;
    const result = inLine(async () => {
      const r = await run(op, user.name, send);
      await Promise.all([MANIFESTS_KEY, SHIPMENTS_KEY, "sales-orders", MOVEMENTS_KEY].map((k) => qc.invalidateQueries({ queryKey: [k] })));
      return r;
    }).finally(() => inFlight.delete(key));
    inFlight.set(key, result);
    return result;
  };
}
