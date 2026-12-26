// E38.13 edge: the "Orders not shipped" tile and the orders list behind its link hold the same orders, for every status and role.
import { canSee } from "@enzi/domain/access";
import { orderStatus, type Order } from "@enzi/domain/sales/order";
import { cleanup, configure, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { resetAll } from "@/src/data/local-store";
import { readUsers } from "@/src/data/users";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { orderRepo } from "@/src/modules/selling/orders/data";
import { OrderList } from "@/src/modules/selling/orders/orders-list";
import { shipmentRepo } from "@/src/modules/selling/shipments/data";
import { AreaGuard } from "@/src/shell/area-guard";

import { seesEveryonesItems } from "./engine";
import { MorningNumbers } from "./morning-numbers";

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

const at = vi.hoisted(() => ({ path: "/", q: "" }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(at.q), useRouter: () => ({ push: vi.fn() }), usePathname: () => at.path }));

beforeEach(() => {
  localStorage.clear();
  resetAll();
  Object.assign(at, { path: "/", q: "" });
});

const ALL = { pageSize: 10_000 } as const;

/** Reads the tile as this person, then opens the screen behind its link in the same area guard as the app. */
async function follow(userId?: string) {
  const { unmount } = renderAs(<MorningNumbers />, userId);
  const link = (await screen.findByText("Orders not shipped")).closest("a")!;
  const n = Number(/\d+/.exec(link.textContent!)![0]);
  [at.path, at.q] = link.getAttribute("href")!.split("?") as [string, string];
  unmount();
  expect(at.path).toBe("/selling/orders");
  renderAs(<AreaGuard><OrderList /></AreaGuard>, userId);
  return n;
}

type Line = Partial<Order["lines"][number]>;
/** Order number, the status it must have, its lines (one piece each unless told), the states of its shipments. */
const CASES: [string, string, Line[], string[], boolean][] = [
  ["ENZ-900001", "waiting", [{}], [], true],
  ["ENZ-900002", "reserved", [{ reservedQty: 1 }], [], true],
  ["ENZ-900003", "picked", [{ reservedQty: 1 }], ["picked"], true],
  ["ENZ-900004", "packed", [{ reservedQty: 1 }], ["packed"], true],
  ["ENZ-900005", "waiting", [{ cancelledQty: 1 }, {}], [], true], // partly cancelled, the rest is still to send
  ["ENZ-900006", "partly-shipped", [{ shippedQty: 1 }, {}], ["shipped"], false],
  ["ENZ-900007", "shipped", [{ shippedQty: 1 }], ["shipped"], false],
  ["ENZ-900008", "delivered", [{ shippedQty: 1 }], ["delivered"], false],
  ["ENZ-900009", "cancelled", [{ cancelledQty: 1 }], [], false],
];

describe("Orders not shipped: tile and list", () => {
  it("hold exactly the same orders, whatever their status", async () => {
    const [seed] = (await orderRepo.list(ALL)).items;
    const [parcel] = (await shipmentRepo.list(ALL)).items;
    for (const o of (await orderRepo.list(ALL)).items) await orderRepo.remove(o.id);
    for (const s of (await shipmentRepo.list(ALL)).items) await shipmentRepo.remove(s.id);
    let shp = 900_000;
    for (const [number, status, lines, states] of CASES) {
      const order = await orderRepo.create({
        ...seed,
        number,
        // No order is unpaid: the nearest is one paid in full with store credit.
        payment: { ...seed.payment, amount: 0, storeCredit: 1000 },
        lines: lines.map((l) => ({ ...seed.lines[0], qty: 1, reservedQty: 0, shippedQty: 0, cancelledQty: 0, returnedQty: 0, ...l })),
      });
      for (const state of states) await shipmentRepo.create({ ...parcel, number: `SHP-${++shp}`, orderId: order.id, status: state as typeof parcel.status });
      expect(orderStatus(order, states.map((s) => ({ status: s })))).toBe(status);
    }

    const expected = CASES.filter((c) => c[4]).map((c) => c[0]);
    expect(await follow()).toBe(expected.length);
    await screen.findByText(`${expected.length} of ${CASES.length} orders`);
    expect(screen.getAllByRole("link", { name: /^ENZ-/ }).map((a) => a.textContent).sort()).toEqual(expected);
  });

  it("with no order at all the tile says 0 and the list says none matches", async () => {
    for (const o of (await orderRepo.list(ALL)).items) await orderRepo.remove(o.id);
    expect(await follow()).toBe(0);
    expect(await screen.findByText("No order matches this filter.")).toBeInTheDocument();
  });

  it("everyone who sees the tile can open its link and finds that many rows", async () => {
    const seers = readUsers().filter((u) => u.status !== "inactive" && seesEveryonesItems(u));
    expect(seers.map((u) => u.role).sort()).toEqual(expect.arrayContaining(["auditor", "founder"]));
    for (const u of seers) {
      expect(canSee(u, "selling")).toBe(true);
      const n = await follow(u.id);
      expect(await screen.findByText(new RegExp(`^${n} of [1-9]\\d* orders$`))).toBeInTheDocument();
      cleanup();
      at.path = "/";
    }
  });
});
