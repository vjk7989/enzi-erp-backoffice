// E36.3 edges: selling screens and records after a policy change: shipment, return, order and points.
import { POLICIES, type PolicyKey } from "@enzi/domain/policy";
import { act, fireEvent, renderHook, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { savePolicy } from "@/src/data/policies";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { useReturnAction } from "./customer-returns/actions";
import { ReturnForm } from "./customer-returns/return-form";
import { pointsRepo } from "./customers/data";
import { orderRepo } from "./orders/data";
import { OrderForm } from "./orders/order-form";
import { useShipmentAction } from "./shipments/data";
import { shipmentRepo } from "./shipments/repo";
import { ShipmentDetail } from "./shipments/shipment-detail";

const nav = vi.hoisted(() => ({ query: "" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams(nav.query) }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const FOUNDER = "usr-sujith";
const SUPPORT = "usr-neha";
const ALL = { pageSize: 100_000 };
const JOGGER = "sku-flex-jogger-sage-s"; // ord-seed-26, delivered 28 Nov
const save = (key: PolicyKey, value: number) => act(async () => expect(await savePolicy(key, value, { role: "founder" })).toBeUndefined());
const wrapper = ({ children }: { children: ReactNode }) => <AppProviders>{children}</AppProviders>;
const as = <T,>(hook: () => T, user = SUPPORT) => {
  localStorage.setItem(SESSION_KEY, user);
  return renderHook(hook, { wrapper }).result.current;
};
const on = (day: string) => vi.setSystemTime(new Date(`${day}T06:30:00.000Z`)); // noon in India

// Clearing the store clears the policies too, so every test starts and ends at the defaults.
beforeEach(() => {
  localStorage.clear();
  nav.query = "";
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-11T06:30:00.000Z") });
});
afterEach(() => {
  localStorage.clear();
  vi.useRealTimers();
});

describe("the shipment page", () => {
  it("follows a changed number of attempts, and with 1 the first failure sends the parcel back", async () => {
    renderAs(<ShipmentDetail id="shp-seed-12" />, SUPPORT); // out for delivery, no attempt yet
    expect(await screen.findByRole("button", { name: "Not delivered (attempt 1 of 3)" })).toBeInTheDocument();
    expect(screen.queryByText(/This is the last attempt/)).toBeNull();
    await save("selling.deliveryAttempts", 1);
    expect(screen.getByText(/This is the last attempt/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Reason it was not delivered"), { target: { value: "Shop closed" } });
    fireEvent.click(screen.getByRole("button", { name: "Not delivered (attempt 1 of 1)" }));
    expect(await screen.findByText("One attempt failed. The parcel is on its way back.")).toBeInTheDocument();
    expect((await shipmentRepo.get("shp-seed-12"))!.status).toBe("rto-in-transit");
  });

  it("a limit lowered below the attempts made: the parcel is untouched until its next failure, which is the last", async () => {
    const before = await shipmentRepo.get("shp-seed-07"); // two attempts failed
    await save("selling.deliveryAttempts", 1);
    expect(await shipmentRepo.get("shp-seed-07")).toEqual(before);
    const step = as(() => useShipmentAction());
    expect(await step({ kind: "out", id: "shp-seed-07" })).toMatchObject({ ok: true });
    renderAs(<ShipmentDetail id="shp-seed-07" />, SUPPORT);
    expect(await screen.findByText(/This is the last attempt/)).toBeInTheDocument();
    expect(await step({ kind: "undelivered", id: "shp-seed-07", reason: "Refused" })).toMatchObject({ ok: true });
    expect(await shipmentRepo.get("shp-seed-07")).toMatchObject({ status: "rto-in-transit", attempts: { length: 3 } });
  });

  it("a returned parcel stays returned, with its own number of attempts, when the limit is raised", async () => {
    const before = await shipmentRepo.get("shp-seed-05"); // three attempts, on its way back
    renderAs(<ShipmentDetail id="shp-seed-05" />, SUPPORT);
    const sentence = "Three attempts failed. The parcel is on its way back.";
    expect(await screen.findByText(sentence)).toBeInTheDocument();
    await save("selling.deliveryAttempts", 10);
    expect(screen.getByText(sentence)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Not delivered|Out for delivery/ })).toBeNull();
    expect(await shipmentRepo.get("shp-seed-05")).toEqual(before);
  });
});

it("returns: the open form names the window in force, and the request keeps to it on both sides", async () => {
  nav.query = "order=ord-seed-26";
  renderAs(<ReturnForm />, SUPPORT);
  expect(await screen.findByText(/Returns are accepted for 15 days after delivery\./)).toBeInTheDocument();
  await save("selling.returnWindowDays", 1);
  expect(screen.getByText(/Returns are accepted for 1 day after delivery\./)).toBeInTheDocument();
  const ask = as(() => useReturnAction());
  const request = () => ask({ kind: "request", orderId: "ord-seed-26", lines: [{ skuId: JOGGER, qty: 1, reason: "defect" }] });
  on("2026-11-30");
  expect(await request()).toEqual({ ok: false, error: "Returns are accepted for 1 day after delivery." });
  await save("selling.returnWindowDays", 0);
  on("2026-11-29");
  expect(await request()).toEqual({ ok: false, error: "Returns are accepted for 0 days after delivery." });
  on("2026-11-28");
  expect(await request()).toMatchObject({ ok: true });
});

it("orders: the open form counts with the buffer in force; reserved orders and points already earned are not rewritten", async () => {
  const records = async () => JSON.stringify([(await orderRepo.list(ALL)).items, (await pointsRepo.list(ALL)).items]);
  const before = await records();
  renderAs(<OrderForm copyId="ord-seed-01" />, FOUNDER);
  const shown = async () => Number(/^(\d+) sellable online/.exec((await screen.findAllByText(/sellable online/))[0].textContent!)![1]);
  await waitFor(async () => expect(await shown()).toBeGreaterThanOrEqual(0));
  await save("selling.onlineBuffer", 0);
  const all = await shown();
  expect(all).toBeGreaterThan(2);
  await save("selling.onlineBuffer", all - 1);
  expect(await shown()).toBe(1);
  await save("selling.onlineBuffer", all + 1);
  expect(await shown()).toBe(0);
  await save("selling.onlineBuffer", POLICIES["selling.onlineBuffer"].default);
  expect(await shown()).toBe(all - 2);
  await save("selling.rupeesPerPoint", 1);
  expect(await records()).toBe(before);
});
