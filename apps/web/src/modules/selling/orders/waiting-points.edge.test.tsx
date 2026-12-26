// E35.4 edges on the web order form: the hint under "Points to redeem", and a refusal that keeps the form as typed.
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { pointsRepo } from "../customers/data";
import { orderRepo } from "./data";
import { OrderForm } from "./order-form";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const ALL = { pageSize: 10_000 };
const row = (id: string, customerId: string, at: string, points: number, ref: string) => ({ id, customerId, at, points, ref, kind: "earn", createdAt: `${at}T06:00:00.000Z`, updatedAt: `${at}T06:00:00.000Z` });

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
});
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("enzi:v1:promotions", "[]");
  localStorage.setItem(
    "enzi:v1:loyalty-entries",
    JSON.stringify([
      row("p1", "cus-001", "2026-10-01", 300, "demo-old"),
      row("p2", "cus-001", "2026-12-01", 126, "BD-R-9001"),
      row("p3", "cus-001", "2026-12-09", 50, "ENZ-100230"), // demo web order, nothing sent yet
      row("p4", "cus-005", "2026-07-13", 55, "demo-ord-5b"),
    ]),
  );
  push.mockClear();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-10T06:30:00Z") });
});
afterEach(() => vi.useRealTimers());

const type = async (label: string, value: string) => fireEvent.change(await screen.findByLabelText(label), { target: { value } });
const pick = async (label: string, option: string) => {
  fireEvent.keyDown(await screen.findByRole("combobox", { name: label }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
};

it("the hint follows the customer: usable and waiting points, only the balance when none wait, no field for a guest", async () => {
  renderAs(<OrderForm />);
  await type("Customer mobile number", "9800010001");
  expect(await screen.findByText("300 available, ₹1 each · 126 from 17 Dec · 50 after delivery")).toBeInTheDocument();
  await type("Customer mobile number", "9800010005");
  expect(await screen.findByText("55 available, ₹1 each")).toBeInTheDocument();
  await type("Customer mobile number", "9800010030");
  await waitFor(() => expect(screen.queryByLabelText("Points to redeem")).not.toBeInTheDocument());
});

it("one point too many is refused and the form keeps what was typed; exactly the usable points are taken", async () => {
  renderAs(<OrderForm />);
  const before = (await orderRepo.list(ALL)).total;
  const typed = { "Customer mobile number": "9800010001", "Ship to: name": "Demo Buyer", "Address line": "12 Demo Road", City: "Pune", "PIN code": "411001" };
  for (const [label, value] of Object.entries(typed)) await type(label, value);
  await pick("State", "MH");
  await pick("Style", "Pace Tee");
  await pick("Colour", "Ember");
  await pick("Size", "M");
  await type("Points to redeem", "301");
  const save = screen.getByRole("button", { name: "Payment succeeded (demo)" });
  fireEvent.click(save);
  expect(await screen.findByText("Only 300 points can be used now; 176 more after the return window.")).toBeInTheDocument();
  for (const [label, value] of Object.entries(typed)) expect(screen.getByLabelText(label), label).toHaveValue(value);
  expect(screen.getByLabelText("Points to redeem")).toHaveValue(301);
  expect(screen.getByRole("combobox", { name: "Size" })).toHaveTextContent("M");
  expect((await orderRepo.list(ALL)).total).toBe(before);

  await type("Points to redeem", "300");
  await waitFor(() => expect(save).toBeEnabled());
  fireEvent.click(save);
  await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
  expect((await pointsRepo.list(ALL)).items.filter((p) => p.kind === "redeem").map((p) => p.points)).toEqual([300]);
});
