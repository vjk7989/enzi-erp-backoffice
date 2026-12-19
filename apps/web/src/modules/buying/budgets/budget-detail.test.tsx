import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderAs } from "../purchase-orders/test-utils";
import { BudgetDetail } from "./budget-detail";

const toast = vi.fn();
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: (m: string) => toast(m) }));

beforeEach(() => {
  localStorage.clear();
  toast.mockClear();
});

describe("budget detail", () => {
  it("lists the 5 counted orders newest first with the meter sentence", async () => {
    renderAs(<BudgetDetail id="bud-ss27-unisex-tops" />);
    expect(await screen.findByRole("heading", { name: "SS27 · Unisex tops" })).toBeInTheDocument();
    expect(screen.getByText("SS27 · Unisex tops: 89 % committed, 11 % left")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Buying · Budgets" })).toHaveAttribute("href", "/buying/budgets");
    const table = screen.getByRole("table");
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(5);
    expect(within(table).getByText("₹3,74,400")).toBeInTheDocument();
    expect(within(table).getByText("PO-IN-000212")).toBeInTheDocument();
  });

  it("founder changes the amount to 10 lakh and sees over by ₹72,000", async () => {
    renderAs(<BudgetDetail id="bud-ss27-unisex-tops" />);
    fireEvent.click(await screen.findByRole("button", { name: "Change amount" }));
    expect(await screen.findByLabelText("Season")).toBeDisabled();
    expect(screen.getByRole("combobox", { name: "Department" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Budget in ₹, before GST"), { target: { value: "1000000" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Budget SS27 · Unisex tops changed to ₹10,00,000."));
    expect(await screen.findByText("SS27 · Unisex tops: 107 % committed, over by ₹72,000")).toBeInTheDocument();
  });

  it("sourcing has no Change amount", async () => {
    renderAs(<BudgetDetail id="bud-ss27-unisex-tops" />, "usr-aditi");
    await screen.findByText("Orders counted");
    expect(screen.queryByRole("button", { name: "Change amount" })).toBeNull();
  });

  it("an empty budget says no orders use it", async () => {
    renderAs(<BudgetDetail id="bud-ss27-women-tops" />);
    expect(await screen.findByText("No orders use this budget yet.")).toBeInTheDocument();
  });

  it("an unknown id says so", async () => {
    renderAs(<BudgetDetail id="nope" />);
    expect(await screen.findByText("We could not find this budget.")).toBeInTheDocument();
  });
});
