import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetAll } from "@/src/data/local-store";
import { toast } from "@enzi/ui";
import { renderAs } from "../purchase-orders/test-utils";
import { poRepo } from "../purchase-orders/data";
import { supplierRepo } from "../suppliers/data";
import { materialRepo } from "../materials/data";
import { priceListRepo } from "../price-lists/data";
import { reorderLevelRepo } from "./data";
import { SuggestedBuys } from "./suggested-buys";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams("") }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const SOURCING = "usr-aditi";
const boxes = () => screen.getAllByRole("checkbox");
const draftCount = async () => (await poRepo.list({ pageSize: 10_000 })).items.filter((p) => p.purpose.startsWith("Suggested buys")).length;
const ready = async (user = SOURCING) => {
  renderAs(<SuggestedBuys />, user);
  await screen.findByText(/lines to buy/);
};

beforeEach(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
  resetAll();
  vi.mocked(toast).mockClear();
});

describe("Suggested buys screen", () => {
  it("shows the 5 seeded reorder lines, the subtitle and the Reorder levels link", async () => {
    await ready();
    expect(screen.getByText(/^5 lines to buy\. Tick lines and create draft purchase orders, one per supplier\.$/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Reorder levels" }).getAttribute("href")).toBe("/buying/suggested-buys/levels");
    expect(boxes()).toHaveLength(5);
    expect(screen.getAllByText("Reorder level").length).toBeGreaterThanOrEqual(5);
  });

  it("creates one draft per supplier, links them, and the bought lines leave the list", async () => {
    await ready();
    fireEvent.click(boxes()[0]);
    fireEvent.click(boxes()[1]);
    fireEvent.click(screen.getByRole("button", { name: "Create POs" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("2 draft purchase orders are ready."));
    expect(await draftCount()).toBe(2);
    expect(screen.getAllByRole("link", { name: /^PO-IN-/ })).toHaveLength(2);
    await screen.findByText(/^3 lines to buy/);
  });

  it("refuses a changed quantity without a reason, then accepts it with one", async () => {
    await ready();
    fireEvent.click(boxes()[0]);
    fireEvent.change(screen.getAllByLabelText(/^Buy quantity for/)[0], { target: { value: "1000" } });
    fireEvent.click(screen.getByRole("button", { name: "Create POs" }));
    expect((await screen.findByText(/Say why you changed/)).textContent).toContain("Say why you changed");
    expect(await draftCount()).toBe(0);
    fireEvent.change(screen.getByLabelText(/^Why change/), { target: { value: "Cash is tight" } });
    fireEvent.click(screen.getByRole("button", { name: "Create POs" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("1 draft purchase order is ready."));
    const po = (await poRepo.list({ pageSize: 10_000 })).items.find((p) => p.purpose.startsWith("Suggested buys"))!;
    expect(po.notes).toContain("Cash is tight");
  });

  it("refuses a supplier on hold and saves nothing", async () => {
    const s = (await supplierRepo.list({ pageSize: 1000 })).items.find((x) => x.id === "sup-shree")!;
    await supplierRepo.update(s.id, { status: "on-hold" });
    await ready();
    fireEvent.click(boxes()[0]);
    fireEvent.click(screen.getByRole("button", { name: "Create POs" }));
    expect((await screen.findByText(/is on hold/)).textContent).toContain("on hold");
    expect(await draftCount()).toBe(0);
  });

  it("cannot tick a line with no supplier", async () => {
    await materialRepo.update("mat-jer-ember", { preferredSupplierId: undefined });
    for (const o of (await poRepo.list({ pageSize: 10_000 })).items) {
      if (o.lines.some((l) => l.materialId === "mat-jer-ember")) await poRepo.update(o.id, { status: "cancelled" });
    }
    await ready();
    expect(boxes().filter((b) => (b as HTMLInputElement).disabled)).toHaveLength(1);
    expect((boxes()[0] as HTMLInputElement).disabled).toBe(true);
  });

  it("keeps the ticks while searching", async () => {
    await ready();
    fireEvent.click(boxes()[0]);
    const search = screen.getByRole("searchbox");
    fireEvent.change(search, { target: { value: "zzzz" } });
    fireEvent.change(search, { target: { value: "" } });
    expect((boxes()[0] as HTMLInputElement).checked).toBe(true);
  });

  it("creates only once on a double click", async () => {
    await ready();
    fireEvent.click(boxes()[0]);
    const b = screen.getByRole("button", { name: "Create POs" });
    fireEvent.click(b);
    fireEvent.click(b);
    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect(await draftCount()).toBe(1);
  });

  it("has no checkboxes, inputs or Create POs without po.raise", async () => {
    await ready("usr-kabir");
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
    expect(screen.queryByLabelText(/^Buy quantity for/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Create POs" })).toBeNull();
    expect(screen.getByText(/You can view this but not raise purchase orders\./)).toBeTruthy();
  });

  it("shows the empty state when nothing needs buying", async () => {
    for (const l of (await reorderLevelRepo.list({ pageSize: 1000 })).items) await reorderLevelRepo.remove(l.id);
    renderAs(<SuggestedBuys />, SOURCING);
    expect(await screen.findByText("Nothing to buy right now.")).toBeTruthy();
  });

  it("warns when the typed quantity is below the chosen supplier's smallest order", async () => {
    await priceListRepo.update("pl-shree-jer-ember", { moq: 2000 });
    await ready();
    const hint = "Below the supplier's smallest order of 2,000 kg";
    expect(screen.queryByText(hint)).toBeNull();
    fireEvent.change(screen.getByLabelText("Buy quantity for FAB-JER-EMB"), { target: { value: "1000" } });
    expect(await screen.findByText(hint)).toBeTruthy();
    fireEvent.pointerDown(screen.getByRole("combobox", { name: "Supplier for FAB-JER-EMB" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
    fireEvent.click(await screen.findByRole("option", { name: /Metro/ }));
    expect(screen.queryByText(hint)).toBeNull();
  });
});
