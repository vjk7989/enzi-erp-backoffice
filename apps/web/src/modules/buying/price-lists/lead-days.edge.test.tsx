// E10.3 edges (R9, §3.3): lead time in days on a price-list row, and the seeded values.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import seed from "@/src/data/seed/buying/price-lists.json";
import { priceListRepo } from "./data";
import { PriceListForm } from "./price-list-form";

vi.mock("../templates/access", () => ({
  canManageTemplates: () => true,
  canApproveTemplates: () => true,
  canManagePriceLists: () => true,
}));
const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), useSearchParams: () => new URLSearchParams("") }));

const R9 = "Enter lead time as whole days from 1 to 365.";

const ui = (node: React.ReactNode) => {
  localStorage.setItem(SESSION_KEY, "usr-sujith");
  return render(<AppProviders>{node}</AppProviders>);
};
const pick = async (name: string, option: RegExp) => {
  fireEvent.pointerDown(screen.getByRole("combobox", { name }), { button: 0, ctrlKey: false, pointerType: "mouse" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const total = async () => (await priceListRepo.list({ pageSize: 1000 })).total;
const settle = () => new Promise((r) => setTimeout(r, 50));
const added = async () => (await priceListRepo.list({ pageSize: 100 })).items.find((p) => p.supplierId === "sup-bursa" && p.materialId === "mat-jer-bone");

/** A new Bursa row for FAB-JER-BON (no row exists yet), with the given lead days. */
const fillNew = async (lead: string) => {
  ui(<PriceListForm />);
  await screen.findByLabelText("Rate per unit");
  await pick("Supplier", /Bursa/);
  await pick("Material", /FAB-JER-BON/);
  fireEvent.change(screen.getByLabelText("Rate per unit"), { target: { value: "5" } });
  fireEvent.change(screen.getByLabelText("Lead time in days"), { target: { value: lead } });
  fireEvent.click(screen.getByRole("button", { name: "Save rate" }));
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 10, 9, 0, 0) });
  localStorage.clear();
  push.mockClear();
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});
afterEach(() => vi.useRealTimers());

describe("price list form: lead time in days", () => {
  it("shows the field with its hint", async () => {
    ui(<PriceListForm />);
    expect(await screen.findByLabelText("Lead time in days")).toHaveValue("");
    expect(screen.getByText("Days from order to arrival. Suggested buys use it for the due date; blank means 21.")).toBeInTheDocument();
  });

  // 1.5 fails today: zod 4 reports a non-integer as code "invalid_type", which price-list-form.tsx:63 turns into
  // "Fill this in." instead of the R9 sentence (AC 4).
  it.each([["0 (below 1)", "0"], ["1.5 (not whole)", "1.5"], ["366 (above 365)", "366"], ["a negative", "-7"]])(
    "refuses %s with the R9 sentence and saves nothing",
    async (_w, v) => {
      await fillNew(v);
      expect(await screen.findByText(R9)).toBeInTheDocument();
      await settle();
      expect(push).not.toHaveBeenCalled();
      expect(await total()).toBe(12);
    },
  );

  it("refuses letters rather than saving a blank lead time", async () => {
    await fillNew("abc");
    await settle();
    expect(push).not.toHaveBeenCalled();
    expect(await total()).toBe(12);
  });

  it.each([["1", 1], ["365", 365], [" 14 ", 14]])("saves %s as %d", async (v, want) => {
    await fillNew(v);
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect((await added())!.leadDays).toBe(want);
  });

  it.each([["blank", ""], ["only spaces", "   "]])("%s saves leadDays as undefined", async (_w, v) => {
    await fillNew(v);
    await waitFor(() => expect(push).toHaveBeenCalled());
    const row = (await added())!;
    expect(row).toBeDefined();
    expect(row.leadDays).toBeUndefined();
  });

  it("editing a row shows its lead days and keeps them when another field changes", async () => {
    ui(<PriceListForm id="pl-metro-lbl-wov" />);
    expect(await screen.findByLabelText("Lead time in days")).toHaveValue("10");
    fireEvent.change(screen.getByLabelText("Rate per unit"), { target: { value: "2.9" } });
    fireEvent.click(screen.getByRole("button", { name: "Save rate" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(await priceListRepo.get("pl-metro-lbl-wov")).toMatchObject({ rate: 2.9, leadDays: 10 });
  });

  it("editing a row's lead days saves the new value", async () => {
    ui(<PriceListForm id="pl-packcraft-carton" />);
    fireEvent.change(await screen.findByLabelText("Lead time in days"), { target: { value: "12" } });
    fireEvent.click(screen.getByRole("button", { name: "Save rate" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect((await priceListRepo.get("pl-packcraft-carton"))!.leadDays).toBe(12);
  });

  it("clearing a row's lead days saves it with none (back to 21 in suggested buys)", async () => {
    ui(<PriceListForm id="pl-packcraft-carton" />);
    fireEvent.change(await screen.findByLabelText("Lead time in days"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save rate" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect((await priceListRepo.get("pl-packcraft-carton"))!.leadDays).toBeUndefined();
  });

  it("an edit refused for lead days leaves the stored row as it was", async () => {
    ui(<PriceListForm id="pl-metro-lbl-wov" />);
    fireEvent.change(await screen.findByLabelText("Lead time in days"), { target: { value: "366" } });
    fireEvent.click(screen.getByRole("button", { name: "Save rate" }));
    expect(await screen.findByText(R9)).toBeInTheDocument();
    expect((await priceListRepo.get("pl-metro-lbl-wov"))!.leadDays).toBe(10);
  });
});

describe("price list seed: lead days (§3.3)", () => {
  const want: Record<string, number> = {
    "pl-shree-jer-ember-2025": 30,
    "pl-shree-jer-ember": 30,
    "pl-shree-jer-ember-1000": 30,
    "pl-shree-jer-bone": 30,
    "pl-shree-rib-ember": 30,
    "pl-valbiella-lin-ember": 60,
    "pl-bursa-twl-ember": 45,
    "pl-metro-btn-coro": 10,
    "pl-metro-lbl-wov": 10,
    "pl-metro-lbl-care": 10,
    "pl-packcraft-polymailer": 7,
    "pl-packcraft-carton": 7,
  };

  it("all 12 rows carry the §3.3 lead days, in the stored rows too", async () => {
    expect(seed).toHaveLength(12);
    expect(Object.fromEntries(seed.map((r) => [r.id, r.leadDays]))).toEqual(want);
    const stored = (await priceListRepo.list({ pageSize: 100 })).items;
    expect(Object.fromEntries(stored.map((r) => [r.id, r.leadDays]))).toEqual(want);
  });
});
