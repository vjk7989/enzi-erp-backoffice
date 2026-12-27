import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderAs } from "../purchase-orders/test-utils";
import { BudgetsPage } from "./budgets-page";
import { budgetRepo } from "./data";

const toast = vi.fn();
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: (m: string) => toast(m) }));

beforeEach(() => {
  localStorage.clear();
  toast.mockClear();
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});

const pick = async (name: string, option: RegExp) => {
  fireEvent.pointerDown(screen.getByRole("combobox", { name }), { button: 0, ctrlKey: false, pointerType: "mouse" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const rowOf = (text: string) => screen.getByText(text).closest("tr")!;

describe("budgets list", () => {
  it("shows the 4 seed rows with their numbers; Unisex layers is over budget", async () => {
    renderAs(<BudgetsPage />);
    const tops = (await screen.findByText("Unisex tops")).closest("tr")!;
    expect(within(tops).getByText("₹12,00,000")).toBeInTheDocument();
    expect(within(tops).getByText("₹10,72,000")).toBeInTheDocument();
    expect(within(tops).getByText("₹1,28,000")).toBeInTheDocument();
    expect(within(tops).getByText("89 %")).toBeInTheDocument();
    const layers = rowOf("Unisex layers");
    expect(within(layers).getByText("₹16,46,500")).toBeInTheDocument();
    expect(within(layers).getByText("Over budget")).toBeInTheDocument();
    expect(within(rowOf("Men layers")).getByText("58 %")).toBeInTheDocument();
    expect(within(rowOf("Women tops")).getByText("0 %")).toBeInTheDocument();
    expect(screen.getAllByText("Over budget")).toHaveLength(1);
  });

  it("sorts Budget by the amount, not by its text", async () => {
    renderAs(<BudgetsPage />);
    await screen.findByText("Unisex tops");
    const amounts = () => screen.getAllByRole("row").slice(1).map((r) => Number(within(r).getAllByRole("cell")[2].textContent!.replace(/[₹,]/g, "")));
    fireEvent.click(screen.getByRole("button", { name: "Budget" }));
    expect(amounts()).toEqual([...amounts()].sort((x, y) => x - y));
  });

  it("sourcing sees no New budget and the founder-only line", async () => {
    renderAs(<BudgetsPage />, "usr-aditi");
    await screen.findByText("Unisex tops");
    expect(screen.queryByRole("button", { name: "New budget" })).toBeNull();
    expect(screen.getByText(/Only the founder sets budgets\./)).toBeInTheDocument();
  });

  it("shows the empty state with no budgets", async () => {
    await budgetRepo.list();
    for (const b of (await budgetRepo.list()).items) await budgetRepo.remove(b.id);
    renderAs(<BudgetsPage />);
    expect(await screen.findByText("No budgets yet.")).toBeInTheDocument();
    expect(screen.getByText("Set one per season and department; orders then show how much of it they use.")).toBeInTheDocument();
  });
});

describe("budget dialog", () => {
  const open = async () => {
    renderAs(<BudgetsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "New budget" }));
    await screen.findByLabelText("Season");
  };

  it("the founder adds SS27 Men tops", async () => {
    await open();
    fireEvent.change(screen.getByLabelText("Season"), { target: { value: " ss27 " } });
    await pick("Department", /^Men tops$/);
    fireEvent.change(screen.getByLabelText("Budget in ₹, before GST"), { target: { value: "300000" } });
    fireEvent.click(screen.getByRole("button", { name: "Add budget" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Budget SS27 · Men tops saved."));
    expect((await budgetRepo.list()).items.some((b) => b.season === "SS27" && b.amountInr === 300000)).toBe(true);
  });

  it("a duplicate in lower case gets the R6 sentence", async () => {
    await open();
    fireEvent.change(screen.getByLabelText("Season"), { target: { value: "ss27" } });
    await pick("Department", /^Unisex tops$/);
    fireEvent.change(screen.getByLabelText("Budget in ₹, before GST"), { target: { value: "100" } });
    fireEvent.click(screen.getByRole("button", { name: "Add budget" }));
    expect(await screen.findByText("SS27 · Unisex tops already has a budget. Change that one instead.")).toBeInTheDocument();
    expect(toast).not.toHaveBeenCalled();
  });

  it("blank fields, 0 and 1.5 give the field sentences", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Add budget" }));
    expect(await screen.findByText("Enter a season, such as SS27.")).toBeInTheDocument();
    expect(screen.getByText("Choose a department.")).toBeInTheDocument();
    expect(screen.getByText("Enter a budget above zero.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Budget in ₹, before GST"), { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Add budget" }));
    expect(await screen.findByText("Enter a budget above zero.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Budget in ₹, before GST"), { target: { value: "1.5" } });
    fireEvent.click(screen.getByRole("button", { name: "Add budget" }));
    expect(await screen.findByText("Enter whole rupees.")).toBeInTheDocument();
  });
});
