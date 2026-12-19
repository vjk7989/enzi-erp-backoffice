// E12.2 edges (R1, R2, R3, R6, §4.3): budget detail counted orders, meter boundaries, and changing the amount.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { poStatusLabel } from "@enzi/domain/procurement/purchase-order";
import { poRepo } from "../purchase-orders/data";
import { renderAs } from "../purchase-orders/test-utils";
import { BudgetDetail } from "./budget-detail";
import { budgetRepo } from "./data";

const toast = vi.fn();
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: (m: string) => toast(m) }));

beforeEach(() => {
  localStorage.clear();
  toast.mockClear();
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});

const TOPS = "bud-ss27-unisex-tops";
const bodyRows = () => within(screen.getByRole("table")).getAllByRole("row").slice(1);
const cellText = (row: HTMLElement, i: number) => within(row).getAllByRole("cell")[i].textContent;

const changeAmount = async (id: string, value: string) => {
  renderAs(<BudgetDetail id={id} />);
  fireEvent.click(await screen.findByRole("button", { name: "Change amount" }));
  fireEvent.change(await screen.findByLabelText("Budget in ₹, before GST"), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
};

describe("budget detail edges", () => {
  it("orders are newest order date first", async () => {
    renderAs(<BudgetDetail id={TOPS} />);
    await screen.findByText("Orders counted");
    expect(bodyRows().map((r) => cellText(r, 0))).toEqual(["PO-IN-000218", "PO-IN-000224", "PO-IN-000222", "PO-IN-000208", "PO-IN-000212"]);
  });

  it("a row shows the PO link, supplier, status label and the R1 value before GST", async () => {
    renderAs(<BudgetDetail id={TOPS} />);
    await screen.findByText("Orders counted");
    const row = screen.getByRole("link", { name: "PO-IN-000212" }).closest("tr")!;
    expect(within(row).getByRole("link", { name: "PO-IN-000212" })).toHaveAttribute("href", "/buying/purchase-orders/view?id=po-in-000212");
    expect(within(row).getByText("Shree Textiles Surat")).toBeInTheDocument();
    const po = (await poRepo.get("po-in-000212"))!;
    expect(cellText(row, 2)).toBe(poStatusLabel(po));
    expect(cellText(row, 3)).toBe("₹3,74,400");
    expect(screen.queryByText("₹3,93,120")).toBeNull();
  });

  it("draft, cancelled and other-budget orders are not counted", async () => {
    await poRepo.update("po-in-000219", { budgetId: TOPS });
    await poRepo.update("po-in-000221", { budgetId: TOPS });
    await poRepo.update("po-in-000204", { budgetId: "bud-ss27-unisex-layers" });
    renderAs(<BudgetDetail id={TOPS} />);
    await screen.findByText("Orders counted");
    expect(bodyRows()).toHaveLength(5);
    expect(screen.queryByText("PO-IN-000219")).toBeNull();
    expect(screen.queryByText("PO-IN-000221")).toBeNull();
    expect(screen.queryByText("PO-IN-000204")).toBeNull();
    expect(screen.getByText("₹10,72,000")).toBeInTheDocument();
    expect(screen.getByText("SS27 · Unisex tops: 89 % committed, 11 % left")).toBeInTheDocument();
  });

  it("a pending-approval order counts; the seeded over budget says over by ₹1,46,500", async () => {
    renderAs(<BudgetDetail id="bud-ss27-unisex-layers" />);
    await screen.findByText("Orders counted");
    expect(screen.getByRole("link", { name: "PO-IN-000220" })).toBeInTheDocument();
    expect(bodyRows()).toHaveLength(3);
    expect(screen.getByText("₹16,46,500")).toBeInTheDocument();
    expect(screen.getByText("SS27 · Unisex layers: 110 % committed, over by ₹1,46,500")).toBeInTheDocument();
    expect(screen.queryByText(/this order/)).toBeNull();
  });

  it("a budget with no orders shows ₹0 committed and 100 % left", async () => {
    renderAs(<BudgetDetail id="bud-ss27-women-tops" />);
    expect(await screen.findByText("No orders use this budget yet.")).toBeInTheDocument();
    expect(screen.getByText("SS27 · Women tops: 0 % committed, 100 % left")).toBeInTheDocument();
    expect(screen.getByText("₹0")).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("exactly the committed amount is 0 % left, not over", async () => {
    await changeAmount(TOPS, "1072000");
    expect(await screen.findByText("SS27 · Unisex tops: 100 % committed, 0 % left")).toBeInTheDocument();
  });

  it("lowering below committed is allowed and shows over", async () => {
    await changeAmount("bud-ss27-men-layers", "420000");
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Budget SS27 · Men layers changed to ₹4,20,000."));
    expect(await screen.findByText("SS27 · Men layers: 110 % committed, over by ₹42,000")).toBeInTheDocument();
  });

  it("changing the amount keeps season and department", async () => {
    await changeAmount(TOPS, "1500000");
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Budget SS27 · Unisex tops changed to ₹15,00,000."));
    expect(await budgetRepo.get(TOPS)).toMatchObject({ season: "SS27", departmentId: "dep-unisex-tops", amountInr: 1_500_000 });
    expect((await budgetRepo.list({ pageSize: 500 })).total).toBe(4);
  });

  it("0 and 1.5 on change are rejected and the amount is unchanged", async () => {
    await changeAmount(TOPS, "0");
    expect(await screen.findByText("Enter a budget above zero.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Budget in ₹, before GST"), { target: { value: "1.5" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Enter whole rupees.")).toBeInTheDocument();
    expect(toast).not.toHaveBeenCalled();
    expect((await budgetRepo.get(TOPS))?.amountInr).toBe(1_200_000);
  });

  it("the auditor sees the page but no Change amount", async () => {
    renderAs(<BudgetDetail id={TOPS} />, "usr-anil");
    expect(await screen.findByRole("heading", { name: "SS27 · Unisex tops" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Change amount" })).toBeNull();
  });
});
