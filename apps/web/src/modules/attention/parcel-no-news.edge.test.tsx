// E33.10 AC4: "No news for 12 days: ask the courier" for support, from the policy's day on (default 10, FQ7). Tests run in India time.
import { policyProblem } from "@enzi/domain/policy";
import type { Shipment } from "@enzi/domain/sales/shipment";
import { act, renderHook, waitFor } from "@testing-library/react";

import shipmentSeed from "@/src/data/seed/selling/shipments.json";
import { savePolicy } from "@/src/data/policies";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { useReturnAction } from "../selling/customer-returns/actions";
import { useShipmentAction } from "../selling/shipments/data";
import { buildAttention, itemsFor, type Attention, type AttentionData, type Person } from "./engine";
import { useAttention } from "./use-attention";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

const founder: Person = { id: "u-f", name: "Sujith", role: "founder" };
const support: Person = { id: "u-s", name: "Neha", role: "support" };
const warehouse: Person = { id: "u-w", name: "Rajesh", role: "warehouse" };

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 15, 12) });
});
afterEach(() => vi.useRealTimers());

/** A parcel whose last news came at `at`. */
const parcel = (at: string, over: Partial<Shipment> = {}): Shipment =>
  ({ id: "sh1", number: "SHP-000001", orderId: "o1", status: "shipped", carrier: "Fast Courier", trackingNo: "FC-1", attempts: [], history: [{ at: "2026-11-01T06:00:00.000Z", by: "A", text: "Packed" }, { at, by: "A", text: "Shipped" }], ...over }) as Shipment;
const all = (shipments: Shipment[], today: string, users: Person[] = [founder, support, warehouse]): Attention[] =>
  buildAttention({ pos: [], rfqs: [], samples: [], requisitions: [], contractItems: [], users, supplierName: () => "s", shipments } as unknown as AttentionData, founder, today);
const quiet = (...a: Parameters<typeof all>) => all(...a).filter((i) => i.kind === "parcel-no-news");

const NOON_5TH = "2026-12-05T06:30:00.000Z";

it("nothing on day 9, raised on day 10 and still there later, always due on day 10", () => {
  expect(quiet([parcel(NOON_5TH)], "2026-12-14")).toEqual([]);
  expect(quiet([parcel(NOON_5TH)], "2026-12-15")).toMatchObject([{ dueAt: "2026-12-15", title: expect.stringContaining("No news for 10 days: ask the courier"), recordHref: "/selling/shipments/view?id=sh1" }]);
  expect(quiet([parcel(NOON_5TH)], "2027-01-04")).toMatchObject([{ dueAt: "2026-12-15", title: expect.stringContaining("No news for 30 days") }]);
});

it("counts from the last news on its day in India, not from the first entry", () => {
  // 20:00 UTC on the 5th is 01:30 on the 6th in India.
  const late = parcel("2026-12-05T20:00:00.000Z");
  expect(quiet([late], "2026-12-15")).toEqual([]);
  expect(quiet([late], "2026-12-16")).toHaveLength(1);
});

it("only a parcel under way counts; an old row without history raises nothing", () => {
  const raised = (status: string) => quiet([parcel(NOON_5TH, { status: status as Shipment["status"] })], "2026-12-20").length;
  for (const s of ["shipped", "out-for-delivery", "undelivered", "rto-in-transit"]) expect(raised(s), s).toBe(1);
  for (const s of ["pick", "picked", "packed", "delivered", "rto-received", "lost"]) expect(raised(s), s).toBe(0);
  expect(quiet([parcel(NOON_5TH, { history: [] }), parcel(NOON_5TH, { id: "sh2", history: undefined as never })], "2026-12-20")).toEqual([]);
});

it("is support's own item, and the founder's when there is no support user", () => {
  const items = all([parcel(NOON_5TH)], "2026-12-15");
  const mine = (u: Person) => itemsFor(items, u).filter((i) => i.kind === "parcel-no-news");
  expect(mine(support)).toHaveLength(1);
  expect(mine(warehouse)).toEqual([]);
  expect(quiet([parcel(NOON_5TH)], "2026-12-15", [founder, warehouse])).toMatchObject([{ ownerId: founder.id }]);
});

it("the demo parcel that is already back, SHP-000005, gives no item; SHP-000006, still coming back since 4 Dec, does", () => {
  const refs = quiet(shipmentSeed as never, "2026-12-20").map((i) => i.ref);
  expect(refs).toContain("SHP-000006");
  expect(refs).not.toContain("SHP-000005");
});

/** The live queue of the signed-in user, with the steps that clear an item. Seed: SHP-000010 had its last news on 6 Dec. */
async function live(userId: string) {
  localStorage.setItem(SESSION_KEY, userId);
  const { result } = renderHook(() => ({ q: useAttention(), ret: useReturnAction(), ship: useShipmentAction() }), { wrapper: AppProviders });
  await waitFor(() => expect(result.current.q.loading).toBe(false));
  const has = () => result.current.q.all.some((i) => i.kind === "parcel-no-news" && i.recordId === "shp-seed-10");
  return { result, has };
}
const setDays = (days: number) => act(async () => void expect(await savePolicy("selling.lostAfterDays", days, { role: "founder" } as never)).toBeUndefined());

it("AC4: changing the policy changes the open queue at once, both ways", async () => {
  const { has } = await live("usr-neha"); // 15 Dec: 9 days without news
  expect(has()).toBe(false);
  await setDays(9);
  await waitFor(() => expect(has()).toBe(true));
  await setDays(60);
  await waitFor(() => expect(has()).toBe(false));
  await setDays(1);
  await waitFor(() => expect(has()).toBe(true));
  expect(policyProblem("selling.lostAfterDays", 0)).toBeDefined();
});

it.each(["news", "lost"] as const)("goes from the open queue when there is %s", async (what) => {
  vi.setSystemTime(new Date(2026, 11, 16, 12)); // day 10
  const { result, has } = await live("usr-neha");
  await waitFor(() => expect(has()).toBe(true));
  await act(async () => {
    const { ret, ship } = result.current;
    expect(await (what === "lost" ? ret({ kind: "lost", shipmentId: "shp-seed-10", reason: "No scan" }) : ship({ kind: "out", id: "shp-seed-10" }))).toMatchObject({ ok: true });
  });
  await waitFor(() => expect(has()).toBe(false));
});
