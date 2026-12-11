// S3.2.4 edge cases: the order view, the demo form and the list, per role; the route's ?id=; the messages panel filter.
import type { Order } from "@enzi/domain/sales/order";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import ViewPage from "@/app/(console)/selling/orders/view/page";
import NewPage from "@/app/(console)/selling/orders/new/page";
import seed from "@/src/data/seed/selling/orders.json";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { messageRepo } from "../messages/data";
import { orderRepo } from "./data";
import { OrderDetail } from "./order-detail";
import { OrderForm } from "./order-form";
import { OrderList } from "./orders-list";

const state = vi.hoisted(() => ({ query: "" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(state.query),
}));

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
});
beforeEach(() => {
  localStorage.clear();
  state.query = "";
});

const USERS = { founder: "usr-sujith", support: "usr-neha", warehouse: "usr-rajesh", store: "usr-priya", finance: "usr-farah", auditor: "usr-anil" } as const;
const BASE = seed[0] as unknown as Omit<Order, "id" | "createdAt" | "updatedAt">;
const CREATE = "Record a paid web order (demo)";
const BUTTONS = ["Cancel lines", "Change size", "Reserve waiting lines"];
const shown = () => BUTTONS.filter((name) => screen.queryAllByRole("button", { name }).length > 0);

describe("buttons per role", () => {
  it.each([
    ["founder", true],
    ["support", true],
    ["warehouse", false],
    ["store", false],
    ["finance", false],
    ["auditor", false],
  ] as const)("%s: the list offers the demo order button = %s", async (role, offered) => {
    renderAs(<OrderList />, USERS[role]);
    await screen.findByRole("heading", { level: 1, name: "Orders" });
    expect(screen.queryAllByRole("link", { name: CREATE }).length > 0).toBe(offered);
  });

  it.each(["warehouse", "store", "finance", "auditor"] as const)("%s: the demo form is read-only", async (role) => {
    renderAs(<OrderForm />, USERS[role]);
    expect(await screen.findByText("You can view this but not change it.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Payment succeeded (demo)" })).not.toBeInTheDocument();
  });

  it("support can open the demo form", async () => {
    renderAs(<OrderForm />, USERS.support);
    expect(await screen.findByRole("button", { name: "Payment succeeded (demo)" })).toBeInTheDocument();
  });

  it.each([
    ["founder", ["Cancel lines", "Change size", "Reserve waiting lines"]],
    ["support", ["Cancel lines", "Change size"]],
    ["warehouse", ["Reserve waiting lines"]],
    ["store", []],
    ["finance", []],
    ["auditor", []],
  ] as const)("%s on a waiting order sees %j", async (role, expected) => {
    renderAs(<OrderDetail id="ord-seed-10" />, USERS[role]);
    await screen.findByRole("heading", { level: 1, name: "ENZ-100239" });
    await waitFor(() => expect(shown()).toEqual(expected));
  });

  it("a fully reserved order offers no reserve button, even to the founder", async () => {
    renderAs(<OrderDetail id="ord-seed-01" />, USERS.founder);
    await screen.findByRole("button", { name: "Cancel lines" });
    expect(screen.queryByRole("button", { name: "Reserve waiting lines" })).not.toBeInTheDocument();
  });
});

describe("change controls by status", () => {
  it("a cancelled order hides the change controls and the stepper", async () => {
    renderAs(<OrderDetail id="ord-seed-05" />, USERS.founder); // fully cancelled seed
    await screen.findByRole("heading", { level: 1, name: "ENZ-100234" });
    expect(shown()).toEqual([]);
    expect(screen.queryByRole("list", { name: "Progress" })).not.toBeInTheDocument();
  });

  it("a fully shipped order hides the change controls", async () => {
    const o = await orderRepo.createWithId("ord-shipped", {
      ...BASE,
      number: "ENZ-100990",
      lines: [{ skuId: "sku-pace-tee-charcoal-xl", qty: 1, unitPrice: 2299, reservedQty: 0, shippedQty: 1, cancelledQty: 0, returnedQty: 0 }],
    });
    renderAs(<OrderDetail id={o.id} />, USERS.founder);
    await screen.findByRole("heading", { level: 1, name: "ENZ-100990" });
    expect(shown()).toEqual([]);
  });

  it("a partly shipped order keeps the controls (the domain refuses on the shipped line)", async () => {
    const o = await orderRepo.createWithId("ord-partly", {
      ...BASE,
      number: "ENZ-100991",
      lines: [
        { skuId: "sku-pace-tee-charcoal-xl", qty: 1, unitPrice: 2299, reservedQty: 0, shippedQty: 1, cancelledQty: 0, returnedQty: 0 },
        { skuId: "sku-base-layer-navy-l", qty: 1, unitPrice: 2799, reservedQty: 1, shippedQty: 0, cancelledQty: 0, returnedQty: 0 },
      ],
    });
    renderAs(<OrderDetail id={o.id} />, USERS.support);
    expect(await screen.findByRole("button", { name: "Cancel lines" })).toBeInTheDocument();
  });

  it("the cancel button stays disabled for 0 or a blank count", async () => {
    renderAs(<OrderDetail id="ord-seed-01" />, USERS.founder);
    const input = await screen.findByLabelText("Cancel pieces of Pace Tee · Charcoal · XL");
    expect(screen.getByRole("button", { name: "Cancel lines" })).toBeDisabled();
    fireEvent.change(input, { target: { value: "0" } });
    expect(screen.getByRole("button", { name: "Cancel lines" })).toBeDisabled();
  });

  it("the size list never offers the line's own size", async () => {
    renderAs(<OrderDetail id="ord-seed-01" />, USERS.founder);
    fireEvent.keyDown(await screen.findByRole("combobox", { name: "New size for Pace Tee · Charcoal · XL" }), { key: "Enter" });
    const options = (await screen.findAllByRole("option")).map((o) => o.textContent ?? "");
    expect(options.length).toBeGreaterThan(0);
    expect(options.some((t) => t.startsWith("XL ("))).toBe(false);
  });
});

describe("the view route's ?id=", () => {
  it.each(["", "id=", "id=%20%20"])("query %j says no record was chosen", async (q) => {
    state.query = q;
    renderAs(<ViewPage />);
    expect(await screen.findByText("No record was chosen.")).toBeInTheDocument();
  });

  it("an unknown id says not found with a way back", async () => {
    state.query = "id=ord-nope";
    renderAs(<ViewPage />);
    expect(await screen.findByText("We could not find this order.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to orders" })).toHaveAttribute("href", "/selling/orders");
  });

  it("a known id shows the order", async () => {
    state.query = "id=ord-seed-02";
    renderAs(<ViewPage />);
    expect(await screen.findByRole("heading", { level: 1, name: "ENZ-100231" })).toBeInTheDocument();
  });

  it("the new route renders the demo form", async () => {
    renderAs(<NewPage />);
    expect(await screen.findByRole("heading", { level: 1, name: CREATE })).toBeInTheDocument();
  });
});

describe("the messages panel on the order", () => {
  it("shows only this order's messages for this customer", async () => {
    const msg = (customerId: string, refId: string, text: string) =>
      messageRepo.create({ at: "2026-12-10T10:00:00.000Z", customerId, channel: "whatsapp", event: "order-confirmed", text, refType: "sales-order", refId, status: "demo – not sent" });
    await msg("cus-003", "ord-seed-01", "THIS ORDER");
    await msg("cus-003", "ord-seed-05", "OTHER ORDER SAME CUSTOMER");
    await msg("cus-999", "ord-seed-01", "SAME REF OTHER CUSTOMER");
    renderAs(<OrderDetail id="ord-seed-01" />, USERS.founder);
    expect(await screen.findByText("THIS ORDER")).toBeInTheDocument();
    expect(screen.queryByText("OTHER ORDER SAME CUSTOMER")).not.toBeInTheDocument();
    expect(screen.queryByText("SAME REF OTHER CUSTOMER")).not.toBeInTheDocument();
  });
});

describe("the demo form's sellable hint", () => {
  const pick = async (label: string, option: RegExp | string) => {
    fireEvent.keyDown(await screen.findByRole("combobox", { name: label }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("option", { name: option }));
  };

  it("says the rest waits only above the sellable count", async () => {
    renderAs(<OrderForm />, USERS.founder);
    await pick("Style", "Pace Tee");
    await pick("Colour", "Ember");
    await pick("Size", "M");
    const hint = await screen.findByText(/sellable online/);
    const n = Number(/(\d+) sellable online/.exec(hint.textContent ?? "")![1]);
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: String(n) } });
    expect(screen.getByText(/sellable online/).textContent).not.toMatch(/the rest waits/);
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: String(n + 1) } });
    expect(screen.getByText(/sellable online/).textContent).toMatch(/the rest waits for stock/);
  });

  it("a size with nothing sellable shows 0 and that the rest waits", async () => {
    renderAs(<OrderForm />, USERS.founder);
    await pick("Style", "Pace Tee");
    await pick("Colour", "Ember");
    await pick("Size", "XXL");
    expect(await screen.findByText(/^0 sellable online .*the rest waits for stock/)).toBeInTheDocument();
  });
});
