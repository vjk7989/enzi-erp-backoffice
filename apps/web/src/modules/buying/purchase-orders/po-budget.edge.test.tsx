import { configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { localToday } from "@enzi/domain/dates";
import type { ApprovalState, Delegation } from "@enzi/domain/procurement/approvals";
import type { PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import { readUsers } from "@/src/data/users";
import { approvalRuleRepo, delegationRepo } from "../../approvals/data";
import { budgetRepo } from "../budgets/data";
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
vi.setConfig({ testTimeout: 30000 });

const TOPS = "bud-ss27-unisex-tops";
const TOPS_LABEL = "SS27 · Unisex tops";
const reason = (over: string) => `Over budget: ${TOPS_LABEL} is over by ₹${over} with this order, so the founder decides.`;
const name = (id: string) => readUsers().find((u) => u.id === id)!.name;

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

/** Clicks a form button and returns the one new order once it reaches `status`. */
async function saveNew(button: "Save and send" | "Save draft", status: PurchaseOrder["status"]): Promise<PurchaseOrder> {
  const before = await seedIds();
  fireEvent.click(screen.getByRole("button", { name: button }));
  await waitFor(async () => expect(await made(before)).toHaveLength(1));
  const [po] = await made(before);
  await waitFor(async () => expect((await poRepo.get(po.id))?.status).toBe(status));
  return (await poRepo.get(po.id))!;
}

const day = (offset: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return localToday(d);
};

describe("form meter boundary (R2/R3: ₹1,28,000 left on SS27 · Unisex tops)", () => {
  it("₹1,28,000 before GST shows 0 % left and is sent at once (exactly 0 left is not over)", async () => {
    renderAs(<PurchaseOrderForm />, "usr-aditi");
    await fillOrder("256");
    expect(await screen.findByText(`${TOPS_LABEL}: 89 % committed, this order +11 %, 0 % left`)).toBeInTheDocument();
    const po = await saveNew("Save and send", "sent");
    expect(po.budgetId).toBe(TOPS);
    expect(po.history.map((h) => h.text).some((t) => t.startsWith("Over budget"))).toBe(false);
  });

  it("₹1 of freight on top tips it over by ₹1, and Save and send waits for the founder", async () => {
    renderAs(<PurchaseOrderForm />, "usr-aditi");
    await fillOrder("256");
    fireEvent.change(screen.getByLabelText("Freight"), { target: { value: "1" } });
    expect(await screen.findByText(`${TOPS_LABEL}: 89 % committed, this order +11 %, over by ₹1`)).toBeInTheDocument();
    const po = await saveNew("Save and send", "pending-approval");
    expect(po.approval?.levels.map((l) => l.role)).toEqual(["founder"]);
    expect(po.history.slice(0, 2).map((h) => h.text)).toEqual(["Sent for approval (founder)", reason("1")]);
  });

  it("drafts of others and cancelled orders on the same budget are not committed", async () => {
    await poRepo.update("po-in-000219", { budgetId: TOPS }); // draft, ₹1,97,400
    await poRepo.update("po-in-000221", { budgetId: TOPS }); // cancelled
    renderAs(<PurchaseOrderForm />, "usr-aditi");
    await fillOrder("200");
    expect(await screen.findByText(`${TOPS_LABEL}: 89 % committed, this order +8 %, 2 % left`)).toBeInTheDocument();
  });
});

describe("form budget select", () => {
  it("switching back to No budget removes the meter; the sent order has no budgetId and no reason", async () => {
    renderAs(<PurchaseOrderForm />, "usr-aditi");
    await fillOrder("300");
    expect(await screen.findByRole("region", { name: "Budget" })).toBeInTheDocument();
    await pick(screen.getByRole("combobox", { name: "Budget" }), /^No budget$/);
    await waitFor(() => expect(screen.queryByRole("region", { name: "Budget" })).toBeNull());
    const po = await saveNew("Save and send", "sent");
    expect(po.budgetId).toBeUndefined();
    expect(po.approval).toBeUndefined();
  });

  it("Save draft of an over-budget order keeps the budget but adds no reason and asks no one", async () => {
    renderAs(<PurchaseOrderForm />, "usr-aditi");
    await fillOrder("300");
    await screen.findByText(/over by ₹22,000/);
    const po = await saveNew("Save draft", "draft");
    expect(po.budgetId).toBe(TOPS);
    expect(po.approval).toBeUndefined();
    expect(po.history.some((h) => h.text.startsWith("Over budget"))).toBe(false);
  });

  it("an over-budget order already above the ₹10,00,000 rule keeps [founder, finance] (no duplicate founder)", async () => {
    renderAs(<PurchaseOrderForm />, "usr-aditi");
    await fillOrder("2000");
    const po = await saveNew("Save and send", "pending-approval");
    expect(po.approval?.levels.map((l) => l.role)).toEqual(["founder", "finance"]);
    expect(po.history.slice(0, 2).map((h) => h.text)).toEqual(["Sent for approval (founder then finance)", reason("8,72,000")]);
  });

  it("is enabled on a draft (no hint) and a picked budget is saved on Save changes without a reason line", async () => {
    renderAs(<PurchaseOrderForm id="po-in-000219" />, "usr-aditi");
    const combo = await screen.findByRole("combobox", { name: "Budget" });
    expect(combo).toBeEnabled();
    expect(combo).toHaveTextContent("No budget");
    expect(screen.queryByText("The budget is fixed once the order is sent.")).toBeNull();
    await pick(combo, /^SS27 · Unisex tops$/);
    expect(await screen.findByText(`${TOPS_LABEL}: 89 % committed, this order +16 %, over by ₹69,400`)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const saved = (await poRepo.get("po-in-000219"))!;
    expect(saved.status).toBe("draft");
    expect(saved.budgetId).toBe(TOPS);
    expect(saved.history.some((h) => h.text.startsWith("Over budget"))).toBe(false);
  });

  it("is disabled with the hint on a confirmed order", async () => {
    renderAs(<PurchaseOrderForm id="po-in-000216" />, "usr-aditi");
    const combo = await screen.findByRole("combobox", { name: "Budget" });
    expect(combo).toBeDisabled();
    expect(screen.getByText("The budget is fixed once the order is sent.")).toBeInTheDocument();
  });
});

describe("amending a sent budgeted order (R4, rules switched off so only the budget can ask)", () => {
  const rulesOff = async () => {
    const { items } = await approvalRuleRepo.list({ pageSize: 500 });
    await Promise.all(items.map((r) => approvalRuleRepo.update(r.id, { active: false })));
  };
  const amend218 = async (qty: string) => {
    renderAs(<PurchaseOrderForm id="po-in-000218" />, "usr-aditi");
    fireEvent.change(await screen.findByLabelText("Quantity, line 1"), { target: { value: qty } });
    await pick(screen.getByRole("combobox", { name: "Why is it changing?" }), /^Our need changed$/);
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    return (await poRepo.get("po-in-000218"))!;
  };

  it("growing over budget goes to the founder with the reason in history[1]", async () => {
    await rulesOff();
    const po = await amend218("1200"); // ₹4,08,000; others ₹8,00,000 → over by ₹8,000
    expect(po.status).toBe("pending-approval");
    expect(po.approval?.levels.map((l) => l.role)).toEqual(["founder"]);
    expect(po.history.slice(0, 2).map((h) => h.text)).toEqual(["Sent for approval (founder)", reason("8,000")]);
  });

  it("growing within budget stays sent", async () => {
    await rulesOff();
    const po = await amend218("1000"); // ₹3,40,000 → ₹60,000 left
    expect(po.status).toBe("sent");
    expect(po.approval).toBeUndefined();
  });

  it("a cut never re-approves, even when the budget is already over", async () => {
    await rulesOff();
    await budgetRepo.update(TOPS, { amountInr: 900000 });
    const po = await amend218("700");
    expect(po.status).toBe("sent");
    expect(po.history.some((h) => h.text.startsWith("Over budget"))).toBe(false);
  });
});

describe("detail budget", () => {
  it("the Budget link points at the exact budget view, and no meter shows once received", async () => {
    renderAs(<PurchaseOrderDetail id="po-in-000204" />);
    const link = await screen.findByRole("link", { name: "SS27 · Men layers" });
    expect(link.getAttribute("href")).toMatch(/\/buying\/budgets\/view\?id=bud-ss27-men-layers$/);
    expect(screen.queryByRole("region", { name: "Budget" })).toBeNull();
  });

  it("a budgeted draft shows the meter with this order's share", async () => {
    await poRepo.update("po-in-000219", { budgetId: TOPS });
    renderAs(<PurchaseOrderDetail id="po-in-000219" />, "usr-aditi");
    const meter = await screen.findByRole("region", { name: "Budget" });
    expect(within(meter).getByText(`${TOPS_LABEL}: 89 % committed, this order +16 %, over by ₹69,400`)).toBeInTheDocument();
  });

  it("Send of an over-budget draft whose rule already asks the founder: [founder] once, reason in history[1]", async () => {
    await poRepo.update("po-in-000219", { budgetId: TOPS });
    renderAs(<PurchaseOrderDetail id="po-in-000219" />, "usr-aditi");
    fireEvent.click(await screen.findByRole("button", { name: /^Send to / }));
    await waitFor(async () => expect((await poRepo.get("po-in-000219"))?.status).toBe("pending-approval"));
    const po = (await poRepo.get("po-in-000219"))!;
    expect(po.approval?.levels.map((l) => l.role)).toEqual(["founder"]);
    expect(po.history.slice(0, 2).map((h) => h.text)).toEqual(["Sent for approval (founder)", reason("69,400")]);
  });

  it("Send of a draft within its budget adds no reason line", async () => {
    await poRepo.update("po-in-000219", { budgetId: "bud-ss27-men-layers" }); // ₹3,38,000 left
    renderAs(<PurchaseOrderDetail id="po-in-000219" />, "usr-aditi");
    fireEvent.click(await screen.findByRole("button", { name: /^Send to / }));
    await waitFor(async () => expect((await poRepo.get("po-in-000219"))?.status).toBe("pending-approval"));
    const po = (await poRepo.get("po-in-000219"))!;
    expect(po.history[0].text).toBe("Sent for approval (founder)");
    expect(po.history.some((h) => h.text.startsWith("Over budget"))).toBe(false);
  });
});

describe("acting user on the console (R8/R9)", () => {
  const founderPending = async (submittedBy = "usr-aditi") => {
    const approval: ApprovalState = {
      levels: [{ role: "founder", status: "pending" }, { role: "finance", status: "pending" }],
      outcome: "pending", submittedBy, submittedAt: "2026-12-10T10:45:00.000Z", revision: 0, history: [],
    };
    await poRepo.update("po-in-000220", { approval });
  };
  const delegate = (startDate: string, endDate: string) => {
    const d: Pick<Delegation, "fromUserId" | "toUserId" | "startDate" | "endDate"> = { fromUserId: "usr-sujith", toUserId: "usr-farah", startDate, endDate };
    return delegationRepo.create(d);
  };

  it.each([
    ["planned (starts tomorrow)", 1, 5],
    ["ended (yesterday)", -5, -1],
  ])("a %s delegation gives finance no Approve", async (_n, from, to) => {
    await founderPending();
    await delegate(day(from), day(to));
    renderAs(<PurchaseOrderDetail id="po-in-000220" />, "usr-farah");
    await screen.findByRole("region", { name: "Budget" });
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  });

  it("a delegation of today only (both days inclusive) lets finance approve; history says 'for {founder}'", async () => {
    await founderPending();
    await delegate(day(0), day(0));
    renderAs(<PurchaseOrderDetail id="po-in-000220" />, "usr-farah");
    fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
    await waitFor(async () => expect((await poRepo.get("po-in-000220"))?.approval?.levels[0].byId).toBe("usr-farah"));
    const po = (await poRepo.get("po-in-000220"))!;
    expect(po.approval?.levels[0].by).toBe(`${name("usr-farah")} for ${name("usr-sujith")}`);
    expect(po.status).toBe("pending-approval");
    expect(po.history[0].text).toMatch(new RegExp(` for ${name("usr-sujith")}$`));
  });

  it("R9: a delegate who submitted the order sees no Approve", async () => {
    await founderPending("usr-farah");
    await delegate(day(-1), day(1));
    renderAs(<PurchaseOrderDetail id="po-in-000220" />, "usr-farah");
    await screen.findByRole("region", { name: "Budget" });
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  });

  it("the founder still approves during the delegation, recorded under their own name", async () => {
    await founderPending();
    await delegate(day(-1), day(1));
    renderAs(<PurchaseOrderDetail id="po-in-000220" />, "usr-sujith");
    fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
    await waitFor(async () => expect((await poRepo.get("po-in-000220"))?.approval?.levels[0].status).toBe("approved"));
    expect((await poRepo.get("po-in-000220"))!.approval?.levels[0].by).toBe(name("usr-sujith"));
  });
});
