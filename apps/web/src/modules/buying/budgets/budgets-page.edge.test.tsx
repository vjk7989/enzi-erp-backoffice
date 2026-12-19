// E12.2 edges (R6, §4.1, §4.2): budgets list order, links, over-budget boundary, and the new-budget dialog.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { recordHref } from "@/src/shell/links";
import { departmentRepo } from "@/src/modules/stock/product-setup/data";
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
const bodyRows = () => within(screen.getByRole("table")).getAllByRole("row").slice(1);
const cellText = (row: HTMLElement, i: number) => within(row).getAllByRole("cell")[i].textContent;
const all = async () => (await budgetRepo.list({ pageSize: 500 })).items;

const openNew = async (userId?: string) => {
  renderAs(<BudgetsPage />, userId);
  fireEvent.click(await screen.findByRole("button", { name: "New budget" }));
  await screen.findByLabelText("Season");
};
const fill = async (season: string, dept: RegExp, amount: string) => {
  fireEvent.change(screen.getByLabelText("Season"), { target: { value: season } });
  await pick("Department", dept);
  fireEvent.change(screen.getByLabelText("Budget in ₹, before GST"), { target: { value: amount } });
};

describe("budgets list edges", () => {
  it("recordHref builds the budget detail path under /buying", () => {
    expect(recordHref("budgets", "bud-ss27-unisex-tops")).toBe("/buying/budgets/view?id=bud-ss27-unisex-tops");
    expect(recordHref("budgets", "a b&c")).toBe("/buying/budgets/view?id=a%20b%26c");
  });

  it("each row's season link opens that budget's detail page", async () => {
    renderAs(<BudgetsPage />);
    await screen.findByText("Unisex tops");
    expect(within(rowOf("Unisex tops")).getByRole("link", { name: "SS27" })).toHaveAttribute("href", "/buying/budgets/view?id=bud-ss27-unisex-tops");
    expect(within(rowOf("Women tops")).getByRole("link", { name: "SS27" })).toHaveAttribute("href", "/buying/budgets/view?id=bud-ss27-women-tops");
  });

  it("sorts by season descending, then department name", async () => {
    await budgetRepo.list();
    await budgetRepo.create({ season: "AW27", departmentId: "dep-men-tops", amountInr: 100 });
    await budgetRepo.create({ season: "SS28", departmentId: "dep-women-bottoms", amountInr: 100 });
    await budgetRepo.create({ season: "SS28", departmentId: "dep-men-bottoms", amountInr: 100 });
    renderAs(<BudgetsPage />);
    await screen.findByText("Women bottoms");
    const order = bodyRows().map((r) => `${cellText(r, 0)} ${cellText(r, 1)}`);
    expect(order).toEqual([
      "SS28 Men bottoms",
      "SS28 Women bottoms",
      "SS27 Men layers",
      "SS27 Unisex layers",
      "SS27 Unisex tops",
      "SS27 Women tops",
      "AW27 Men tops",
    ]);
  });

  it("exactly 0 left is not over: no pill, 100 %, Left ₹0", async () => {
    await budgetRepo.update("bud-ss27-unisex-tops", { amountInr: 1_072_000 });
    renderAs(<BudgetsPage />);
    await screen.findByText("Unisex tops");
    const tops = rowOf("Unisex tops");
    expect(within(tops).getByText("₹0")).toBeInTheDocument();
    expect(within(tops).getByText("100 %")).toBeInTheDocument();
    expect(within(tops).queryByText("Over budget")).toBeNull();
  });

  it("₹1 short of committed is over: red pill on that row", async () => {
    await budgetRepo.update("bud-ss27-unisex-tops", { amountInr: 1_071_999 });
    renderAs(<BudgetsPage />);
    await screen.findByText("Unisex tops");
    expect(within(rowOf("Unisex tops")).getByText("Over budget")).toBeInTheDocument();
    expect(within(rowOf("Women tops")).queryByText("Over budget")).toBeNull();
    expect(screen.getAllByText("Over budget")).toHaveLength(2);
  });

  it("the auditor sees no New budget and the founder-only line", async () => {
    renderAs(<BudgetsPage />, "usr-anil");
    await screen.findByText("Unisex tops");
    expect(screen.queryByRole("button", { name: "New budget" })).toBeNull();
    expect(screen.getByText("Open-to-buy: what each season and department may spend on orders, before GST. Only the founder sets budgets.")).toBeInTheDocument();
  });

  it("the founder's subtitle has no founder-only line", async () => {
    renderAs(<BudgetsPage />);
    await screen.findByText("Unisex tops");
    expect(screen.getByText("Open-to-buy: what each season and department may spend on orders, before GST.")).toBeInTheDocument();
    expect(screen.queryByText(/Only the founder sets budgets/)).toBeNull();
  });
});

describe("new budget dialog edges", () => {
  it("stores the season trimmed and upper-cased", async () => {
    await openNew();
    await fill("  ss28 ", /^Women tops$/, "600000");
    fireEvent.click(screen.getByRole("button", { name: "Add budget" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Budget SS28 · Women tops saved."));
    const made = (await all()).find((b) => b.departmentId === "dep-women-tops" && b.season !== "SS27");
    expect(made).toMatchObject({ season: "SS28", amountInr: 600000 });
  });

  it("the same department in another season is not a duplicate", async () => {
    await openNew();
    await fill("aw27", /^Unisex tops$/, "1");
    fireEvent.click(screen.getByRole("button", { name: "Add budget" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Budget AW27 · Unisex tops saved."));
    expect(screen.queryByText(/already has a budget/)).toBeNull();
    expect((await all()).filter((b) => b.departmentId === "dep-unisex-tops")).toHaveLength(2);
  });

  it("a duplicate with padded mixed case still gets the R6 sentence and saves nothing", async () => {
    await openNew();
    await fill("  sS27  ", /^Unisex layers$/, "100");
    fireEvent.click(screen.getByRole("button", { name: "Add budget" }));
    expect(await screen.findByText("SS27 · Unisex layers already has a budget. Change that one instead.")).toBeInTheDocument();
    expect(toast).not.toHaveBeenCalled();
    expect(await all()).toHaveLength(4);
  });

  it("season of 12 characters is allowed, 13 is rejected", async () => {
    await openNew();
    await fill("ABCDEFGHIJKLM", /^Men tops$/, "100");
    fireEvent.click(screen.getByRole("button", { name: "Add budget" }));
    expect(await screen.findByText("Use at most 12 characters for the season.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Season"), { target: { value: "ABCDEFGHIJKL" } });
    fireEvent.click(screen.getByRole("button", { name: "Add budget" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Budget ABCDEFGHIJKL · Men tops saved."));
  });

  it("whitespace-only season, negative and non-numeric amounts are rejected", async () => {
    await openNew();
    await fill("   ", /^Men tops$/, "-5");
    fireEvent.click(screen.getByRole("button", { name: "Add budget" }));
    expect(await screen.findByText("Enter a season, such as SS27.")).toBeInTheDocument();
    expect(screen.getByText("Enter a budget above zero.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Budget in ₹, before GST"), { target: { value: "abc" } });
    fireEvent.click(screen.getByRole("button", { name: "Add budget" }));
    expect(await screen.findByText("Enter a budget above zero.")).toBeInTheDocument();
    expect(toast).not.toHaveBeenCalled();
    expect(await all()).toHaveLength(4);
  });

  it("a retired department is not offered", async () => {
    await departmentRepo.update("dep-men-tops", { status: "retired" });
    await openNew();
    fireEvent.pointerDown(screen.getByRole("combobox", { name: "Department" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
    expect(await screen.findByRole("option", { name: /^Women tops$/ })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /^Men tops$/ })).toBeNull();
  });

  it("Cancel closes the dialog and saves nothing", async () => {
    await openNew();
    await fill("SS29", /^Men tops$/, "100");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByLabelText("Season")).toBeNull());
    expect(toast).not.toHaveBeenCalled();
    expect(await all()).toHaveLength(4);
  });

  it("a double submit creates one budget", async () => {
    await openNew();
    await fill("SS29", /^Men tops$/, "100");
    const btn = screen.getByRole("button", { name: "Add budget" });
    fireEvent.click(btn);
    fireEvent.click(btn);
    await waitFor(() => expect(toast).toHaveBeenCalledTimes(1));
    expect((await all()).filter((b) => b.season === "SS29")).toHaveLength(1);
  });
});
