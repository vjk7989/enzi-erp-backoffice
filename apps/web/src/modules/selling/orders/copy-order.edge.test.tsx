import { formatINR } from "@enzi/ui";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import NewOrderPage from "@/app/(console)/selling/orders/new/page";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { styleRepo } from "@/src/modules/stock/styles/data";
import { creditRepo, customerRepo, pointsRepo } from "../customers/data";
import { orderRepo } from "./data";
import { OrderDetail } from "./order-detail";
import { OrderForm } from "./order-form";

const push = vi.fn();
let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
  usePathname: () => "/selling/orders",
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const FOUNDER = "usr-sujith";
const EVERYTHING = { pageSize: 100_000 };
const stores = async () => ({
  orders: (await orderRepo.list(EVERYTHING)).items,
  ledger: (await ledgerRepo.list(EVERYTHING)).items,
  customers: (await customerRepo.list(EVERYTHING)).items,
  points: (await pointsRepo.list(EVERYTHING)).items,
  credit: (await creditRepo.list(EVERYTHING)).items,
});
const qtys = () => screen.getAllByLabelText("Quantity").map((i) => (i as HTMLInputElement).value);
const each = (rupees: number) => new RegExp(`${formatINR(rupees).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} each`);
const LEFT_OUT = /no longer sold and (was|were) left out/;

beforeAll(() => {
  // jsdom lacks what Radix Select calls when it opens.
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
});
beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  search = "";
});

describe("Copy order: who sees it (AC2)", () => {
  it.each([
    ["usr-sujith", "founder"],
    ["usr-neha", "support"],
  ])("%s (%s) with order.create sees Copy order", async (user) => {
    renderAs(<OrderDetail id="ord-seed-02" />, user);
    await screen.findByRole("heading", { level: 1, name: "ENZ-100231" });
    expect(screen.getByRole("link", { name: "Copy order" })).toHaveAttribute("href", "/selling/orders/new?copy=ord-seed-02");
  });

  it.each([
    ["usr-rajesh", "warehouse"],
    ["usr-anil", "auditor"],
    ["usr-farah", "finance"],
  ])("%s (%s) without order.create gets no Copy order", async (user) => {
    renderAs(<OrderDetail id="ord-seed-02" />, user);
    await screen.findByRole("heading", { level: 1, name: "ENZ-100231" });
    expect(screen.queryByRole("link", { name: "Copy order" })).not.toBeInTheDocument();
  });

  it("a user without order.create opening a copy link gets the read-only notice, not a form", async () => {
    renderAs(<OrderForm copyId="ord-seed-02" />, "usr-anil");
    expect(await screen.findByText("You can view this but not change it.")).toBeInTheDocument();
    expect(screen.queryByLabelText("Quantity")).not.toBeInTheDocument();
  });
});

describe("Copy order: what is copied (AC2, AC3)", () => {
  it("copies the ORDERED quantity, not the reserved quantity", async () => {
    renderAs(<OrderForm copyId="ord-seed-13" />, FOUNDER); // ordered 3, reserved 1
    await screen.findAllByLabelText("Quantity");
    expect(qtys()).toEqual(["3"]);
  });

  it("copies the customer's phone and the full ship-to address", async () => {
    const source = (await orderRepo.get("ord-seed-02"))!;
    renderAs(<OrderForm copyId="ord-seed-02" />, FOUNDER);
    expect(await screen.findByLabelText("Customer mobile number")).toHaveValue("+919800010031");
    expect(screen.getByLabelText("Ship to: name")).toHaveValue(source.shipTo.name);
    expect(screen.getByLabelText("Address line")).toHaveValue(source.shipTo.line);
    expect(screen.getByLabelText("City")).toHaveValue(source.shipTo.city);
    expect(screen.getByLabelText("State")).toHaveTextContent(source.shipTo.stateCode);
    expect(screen.getByLabelText("PIN code")).toHaveValue(source.shipTo.pin);
    expect(qtys()).toEqual(["2"]);
  });

  it("shows today's price when the MRP changed since the order", async () => {
    await styleRepo.update("sty-base-layer", { mrp: 3199 });
    renderAs(<OrderForm copyId="ord-seed-02" />, FOUNDER); // guest, paid 2799 each
    await screen.findAllByLabelText("Quantity");
    expect(await screen.findByText(each(3199))).toBeInTheDocument();
    expect(screen.queryByText(each(2799))).not.toBeInTheDocument();
  });

  it("offer code, points, store credit and payment method are not copied", async () => {
    // ord-seed-08: member, paid by wallet with ₹500 store credit
    renderAs(<OrderForm copyId="ord-seed-08" />, FOUNDER);
    await screen.findAllByLabelText("Quantity");
    expect(screen.getByLabelText("Offer code")).toHaveValue("");
    expect(screen.getByLabelText("Store credit to use")).toHaveValue(null);
    expect(screen.getByLabelText("Points to redeem")).toHaveValue(null);
    expect(screen.getByLabelText("Payment method")).toHaveTextContent("UPI");
    expect(screen.getByLabelText("Payment method")).not.toHaveTextContent("Wallet");
  });
});

describe("Copy order: styles no longer sold (AC4)", () => {
  it("every line left out (2 items): plural sentence and one blank line", async () => {
    await styleRepo.update("sty-pace-tee", { status: "discontinued" });
    await styleRepo.update("sty-base-layer", { status: "discontinued" });
    renderAs(<OrderForm copyId="ord-seed-01" />, FOUNDER);
    expect(await screen.findByText("2 items are no longer sold and were left out.")).toBeInTheDocument();
    expect(qtys()).toEqual(["1"]); // the form's usual blank line
    expect(screen.getByLabelText("Style")).toHaveTextContent("Choose a style");
    // The rest of the order is still copied.
    expect(screen.getByLabelText("Customer mobile number")).toHaveValue("+919800010003");
  });

  it("nothing left out: no sentence", async () => {
    renderAs(<OrderForm copyId="ord-seed-01" />, FOUNDER);
    await screen.findAllByLabelText("Quantity");
    expect(qtys()).toEqual(["1", "1"]);
    expect(screen.queryByText(LEFT_OUT)).not.toBeInTheDocument();
  });
});

describe("Copy order: nothing written until submit (AC5)", () => {
  it("opening the copy writes nothing to orders, the ledger (reservations), customers, points or credit", async () => {
    const before = await stores();
    renderAs(<OrderForm copyId="ord-seed-08" />, FOUNDER);
    await screen.findAllByLabelText("Quantity");
    expect(await stores()).toEqual(before);
    expect(push).not.toHaveBeenCalled();
  });

  it("submitting the copy records a new order with a new number at today's price; the source is unchanged", async () => {
    await styleRepo.update("sty-base-layer", { mrp: 3199 });
    const source = (await orderRepo.get("ord-seed-02"))!;
    const before = (await stores()).orders;
    renderAs(<OrderForm copyId="ord-seed-02" />, FOUNDER);
    await screen.findAllByLabelText("Quantity");
    fireEvent.click(screen.getByRole("button", { name: "Payment succeeded (demo)" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const added = (await stores()).orders.filter((o) => !before.some((b) => b.id === o.id));
    expect(added).toHaveLength(1);
    expect(added[0]!.number).not.toBe(source.number);
    expect(before.map((o) => o.number)).not.toContain(added[0]!.number);
    expect(added[0]!.customerId).toBe(source.customerId);
    expect(added[0]!.lines.map((l) => [l.skuId, l.qty, l.unitPrice])).toEqual([["sku-base-layer-navy-l", 2, 3199]]);
    expect(added[0]!.payment).toMatchObject({ method: "upi", storeCredit: 0, points: 0 });
    expect(await orderRepo.get("ord-seed-02")).toEqual(source);
  });
});

describe("Copy order: unknown id and the page route (AC6)", () => {
  it("an unknown id opens an empty form with a sentence", async () => {
    renderAs(<OrderForm copyId="ord-nope" />, FOUNDER);
    expect(await screen.findByText("We could not find this order.")).toBeInTheDocument();
    expect(screen.getByLabelText("Address line")).toHaveValue("");
    expect(qtys()).toEqual(["1"]); // the form's usual blank line
    expect(screen.queryByText(LEFT_OUT)).not.toBeInTheDocument();
  });

  it("the new-order page passes ?copy= to the form", async () => {
    search = "copy=ord-seed-13";
    renderAs(<NewOrderPage />, FOUNDER);
    await screen.findAllByLabelText("Quantity");
    expect(qtys()).toEqual(["3"]);
  });

  it("the new-order page with an unknown ?copy= shows the sentence", async () => {
    search = "copy=ord-nope";
    renderAs(<NewOrderPage />, FOUNDER);
    expect(await screen.findByText("We could not find this order.")).toBeInTheDocument();
  });

  it("the new-order page with an empty ?copy= is a plain form", async () => {
    search = "copy=";
    renderAs(<NewOrderPage />, FOUNDER);
    expect(await screen.findByLabelText("Customer mobile number")).toHaveValue("");
    expect(screen.queryByText("We could not find this order.")).not.toBeInTheDocument();
  });
});
