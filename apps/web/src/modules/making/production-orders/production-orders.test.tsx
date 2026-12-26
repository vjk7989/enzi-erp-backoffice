import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { ProductionOrderSchema, lateStages, wipByStage } from "@enzi/domain/production/order";
import { PurchaseOrderSchema } from "@enzi/domain/procurement/purchase-order";
import { formatDate } from "@enzi/ui";
import seed from "@/src/data/seed/making/production-orders.json";
import pos from "@/src/data/seed/buying/purchase-orders.json";

import { productionOrderRepo } from "./data";
import { ProductionOrderDetail } from "./detail";
import { ProductionOrderForm } from "./form";
import { ProductionOrderList } from "./list";

const push = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast }));

const as = (userId: string, ui: React.ReactElement) => {
  localStorage.setItem(SESSION_KEY, userId);
  return render(ui, { wrapper: AppProviders });
};

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  toast.mockClear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 13, 12, 0, 0));
});
afterEach(() => vi.useRealTimers());

describe("production-order seed", () => {
  it("parses, points at real job-work lines and keeps every stage report inside the previous stage", () => {
    expect(seed.map((o) => o.id)).toEqual(["prd-000001", "prd-000002", "prd-000003", "prd-000004"]);
    for (const s of seed) {
      const o = ProductionOrderSchema.parse({ ...s, createdAt: "x", updatedAt: "x" });
      const po = pos.map((p) => PurchaseOrderSchema.parse({ ...p, createdAt: "x", updatedAt: "x" })).find((p) => p.id === o.poId)!;
      const line = po.lines.find((l) => l.id === o.poLineId)!;
      expect(o.sizeRatio.reduce((n, r) => n + r.qty, 0), o.id).toBe(line.qty);
      const wip = wipByStage(o);
      for (const r of o.reports) expect(r.good + r.rejected, o.id).toBeLessThanOrEqual(r.in);
      expect(wip.stitch.in).toBeLessThanOrEqual(wip.cut.good);
      expect(wip.finish.in).toBeLessThanOrEqual(wip.stitch.good);
      expect(wip.pack.in).toBeLessThanOrEqual(wip.finish.good);
    }
  });

  it("only prd-000001 is late on 13 Dec 2026", () => {
    const late = seed.filter((s) => lateStages(ProductionOrderSchema.parse({ ...s, createdAt: "x", updatedAt: "x" }), "2026-12-13").length > 0);
    expect(late.map((s) => s.id)).toEqual(["prd-000001"]);
  });
});

describe("ProductionOrderList", () => {
  it("lists the orders with WIP per stage and a Late badge, and filters to late only", async () => {
    as("usr-aditi", <ProductionOrderList />);
    expect(await screen.findByRole("heading", { level: 1, name: "4 production orders, 1 late" })).toBeInTheDocument();
    const row = (await screen.findByRole("link", { name: "PRD-000001" })).closest("tr")!;
    expect(within(row).getByText("Late")).toBeInTheDocument();
    expect(row.textContent).toContain("500/492/8");
    expect(row.textContent).toContain("Pace Tee Ember");
    expect(row.textContent).toContain("Kavya Apparels");
    fireEvent.click(screen.getByRole("radio", { name: "Late only" }));
    await waitFor(() => expect(screen.queryByRole("link", { name: "PRD-000002" })).toBeNull());
    expect(screen.getByRole("link", { name: "PRD-000001" })).toHaveAttribute("href", "/making/production-orders/view?id=prd-000001");
  });

  it("shows Plan production to sourcing and not to the designer", async () => {
    const a = as("usr-aditi", <ProductionOrderList />);
    expect(await screen.findByRole("link", { name: /Plan production/ })).toHaveAttribute("href", "/making/production-orders/new");
    a.unmount();
    as("usr-kabir", <ProductionOrderList />);
    await screen.findByRole("link", { name: "PRD-000001" });
    expect(screen.queryByRole("link", { name: /Plan production/ })).toBeNull();
  });
});

describe("ProductionOrderForm", () => {
  it("is view-only for someone without production.manage", async () => {
    as("usr-kabir", <ProductionOrderForm po="po-in-000222" line="po-in-000222-l1" />);
    expect(await screen.findByText("You can view this but not change it.")).toBeInTheDocument();
  });

  it("shows the pinned tech pack, bulk sample and live total, then saves once on a double click", async () => {
    as("usr-aditi", <ProductionOrderForm po="po-in-000222" line="po-in-000222-l1" />);
    expect(await screen.findByText(/TP-000001 v1, approved/)).toBeInTheDocument();
    expect(screen.getByText("Approved")).toBeInTheDocument();
    expect(screen.getByLabelText("Ex-factory")).toHaveValue("2027-01-05");
    fireEvent.change(screen.getByLabelText("M parts"), { target: { value: "3" } });
    expect(screen.getByText(/of 1200/).textContent).toContain("1200");
    const save = screen.getByRole("button", { name: "Plan production" });
    fireEvent.click(save);
    fireEvent.click(save);
    await waitFor(() => expect(push).toHaveBeenCalled());
    const all = (await productionOrderRepo.list({ pageSize: 100 })).items;
    expect(all).toHaveLength(5);
    const made = all.find((o) => o.number === "PRD-000005")!;
    expect(made.sizeRatio.reduce((n, r) => n + r.qty, 0)).toBe(1200);
    expect(made.techPackVersion).toBe(1);
  });

  it("shows a plan problem inline and refuses to save an order that goes backwards", async () => {
    as("usr-aditi", <ProductionOrderForm po="po-in-000222" line="po-in-000222-l1" />);
    fireEvent.change(await screen.findByLabelText("Cut"), { target: { value: "2027-02-01" } });
    expect((await screen.findAllByText(/Cut cannot be after stitch/)).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Plan production" }));
    await waitFor(() => expect(screen.getAllByText(/Cut cannot be after stitch/).length).toBeGreaterThan(1));
    expect(push).not.toHaveBeenCalled();
  });
});

describe("new finish date", () => {
  // Radix Select needs this in jsdom.
  beforeAll(() => {
    Element.prototype.scrollIntoView ??= () => {};
  });

  it("is saved from the order page, shown beside the first date and listed", async () => {
    const first = (await productionOrderRepo.get("prd-000001"))!.plan.exFactory;
    const page = as("usr-aditi", <ProductionOrderDetail id="prd-000001" />);
    fireEvent.click(await screen.findByRole("button", { name: "New finish date" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("New finish date"), { target: { value: "2027-01-06" } });
    fireEvent.click(within(dialog).getByRole("combobox", { name: "Reason" }));
    fireEvent.click(await screen.findByRole("option", { name: "Material delay" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Save date" }));
    expect(await screen.findByText(`${formatDate(first)}, now 6 Jan: Material delay`)).toBeInTheDocument();
    expect((await productionOrderRepo.get("prd-000001"))!.plan.exFactory).toBe(first);
    page.unmount();

    as("usr-aditi", <ProductionOrderList />);
    const row = (await screen.findByRole("link", { name: "PRD-000001" })).closest("tr")!;
    expect(within(row).getByText("6 Jan")).toBeInTheDocument();
  });
});
