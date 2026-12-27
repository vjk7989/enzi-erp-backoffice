// E33.10 AC3: the books of example B (docs/bmad/epics/e33-incoming-shipments.md, section 4), through the real actions and the real posting runner.
// One garment sold online for Rs 2,100, of which Rs 100 is IGST. It cost Rs 700 (the Classic Tee's standard cost). Amounts below are rupees.
import type { Ctx } from "@enzi/domain/procurement/requisition";
import { reserve } from "@enzi/domain/sales/order";
import { renderHook } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { useReturnAction } from "../selling/customer-returns/actions";
import { customerReturnRepo } from "../selling/customer-returns/data";
import { orderRepo } from "../selling/orders/data";
import { useShipmentAction } from "../selling/shipments/data";
import { shipmentRepo } from "../selling/shipments/repo";
import { ledgerRepo } from "../stock/ledger/data";
import { claimRepo, raiseClaimNow, recoverClaimNow } from "./claims/data";
import { journalRepo } from "./data";
import { postNewEvents } from "./posting";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

const ALL = { pageSize: 100_000 } as const;
const DAY = "2026-12-11";
const SKU = "sku-classic-tee-bone-m";
const ORDER = "ord-edge-b";
const ctx = (): Ctx => ({ user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: new Date().toISOString() });
/** Customer service raises the claim; finance records the money. */
const support = (): Ctx => ({ ...ctx(), user: { id: "usr-neha", name: "Neha", role: "support" } });

let clock = 0;
const tick = () => vi.setSystemTime(new Date(Date.parse(`${DAY}T06:00:00.000Z`) + ++clock * 60_000));

beforeEach(() => {
  localStorage.clear();
  clock = 0;
  vi.useFakeTimers({ toFake: ["Date"] });
  tick();
});
afterEach(() => vi.useRealTimers());

function founder() {
  localStorage.setItem(SESSION_KEY, "usr-sujith");
  return renderHook(() => ({ ship: useShipmentAction(), ret: useReturnAction() }), { wrapper: AppProviders }).result.current;
}
async function did(step: Promise<{ ok: true; id: string } | { ok: false; error: string }>) {
  const r = await step;
  tick();
  if (!r.ok) throw new Error(r.error);
  return r.id;
}

/** A paid order for `pieces`, each sent in its own parcel; returns the parcels' ids. Ten more are on hand, so the online buffer does not bite. */
async function sent(pieces: number): Promise<string[]> {
  const at = new Date().toISOString();
  const place = { skuId: SKU, locationId: "loc-bhiwandi", ownerId: "co-in", state: "ready", at, by: "Edge" } as const;
  await ledgerRepo.append([{ ...place, qty: pieces + 10, kind: "opening", refType: "opening", refId: "edge-b" }]);
  const line = { skuId: SKU, qty: pieces, unitPrice: 2100, reservedQty: 0, shippedQty: 0, cancelledQty: 0, returnedQty: 0 };
  const held = reserve({ id: ORDER, lines: [line] }, (await ledgerRepo.list(ALL)).items, { at, by: "Edge" });
  if (!held.ok) throw new Error(held.error);
  await ledgerRepo.append(held.movements);
  await orderRepo.createWithId(ORDER, {
    number: "ENZ-900002", customerId: "cus-018", channel: "web", shipping: 0, lines: held.patch.lines,
    shipTo: { name: "Edge", phone: "+919800010018", line: "1 Edge Road", city: "Jaipur", stateCode: "RJ", pin: "302001" },
    payment: { method: "upi", gatewayRef: "DEMO-PAY-900002", paidAt: at, amount: 2100 * pieces, storeCredit: 0, points: 0 },
  } as never);
  tick();
  const ids: string[] = [];
  for (let i = 0; i < pieces; i++) {
    const { ship } = founder();
    const id = await did(ship({ kind: "create", orderId: ORDER, lines: [{ skuId: SKU, qty: 1 }] }));
    await did(ship({ kind: "pick", id }));
    await did(ship({ kind: "pack", id }));
    await did(ship({ kind: "ship", id, carrier: "Fast Courier", trackingNo: `FC-${i}`, shippedAt: DAY }));
    ids.push(id);
  }
  return ids;
}

type Entry = { type: string; date: string; lines: Record<string, number> };
const known = new Set<string>();
/** Posts everything new and gives each entry it added as account: debit less credit, in rupees. */
async function posted(): Promise<Entry[]> {
  tick();
  expect((await postNewEvents(ctx())).refusal).toBeUndefined();
  const added = (await journalRepo.list(ALL)).items.filter((j) => !known.has(j.id));
  for (const j of added) known.add(j.id);
  return added.map((j) => ({ type: j.source === "manual" ? "manual" : j.source.type, date: j.date, lines: Object.fromEntries(j.lines.map((l) => [l.account, (l.debit - l.credit) / 100])) }));
}
beforeEach(async () => {
  known.clear();
  await posted(); // the seed's own events are not part of the example
});

const SALE = { "2300": 2100, "4010": -2000, "2220": -100 };
const COST = { "5000": 700, "1300": -700 };
const REFUND = { "4050": 2000, "2220": 100, "2400": -2100 };
const linesOf = (entries: Entry[], type: string) => entries.filter((e) => e.type === type).map((e) => e.lines);

it("example B: sold, lost and refunded, and the courier pays Rs 1,800; the Rs 700 stays in 5000", async () => {
  const [parcel] = await sent(1);
  const shipped = await posted();
  expect(shipped.map((e) => e.type).sort()).toEqual(["cogs", "web-invoice", "web-payment"]);
  expect(linesOf(shipped, "web-invoice")).toEqual([SALE]);
  expect(linesOf(shipped, "cogs")).toEqual([COST]);
  const stock = (await ledgerRepo.list(ALL)).total;

  const { ret } = founder();
  const id = await did(ret({ kind: "lost", shipmentId: parcel!, reason: "Courier says so" }));
  expect(await posted()).toEqual([]); // the loss alone books nothing
  await did(ret({ kind: "refund", id }));
  expect(await posted()).toEqual([{ type: "credit-note", date: DAY, lines: REFUND }]);
  expect((await ledgerRepo.list(ALL)).total).toBe(stock);

  const claim = await raiseClaimNow({ source: { type: "parcel", id: parcel! }, companyId: "co-in", against: "Fast Courier", about: "Parcel lost", currency: "INR", value: 2100 }, support());
  if (!claim.ok) throw new Error(claim.error);
  expect(await posted()).toEqual([]); // nothing until the money comes
  expect(await recoverClaimNow(claim.claim.id, { amount: 1800, on: DAY }, ctx())).toMatchObject({ ok: true });
  expect(await posted()).toEqual([{ type: "claim-recovery", date: DAY, lines: { "1100": 1800, "4200": -1800 } }]);
  expect(await posted()).toEqual([]); // a second run adds nothing
  expect((await ledgerRepo.list(ALL)).total).toBe(stock);
});

it("the courier's money before the refund gives the same two entries", async () => {
  const [parcel] = await sent(1);
  await posted();
  const { ret } = founder();
  const id = await did(ret({ kind: "lost", shipmentId: parcel!, reason: "Courier says so" }));
  await raiseClaimNow({ source: { type: "parcel", id: parcel! }, companyId: "co-in", against: "Fast Courier", about: "Parcel lost", currency: "INR", value: 2100 }, support());
  await recoverClaimNow((await claimRepo.list(ALL)).items[0]!.id, { amount: 1800, on: DAY }, ctx());
  expect((await posted()).map((e) => e.lines)).toEqual([{ "1100": 1800, "4200": -1800 }]);
  await did(ret({ kind: "refund", id }));
  expect((await posted()).map((e) => e.lines)).toEqual([REFUND]);
});

it("two parcels with the same item, one lost and one sent back: only the piece that came back leaves 5000", async () => {
  const [lost, kept] = await sent(2);
  const shipped = await posted();
  expect(linesOf(shipped, "cogs")).toEqual([COST, COST]);
  const { ship, ret } = founder();
  await did(ship({ kind: "out", id: kept! }));
  await did(ship({ kind: "delivered", id: kept! }));
  const gone = await did(ret({ kind: "lost", shipmentId: lost!, reason: "Courier says so" }));
  await did(ret({ kind: "refund", id: gone }));
  const back = await did(ret({ kind: "request", orderId: ORDER, lines: [{ skuId: SKU, qty: 1, reason: "defect" }] }));
  await did(ret({ kind: "approve", id: back }));
  await did(ret({ kind: "in-transit", id: back }));
  await did(ret({ kind: "receive", id: back }));
  await did(ret({ kind: "inspect", id: back, results: [{ skuId: SKU, ready: 1, rework: 0, rejected: 0 }] }));
  await did(ret({ kind: "refund", id: back }));
  const after = await posted();
  expect(linesOf(after, "credit-note")).toEqual([REFUND, REFUND]);
  expect(linesOf(after, "cogs-return")).toEqual([{ "1300": 700, "5000": -700 }]);
  expect(after).toHaveLength(3);
  expect([...shipped, ...after].reduce((s, e) => s + (e.lines["5000"] ?? 0), 0)).toBe(700);
  expect((await customerReturnRepo.list(ALL)).items.filter((r) => r.orderId === ORDER)).toHaveLength(2);
  expect((await shipmentRepo.get(lost!))!.status).toBe("lost");
});
