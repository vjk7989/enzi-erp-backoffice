// SB1.2 edges: price list screens. Permission allowed/denied (access.ts mocked), overlap refusal, zero/decimal rates,
// "End this rate today" boundaries, no delete, read-only screens with no buttons.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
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
const total = async () => (await priceListRepo.list({ pageSize: 1000 })).total;
const settle = () => new Promise((r) => setTimeout(r, 50));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 10, 9, 0, 0) });
  localStorage.clear();
  push.mockClear();
  perms.manage = true;
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});
afterEach(() => vi.useRealTimers());

const fillNew = async (supplier: RegExp, material: RegExp, rate: string) => {
  await screen.findByLabelText("Rate per unit");
  await pick("Supplier", supplier);
  await pick("Material", material);
  fireEvent.change(screen.getByLabelText("Rate per unit"), { target: { value: rate } });
};

describe("price list form: rates", () => {
  it("refuses a rate of 0", async () => {
    ui(<PriceListForm />);
    await fillNew(/Bursa/, /FAB-JER-BON/, "0");
    fireEvent.click(screen.getByRole("button", { name: "Save rate" }));
    await settle();
    expect(push).not.toHaveBeenCalled();
    expect(await total()).toBe(12);
  });

  it.each([["letters", "abc"], ["only spaces", "   "], ["a negative", "-3"]])("refuses %s as a rate", async (_w, v) => {
    ui(<PriceListForm />);
    await fillNew(/Bursa/, /FAB-JER-BON/, v);
    fireEvent.click(screen.getByRole("button", { name: "Save rate" }));
    await settle();
    expect(push).not.toHaveBeenCalled();
    expect(await total()).toBe(12);
  });

  it("keeps a decimal rate exactly and takes the supplier's currency", async () => {
    ui(<PriceListForm />);
    await fillNew(/Bursa/, /FAB-JER-BON/, "4.95");
    fireEvent.click(screen.getByRole("button", { name: "Save rate" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const added = (await priceListRepo.list({ pageSize: 100 })).items.find((p) => p.supplierId === "sup-bursa" && p.materialId === "mat-jer-bone")!;
    expect(added).toMatchObject({ rate: 4.95, currency: "USD", validFrom: "2026-12-10" });
    expect(added.validTo).toBeUndefined();
    expect(added.minQty).toBeUndefined();
  });

  it("refuses an end date before the start", async () => {
    ui(<PriceListForm />);
    await fillNew(/Bursa/, /FAB-JER-BON/, "5");
    fireEvent.change(screen.getByLabelText("Valid to"), { target: { value: "2026-12-09" } });
    fireEvent.click(screen.getByRole("button", { name: "Save rate" }));
    expect(await screen.findByText("The end date cannot be before the start date")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it("allows a single-day rate (end = start)", async () => {
    ui(<PriceListForm />);
    await fillNew(/Bursa/, /FAB-JER-BON/, "5");
    fireEvent.change(screen.getByLabelText("Valid to"), { target: { value: "2026-12-10" } });
    fireEvent.click(screen.getByRole("button", { name: "Save rate" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
  });

  it("refuses a 0 'from quantity'", async () => {
    ui(<PriceListForm />);
    await fillNew(/Bursa/, /FAB-JER-BON/, "5");
    fireEvent.change(screen.getByLabelText("From quantity"), { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Save rate" }));
    await settle();
    expect(push).not.toHaveBeenCalled();
  });
});

describe("price list form: overlaps", () => {
  it("a new tier for the same supplier and material is not an overlap", async () => {
    ui(<PriceListForm />);
    await fillNew(/Shree/, /FAB-RIB-EMB/, "330");
    fireEvent.change(screen.getByLabelText("From quantity"), { target: { value: "500" } });
    fireEvent.click(screen.getByRole("button", { name: "Save rate" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(await total()).toBe(13);
  });

  it("the same tier (1000) as an existing open one is refused", async () => {
    ui(<PriceListForm />);
    await fillNew(/Shree/, /FAB-JER-EMB/, "290");
    fireEvent.change(screen.getByLabelText("From quantity"), { target: { value: "1000" } });
    fireEvent.click(screen.getByRole("button", { name: "Save rate" }));
    expect(await screen.findByText(/This overlaps ₹298/)).toBeInTheDocument();
    expect(await total()).toBe(12);
  });

  it("a rate ending the day before an open rate starts is accepted; one ending on its start day is refused", async () => {
    // pl-valbiella-lin-ember is open from 2026-03-01
    ui(<PriceListForm />);
    await fillNew(/Valbiella/, /FAB-LIN-EMB/, "7.5");
    fireEvent.change(screen.getByLabelText("Valid from"), { target: { value: "2026-01-01" } });
    fireEvent.change(screen.getByLabelText("Valid to"), { target: { value: "2026-03-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Save rate" }));
    expect(await screen.findByText(/This overlaps EUR 7.80 from 1 Mar 2026/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Valid to"), { target: { value: "2026-02-28" } });
    fireEvent.click(screen.getByRole("button", { name: "Save rate" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
  });

  it("editing a rate does not clash with itself, but does clash with a neighbour", async () => {
    // pl-shree-jer-ember-2025 runs 2025; pl-shree-jer-ember is open from 2026-01-01
    ui(<PriceListForm id="pl-shree-jer-ember-2025" />);
    const to = await screen.findByLabelText("Valid to");
    fireEvent.change(to, { target: { value: "2026-01-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Save rate" }));
    expect(await screen.findByText(/This overlaps ₹312 from 1 Jan 2026/)).toBeInTheDocument();
    fireEvent.change(to, { target: { value: "2025-12-31" } });
    fireEvent.change(screen.getByLabelText("Rate per unit"), { target: { value: "296.5" } });
    fireEvent.click(screen.getByRole("button", { name: "Save rate" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/buying/price-lists/view?id=pl-shree-jer-ember-2025"));
    expect((await priceListRepo.get("pl-shree-jer-ember-2025"))!.rate).toBe(296.5);
  });

  it("an edit that clears the end date of an old rate is refused (it would run into the current one)", async () => {
    ui(<PriceListForm id="pl-shree-jer-ember-2025" />);
    fireEvent.change(await screen.findByLabelText("Valid to"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save rate" }));
    expect(await screen.findByText(/This overlaps/)).toBeInTheDocument();
    expect((await priceListRepo.get("pl-shree-jer-ember-2025"))!.validTo).toBe("2025-12-31");
  });

  it("a missing rate id says so", async () => {
    ui(<PriceListForm id="nope" />);
    expect(await screen.findByText("We could not find this rate.")).toBeInTheDocument();
  });
});

describe("price list detail", () => {
  it("there is no delete on any rate", async () => {
    ui(<PriceListDetail id="pl-shree-rib-ember" />);
    await screen.findByText("In force");
    expect(screen.queryByRole("button", { name: /delete|remove/i })).not.toBeInTheDocument();
  });

  it("a scheduled rate shows Starts later and offers no End today", async () => {
    await priceListRepo.update("pl-shree-rib-ember", { validFrom: "2026-12-11" });
    ui(<PriceListDetail id="pl-shree-rib-ember" />);
    expect(await screen.findByText("Starts later")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "End this rate today" })).not.toBeInTheDocument();
  });

  it("a rate already ending today shows In force and no End today", async () => {
    await priceListRepo.update("pl-shree-rib-ember", { validTo: "2026-12-10" });
    ui(<PriceListDetail id="pl-shree-rib-ember" />);
    expect(await screen.findByText("In force")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "End this rate today" })).not.toBeInTheDocument();
  });

  it("a rate ending tomorrow can be ended today", async () => {
    await priceListRepo.update("pl-shree-rib-ember", { validTo: "2026-12-11" });
    ui(<PriceListDetail id="pl-shree-rib-ember" />);
    expect(await screen.findByRole("button", { name: "End this rate today" })).toBeInTheDocument();
  });

  it("ending a rate that started today makes it a single-day rate", async () => {
    await priceListRepo.update("pl-shree-rib-ember", { validFrom: "2026-12-10" });
    ui(<PriceListDetail id="pl-shree-rib-ember" />);
    fireEvent.click(await screen.findByRole("button", { name: "End this rate today" }));
    fireEvent.click(await screen.findByRole("button", { name: "End this rate" }));
    await waitFor(async () => expect((await priceListRepo.get("pl-shree-rib-ember"))?.validTo).toBe("2026-12-10"));
    expect((await priceListRepo.get("pl-shree-rib-ember"))?.validFrom).toBe("2026-12-10");
  });

  it("End today uses the local date late on 31 Dec, not the UTC date", async () => {
    vi.setSystemTime(new Date(2026, 11, 31, 23, 45, 0));
    ui(<PriceListDetail id="pl-shree-rib-ember" />);
    fireEvent.click(await screen.findByRole("button", { name: "End this rate today" }));
    fireEvent.click(await screen.findByRole("button", { name: "End this rate" }));
    await waitFor(async () => expect((await priceListRepo.get("pl-shree-rib-ember"))?.validTo).toBe("2026-12-31"));
  });

  it("End today uses the local date just after midnight on 1 Jan", async () => {
    vi.setSystemTime(new Date(2027, 0, 1, 0, 15, 0));
    ui(<PriceListDetail id="pl-shree-rib-ember" />);
    fireEvent.click(await screen.findByRole("button", { name: "End this rate today" }));
    fireEvent.click(await screen.findByRole("button", { name: "End this rate" }));
    await waitFor(async () => expect((await priceListRepo.get("pl-shree-rib-ember"))?.validTo).toBe("2027-01-01"));
  });

  it("shows the tier and an open end in words", async () => {
    ui(<PriceListDetail id="pl-shree-jer-ember-1000" />);
    expect(await screen.findByText("1000")).toBeInTheDocument();
    expect(screen.getByText("No end date")).toBeInTheDocument();
    ui(<PriceListDetail id="pl-shree-jer-bone" />);
    expect(await screen.findByText("Any quantity")).toBeInTheDocument();
  });

  it("a missing rate says so", async () => {
    ui(<PriceListDetail id="nope" />);
    expect(await screen.findByText("We could not find this rate.")).toBeInTheDocument();
  });

  it.each(["pl-shree-rib-ember", "pl-shree-jer-ember-2025"])("%s has no buttons or edit link without the permission", async (id) => {
    perms.manage = false;
    ui(<PriceListDetail id={id} />);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(screen.queryByRole("link", { name: "Edit rate" })).not.toBeInTheDocument();
  });

  it("with the permission an active rate offers Edit and End today", async () => {
    ui(<PriceListDetail id="pl-shree-rib-ember" />);
    expect(await screen.findByRole("link", { name: "Edit rate" })).toHaveAttribute("href", "/buying/price-lists/edit?id=pl-shree-rib-ember");
    expect(screen.getByRole("button", { name: "End this rate today" })).toBeInTheDocument();
  });
});

describe("price list list", () => {
  it("links each row to its record", async () => {
    ui(<PriceListsList />);
    await screen.findByText("12 of 12 rates");
    const hrefs = screen.getAllByRole("link").map((a) => a.getAttribute("href"));
    expect(hrefs).toContain("/buying/price-lists/view?id=pl-shree-rib-ember");
  });

  it("the edit form without the permission shows no save button", async () => {
    perms.manage = false;
    ui(<PriceListForm id="pl-shree-rib-ember" />);
    await screen.findByText("You can view this but not change it.");
    expect(screen.queryByRole("button", { name: "Save rate" })).not.toBeInTheDocument();
  });
});
