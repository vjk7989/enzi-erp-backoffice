// E35.4 edges at the till: the payment dialog offers only the points that can be used now.
import { skusOf, type Style } from "@enzi/domain/product/style";
import { onHand } from "@enzi/domain/stock/ledger";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import seedStyles from "@/src/data/seed/stock/styles.json";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { pointsRepo } from "../customers/data";
import { orderRepo } from "../orders/data";
import { shipmentRepo } from "../shipments/repo";
import { ALL, saleRepo } from "./data";
import { TillPage } from "./till-page";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const PRIYA = "usr-priya";
const BANDRA = "loc-store-bandra"; // its till is open in the demo data
const AARAV = "9800010001";
const VIVAAN = "9800010005";
const GUEST = "9800010030";
const row = (id: string, customerId: string, at: string, points: number, ref: string) => ({ id, customerId, at, points, ref, kind: "earn", createdAt: `${at}T06:00:00.000Z`, updatedAt: `${at}T06:00:00.000Z` });

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("enzi:v1:promotions", "[]");
  localStorage.setItem(
    "enzi:v1:loyalty-entries",
    JSON.stringify([row("p1", "cus-001", "2026-10-01", 300, "demo-old"), row("p2", "cus-001", "2026-12-01", 126, "BD-R-9001"), row("p3", "cus-005", "2026-07-13", 55, "demo-ord-5b")]),
  );
  push.mockClear();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-11T06:30:00Z") });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const find = async (phone: string) => {
  fireEvent.change(await screen.findByLabelText("Customer mobile number"), { target: { value: phone } });
  fireEvent.click(screen.getByRole("button", { name: "Find customer" }));
};
/** The till with one piece in the basket and this customer. */
const ready = async (phone: string) => {
  const moves = (await ledgerRepo.list({ pageSize: 100_000 })).items;
  const sku = (seedStyles as never as Style[])
    .filter((s) => s.memberPrice)
    .flatMap((s) => skusOf(s))
    .find((k) => onHand(moves, { skuId: k.id, locationId: BANDRA, state: "ready", ownerId: "co-in" }) > 0)!;
  renderAs(<TillPage />, PRIYA);
  await find(phone);
  await screen.findByRole("status");
  fireEvent.change(screen.getByLabelText("SKU code"), { target: { value: sku.code } });
  fireEvent.click(screen.getByRole("button", { name: "Add item" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Take payment" })).toBeEnabled());
};
const pay = async () => {
  fireEvent.click(screen.getByRole("button", { name: "Take payment" }));
  return within(await screen.findByRole("dialog"));
};
const set = (d: Awaited<ReturnType<typeof pay>>, label: string, value: number) => fireEvent.change(d.getByLabelText(label), { target: { value: String(value) } });

it("offers 300 of 426: 301 is refused and sells nothing, exactly 300 is taken", async () => {
  await ready(AARAV);
  expect(await screen.findByText(/ · 426 points · 300 can be used now · 126 from 17 Dec · store credit /)).toBeInTheDocument();
  const d = await pay();
  expect(await d.findByText("Available 300 points")).toBeInTheDocument();
  const total = Number(d.getByText(/^Total to pay/).textContent!.replace(/[^\d.]/g, ""));
  const sales = (await saleRepo.list(ALL)).total;

  set(d, "Points to use", 301);
  set(d, "Card (₹)", total - 301);
  fireEvent.click(d.getByRole("button", { name: "Complete sale" }));
  expect(await d.findByRole("alert")).toHaveTextContent("Only 300 points can be used now; 126 more after the return window.");
  expect(d.getByLabelText("Points to use")).toHaveValue("301");
  expect((await saleRepo.list(ALL)).total).toBe(sales);
  expect((await pointsRepo.list(ALL)).total).toBe(3);

  set(d, "Points to use", 300);
  set(d, "Card (₹)", total - 300);
  await waitFor(() => expect(d.getByRole("button", { name: "Complete sale" })).toBeEnabled());
  fireEvent.click(d.getByRole("button", { name: "Complete sale" }));
  await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
  expect((await pointsRepo.list(ALL)).items.filter((p) => p.kind === "redeem").map((p) => [p.customerId, p.points])).toEqual([["cus-001", 300]]);
});

type Lister = { list(q?: object): Promise<unknown> };
it.each<[string, Lister]>([
  ["orders", orderRepo],
  ["shipments", shipmentRepo],
])("while the %s are loading no points are offered; the open dialog follows when they arrive", async (_, repo) => {
  let arrive = () => {};
  const gate = new Promise<void>((r) => (arrive = r));
  const list = repo.list.bind(repo);
  vi.spyOn(repo, "list").mockImplementation((q) => gate.then(() => list(q)));
  await ready(AARAV);
  const d = await pay();
  expect(d.getByText("Available 0 points")).toBeInTheDocument();
  expect(screen.queryByText(/can be used now/)).not.toBeInTheDocument();
  await act(async () => arrive());
  expect(await d.findByText("Available 300 points")).toBeInTheDocument();
});

it("another customer on the open till: each sees their own points, a guest none, and nothing typed carries over", async () => {
  await ready(AARAV);
  await screen.findByText(/300 can be used now/);
  const first = await pay();
  set(first, "Points to use", 300);
  const back = async () => {
    fireEvent.click(screen.getByRole("button", { name: "Back to the till" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  };
  await back();

  await find(VIVAAN); // 55 old points, none waiting: no hint
  expect(await screen.findByText(/ · Member · 55 points · store credit /)).toBeInTheDocument();
  const second = await pay();
  expect(second.getByText("Available 55 points")).toBeInTheDocument();
  expect(second.getByLabelText("Points to use")).toHaveValue("");
  await back();

  await find(GUEST);
  expect(await screen.findByText(/ · Guest · 0 points · store credit /)).toBeInTheDocument();
  expect((await pay()).queryByLabelText("Points to use")).not.toBeInTheDocument();
});
