import { configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { delegationRepo } from "../../approvals/data";
import { poRepo } from "./data";
import { PurchaseOrderDetail } from "./po-detail";
import { PurchaseOrderForm } from "./po-form";
import { renderAs } from "./test-utils";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

const OVER = "SS27 · Unisex tops: 89 % committed, this order +13 %, over by ₹22,000";
const REASON = "Over budget: SS27 · Unisex tops is over by ₹22,000 with this order, so the founder decides.";

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});

const pick = async (combo: HTMLElement, option: RegExp) => {
  fireEvent.pointerDown(combo, { button: 0, ctrlKey: false, pointerType: "mouse" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
};

async function fillOrder(qty: string, budget: RegExp | null = /^SS27 · Unisex tops$/) {
  await pick(await screen.findByRole("combobox", { name: "Supplier" }), /^Shree/);
  await pick(screen.getByRole("combobox", { name: "Deliver to" }), /^Kavya Apparels Tiruppur/);
  await pick(screen.getByRole("combobox", { name: "Material, line 1" }), /LBL-WOV-MAIN/);
  fireEvent.change(screen.getByLabelText("Quantity, line 1"), { target: { value: qty } });
  fireEvent.change(screen.getByLabelText("Rate, line 1"), { target: { value: "500" } });
  fireEvent.change(screen.getByLabelText("Due date, line 1"), { target: { value: "2027-01-30" } });
  if (budget) await pick(screen.getByRole("combobox", { name: "Budget" }), budget);
}
const seedIds = async () => new Set((await poRepo.list({ pageSize: 500 })).items.map((p) => p.id));
const made = async (before: Set<string>) => (await poRepo.list({ pageSize: 500 })).items.filter((p) => !before.has(p.id));

describe("PO form budget", () => {
  it("the meter updates live as the quantity changes", async () => {
    renderAs(<PurchaseOrderForm />, "usr-aditi");
    await fillOrder("300");
    expect(await screen.findByText(OVER)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Quantity, line 1"), { target: { value: "200" } });
    expect(await screen.findByText("SS27 · Unisex tops: 89 % committed, this order +8 %, 2 % left")).toBeInTheDocument();
  });

  it("no budget: no meter", async () => {
    renderAs(<PurchaseOrderForm />, "usr-aditi");
    await fillOrder("300", null);
    expect(screen.getByRole("combobox", { name: "Budget" })).toHaveTextContent("No budget");
    expect(screen.queryByRole("region", { name: "Budget" })).toBeNull();
  });

  it("Save and send of the over-budget order waits for the founder", async () => {
    const before = await seedIds();
    renderAs(<PurchaseOrderForm />, "usr-aditi");
    await fillOrder("300");
    fireEvent.click(screen.getByRole("button", { name: "Save and send" }));
    await waitFor(async () => expect(await made(before)).toHaveLength(1));
    const [po] = await made(before);
    await waitFor(async () => expect((await poRepo.get(po.id))?.status).toBe("pending-approval"));
    const saved = (await poRepo.get(po.id))!;
    expect(saved.budgetId).toBe("bud-ss27-unisex-tops");
    expect(saved.approval?.levels.map((l) => l.role)).toEqual(["founder"]);
    expect(saved.history.slice(0, 2).map((h) => h.text)).toEqual(["Sent for approval (founder)", REASON]);
  });

  it("a within-budget order is sent at once", async () => {
    const before = await seedIds();
    renderAs(<PurchaseOrderForm />, "usr-aditi");
    await fillOrder("200");
    fireEvent.click(screen.getByRole("button", { name: "Save and send" }));
    await waitFor(async () => expect(await made(before)).toHaveLength(1));
    const [po] = await made(before);
    await waitFor(async () => expect((await poRepo.get(po.id))?.status).toBe("sent"));
  });

  it("editing a sent order shows the budget select disabled with the hint", async () => {
    renderAs(<PurchaseOrderForm id="po-in-000212" />, "usr-aditi");
    const combo = await screen.findByRole("combobox", { name: "Budget" });
    expect(combo).toBeDisabled();
    await waitFor(() => expect(combo).toHaveTextContent("SS27 · Unisex tops"));
    expect(screen.getByText("The budget is fixed once the order is sent.")).toBeInTheDocument();
  });
});

describe("PO detail budget", () => {
  it("shows the Budget link; no meter once sent", async () => {
    renderAs(<PurchaseOrderDetail id="po-in-000212" />);
    const link = await screen.findByRole("link", { name: "SS27 · Unisex tops" });
    expect(link).toHaveAttribute("href", expect.stringContaining("/buying/budgets/view?id=bud-ss27-unisex-tops"));
    expect(screen.queryByRole("region", { name: "Budget" })).toBeNull();
  });

  it("shows the meter while waiting for approval", async () => {
    renderAs(<PurchaseOrderDetail id="po-in-000220" />);
    const meter = await screen.findByRole("region", { name: "Budget" });
    expect(within(meter).getByText(/SS27 · Unisex layers: 46 % committed, this order \+64 %, over by ₹1,46,500/)).toBeInTheDocument();
  });

  it("an order with no budget has no Budget item", async () => {
    renderAs(<PurchaseOrderDetail id="po-in-000201" />);
    await screen.findByText("Supplier");
    expect(screen.queryByText("Budget")).toBeNull();
  });
});

describe("acting for someone on the console", () => {
  const founderPending = async () =>
    poRepo.update("po-in-000220", {
      approval: {
        levels: [{ role: "founder", status: "pending" }, { role: "finance", status: "pending" }],
        outcome: "pending", submittedBy: "usr-aditi", submittedAt: "2026-12-10T10:45:00.000Z", revision: 0, history: [],
      },
    });

  it("finance sees no Approve at the founder level without a delegation", async () => {
    await founderPending();
    renderAs(<PurchaseOrderDetail id="po-in-000220" />, "usr-farah");
    await screen.findByRole("region", { name: "Budget" });
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  });

  it("with a delegation finance approves, recorded as 'Farah Khan for Sujith'", async () => {
    await founderPending();
    await delegationRepo.create({ fromUserId: "usr-sujith", toUserId: "usr-farah", startDate: "2000-01-01", endDate: "2999-12-31" });
    renderAs(<PurchaseOrderDetail id="po-in-000220" />, "usr-farah");
    fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
    await waitFor(async () => expect((await poRepo.get("po-in-000220"))?.approval?.levels[0].by).toBe("Farah Khan for Sujith"));
  });
});
