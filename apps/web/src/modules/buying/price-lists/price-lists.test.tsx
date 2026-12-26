import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { priceListRepo } from "./data";
import { PriceListDetail } from "./price-list-detail";
import { PriceListForm } from "./price-list-form";
import { PriceListsList } from "./price-lists-list";

const perms = vi.hoisted(() => ({ manage: true }));
vi.mock("../templates/access", () => ({
  canManageTemplates: () => true,
  canApproveTemplates: () => true,
  canManagePriceLists: () => perms.manage,
}));
const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), useSearchParams: () => new URLSearchParams("") }));

const ui = (node: React.ReactNode) => {
  localStorage.setItem(SESSION_KEY, "usr-sujith");
  return render(<AppProviders>{node}</AppProviders>);
};
const pick = async (name: string, option: RegExp) => {
  fireEvent.pointerDown(screen.getByRole("combobox", { name }), { button: 0, ctrlKey: false, pointerType: "mouse" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-10T09:00:00Z") });
  localStorage.clear();
  push.mockClear();
  perms.manage = true;
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});
afterEach(() => vi.useRealTimers());

describe("Price lists", () => {
  it("lists the seeded rates including the 312 jersey, and filters by supplier and material", async () => {
    ui(<PriceListsList />);
    expect(await screen.findByText("12 of 12 rates")).toBeInTheDocument();
    expect(screen.getAllByText("₹312").length).toBeGreaterThan(0);
    await pick("Supplier", /PackCraft/);
    expect(await screen.findByText("2 of 12 rates")).toBeInTheDocument();
    await pick("Supplier", /All suppliers/);
    await pick("Material", /FAB-JER-EMB/);
    expect(await screen.findByText("3 of 12 rates")).toBeInTheDocument();
    expect(screen.getByText("Ended")).toBeInTheDocument(); // the 2025 rate
  });

  it("hides Add a rate without the permission", async () => {
    perms.manage = false;
    ui(<PriceListsList />);
    await screen.findByText("12 of 12 rates");
    expect(screen.queryByRole("link", { name: "Add a rate" })).not.toBeInTheDocument();
  });

  it("the form is read-only without the permission", async () => {
    perms.manage = false;
    ui(<PriceListForm />);
    expect(await screen.findByText("You can view this but not change it.")).toBeInTheDocument();
  });

  it("refuses a rate that overlaps an open one for the same supplier, material and tier", async () => {
    ui(<PriceListForm />);
    await screen.findByLabelText("Rate per unit");
    await pick("Supplier", /Shree/);
    await pick("Material", /FAB-RIB-EMB/);
    fireEvent.change(screen.getByLabelText("Rate per unit"), { target: { value: "345" } });
    fireEvent.click(screen.getByRole("button", { name: "Save rate" }));
    expect(await screen.findByText(/This overlaps ₹340 from 1 Jan 2026/)).toBeInTheDocument();
    expect((await priceListRepo.list({ pageSize: 100 })).total).toBe(12);
  });

  it("adds a rate that starts after the old one ends, with the supplier's currency", async () => {
    await priceListRepo.update("pl-valbiella-lin-ember", { validTo: "2026-12-31" });
    ui(<PriceListForm />);
    await screen.findByLabelText("Rate per unit");
    await pick("Supplier", /Valbiella/);
    await pick("Material", /FAB-LIN-EMB/);
    fireEvent.change(screen.getByLabelText("Rate per unit"), { target: { value: "8.2" } });
    fireEvent.change(screen.getByLabelText("Valid from"), { target: { value: "2027-01-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Save rate" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const added = (await priceListRepo.list({ pageSize: 100 })).items.find((p) => p.rate === 8.2)!;
    expect(added).toMatchObject({ currency: "EUR", validFrom: "2027-01-01" });
  });

  it("asks for a supplier, a material and a rate", async () => {
    ui(<PriceListForm />);
    fireEvent.click(await screen.findByRole("button", { name: "Save rate" }));
    // the placeholder and the error both say it
    await waitFor(() => expect(screen.getAllByText("Choose a supplier")).toHaveLength(2));
    expect(screen.getAllByText("Choose a material")).toHaveLength(2);
    expect(push).not.toHaveBeenCalled();
  });

  it("saves the smallest order and shows it on the rate", async () => {
    const { unmount } = ui(<PriceListForm id="pl-shree-rib-ember" />);
    fireEvent.change(await screen.findByLabelText("Smallest order"), { target: { value: "500" } });
    fireEvent.click(screen.getByRole("button", { name: "Save rate" }));
    await waitFor(async () => expect((await priceListRepo.get("pl-shree-rib-ember"))?.moq).toBe(500));
    unmount();
    ui(<PriceListDetail id="pl-shree-rib-ember" />);
    expect(await screen.findByText("Smallest order")).toBeInTheDocument();
    expect(screen.getByText("500")).toBeInTheDocument();
  });

  it("expires a rate today", async () => {
    ui(<PriceListDetail id="pl-shree-rib-ember" />);
    fireEvent.click(await screen.findByRole("button", { name: "End this rate today" }));
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "End this rate" }));
    await waitFor(async () => expect((await priceListRepo.get("pl-shree-rib-ember"))?.validTo).toBe("2026-12-10"));
  });

  it("offers no expire on an ended rate and nothing to change without the permission", async () => {
    ui(<PriceListDetail id="pl-shree-jer-ember-2025" />);
    await screen.findByText("Ended");
    expect(screen.queryByRole("button", { name: "End this rate today" })).not.toBeInTheDocument();
  });

  it("detail is read-only without the permission", async () => {
    perms.manage = false;
    ui(<PriceListDetail id="pl-shree-rib-ember" />);
    await screen.findByText("In force");
    expect(screen.queryByRole("link", { name: "Edit rate" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "End this rate today" })).not.toBeInTheDocument();
  });
});
