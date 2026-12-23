import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { styleRepo } from "@/src/modules/stock/styles/data";
import { customerRepo } from "../customers/data";
import { orderRepo } from "./data";
import { OrderDetail } from "./order-detail";
import { OrderForm } from "./order-form";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

const FOUNDER = "usr-sujith";
const SOURCE = "ord-seed-01"; // one Pace Tee and one Base Layer

beforeEach(() => localStorage.clear());

describe("Copy order", () => {
  it("is offered to people who can record an order", async () => {
    renderAs(<OrderDetail id={SOURCE} />, FOUNDER);
    expect(await screen.findByRole("link", { name: "Copy order" })).toHaveAttribute("href", `/selling/orders/new?copy=${SOURCE}`);
  });

  it("fills the phone, address and items, and records nothing", async () => {
    const before = (await orderRepo.list({ pageSize: 10_000 })).total;
    const source = (await orderRepo.get(SOURCE))!;
    renderAs(<OrderForm copyId={SOURCE} />, FOUNDER);
    expect(await screen.findByLabelText("Customer mobile number")).toHaveValue((await customerRepo.get(source.customerId))!.phone);
    expect(screen.getByLabelText("Address line")).toHaveValue(source.shipTo.line);
    expect(screen.getByLabelText("PIN code")).toHaveValue(source.shipTo.pin);
    expect(screen.getAllByLabelText("Quantity")).toHaveLength(2);
    expect(screen.getByLabelText("Offer code")).toHaveValue("");
    expect((await orderRepo.list({ pageSize: 10_000 })).total).toBe(before);
  });

  it("leaves out a style no longer sold and says so", async () => {
    await styleRepo.update("sty-base-layer", { status: "discontinued" });
    renderAs(<OrderForm copyId={SOURCE} />, FOUNDER);
    expect(await screen.findByText("1 item is no longer sold and was left out.")).toBeInTheDocument();
    expect(screen.getAllByLabelText("Quantity")).toHaveLength(1);
  });

  it("opens an empty form for an unknown id", async () => {
    renderAs(<OrderForm copyId="ord-nope" />, FOUNDER);
    expect(await screen.findByText("We could not find this order.")).toBeInTheDocument();
    expect(screen.getByLabelText("Customer mobile number")).toHaveValue("");
  });
});
