import { configure, fireEvent, screen, waitFor } from "@testing-library/react";
import type { PriceListEntry } from "@enzi/domain/procurement/price-list";
import type { PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { priceListRepo } from "../price-lists/data";
import { poRepo } from "./data";
import { PurchaseOrderForm } from "./po-form";
import { renderAs } from "./test-utils";

/* Edge cases for E34.2 on the order form: the smallest order warns and offers a button, and never blocks. */

const push = vi.fn();
let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
}));
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30000 });

const CARTON = "pl-packcraft-carton"; // PackCraft, pcs, 38, smallest order 500, from 2026-02-01
const ID = "po-moq-edge";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-10T09:00:00Z") });
  localStorage.clear();
  search = "";
  push.mockClear();
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});
afterEach(() => vi.useRealTimers());

const pick = async (name: string, option: RegExp) => {
  fireEvent.pointerDown(await screen.findByRole("combobox", { name }), { button: 0, ctrlKey: false, pointerType: "mouse" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const hints = () => screen.queryAllByText(/^Below the supplier's smallest order/).map((x) => x.textContent);
const says = (qty: string) => [`Below the supplier's smallest order of ${qty}`];
const row = (over: Partial<PriceListEntry>) =>
  priceListRepo.create({ supplierId: "sup-packcraft", materialId: "mat-pkg-carton", rate: 38, currency: "INR", validFrom: "2026-01-01", ...over } as Omit<PriceListEntry, "id" | "createdAt" | "updatedAt">);
const start = async (supplier: RegExp | null, material: RegExp, qty: string) => {
  renderAs(<PurchaseOrderForm />, "usr-aditi");
  if (supplier) await pick("Supplier", supplier);
  await pick("Material, line 1", material);
  fill("Quantity, line 1", qty);
};
const seedOrder = (over: Partial<PurchaseOrder>) =>
  poRepo.createWithId(ID, {
    number: "PO-IN-000298", status: "sent", companyId: "co-in", supplierId: "sup-packcraft", deliverToId: "loc-bhiwandi", currency: "INR", fxRate: 1,
    paymentTerms: "Net 30 days", purpose: "Cartons", ownerId: "usr-aditi", orderDate: "2026-12-01",
    lines: [{ id: "l1", materialId: "mat-pkg-carton", qty: 100, uom: "pcs", rate: 38, taxPct: 5, tolerancePct: 5, dueDate: "2026-12-30", receivedQty: 0, invoicedQty: 0 }],
    charges: { freight: 0, insurance: 0, duty: 0, other: 0 }, notes: "", history: [], ...over,
  });

describe("edge: smallest order on the order form", () => {
  it("warns below, not at or above, and not for an empty or unusable quantity", async () => {
    await start(/PackCraft/, /PKG-CTN-5PLY/, "499");
    expect(hints()).toEqual(says("500 pcs"));
    for (const v of ["500", "501", "", "0", "-5", "abc"]) {
      fill("Quantity, line 1", v);
      expect(hints(), v).toEqual([]);
    }
    fill("Quantity, line 1", "1");
    expect(hints()).toEqual(says("500 pcs"));
  });

  it.each([
    ["pieces, counted whole", "sup-packcraft", /PackCraft/, "mat-pkg-carton", /PKG-CTN-5PLY/, 1250.5, "1250", "1,251", "pcs", "1251"],
    ["metres", "sup-metro", /Metro/, "mat-els-25", /ELS-25/, 12.5, "12.49", "12.5", "m", "12.5"],
    ["kilos", "sup-shree", /Shree/, "mat-rib-bone", /FAB-RIB-BON/, 1500.25, "1500.24", "1,500.25", "kg", "1500.25"],
  ])("a decimal smallest order for %s", async (_w, supplierId, supplier, materialId, material, moq, below, shown, uom, filled) => {
    await row({ supplierId, materialId, moq });
    await start(supplier, material, below);
    expect(hints()).toEqual(says(`${shown} ${uom}`));
    click(`Order ${shown}`);
    expect(screen.getByLabelText("Quantity, line 1")).toHaveValue(filled);
    expect(hints()).toEqual([]);
  });

  it("two lines of the same material are judged one by one, and the button changes only its own line", async () => {
    await start(/PackCraft/, /PKG-CTN-5PLY/, "300");
    click("Duplicate line 1");
    fill("Quantity, line 2", "200");
    click("Add a line");
    await pick("Material, line 3", /PKG-POLY-M/); // no smallest order
    fill("Quantity, line 3", "1");
    expect(hints()).toEqual([...says("500 pcs"), ...says("500 pcs")]);
    fill("Rate, line 1", "");
    fill("Rate, line 2", "");
    fireEvent.click(screen.getAllByRole("button", { name: "Order 500" })[1]);
    expect([1, 2, 3].map((i) => (screen.getByLabelText(`Quantity, line ${i}`) as HTMLInputElement).value)).toEqual(["300", "500", "1"]);
    expect([1, 2].map((i) => (screen.getByLabelText(`Rate, line ${i}`) as HTMLInputElement).value)).toEqual(["", "38"]);
    expect(hints()).toEqual(says("500 pcs"));
  });

  it("follows a supplier changed after typing, each with its own smallest order", async () => {
    await row({ supplierId: "sup-metro", rate: 41, moq: 200 });
    await start(null, /PKG-CTN-5PLY/, "150");
    expect(hints()).toEqual([]); // no supplier yet
    await pick("Supplier", /PackCraft/);
    expect(hints()).toEqual(says("500 pcs"));
    await pick("Supplier", /Metro/);
    expect(hints()).toEqual(says("200 pcs"));
    fill("Quantity, line 1", "200");
    expect(hints()).toEqual([]);
    await pick("Supplier", /PackCraft/);
    expect(hints()).toEqual(says("500 pcs"));
  });

  it("follows the order date to the row in force, on both sides of the change", async () => {
    await priceListRepo.update(CARTON, { validTo: "2026-12-15" });
    await row({ validFrom: "2026-12-16", rate: 36, moq: 800 });
    await start(/PackCraft/, /PKG-CTN-5PLY/, "600");
    expect(hints()).toEqual([]);
    fill("Order date", "2026-12-16");
    expect(hints()).toEqual(says("800 pcs"));
    fill("Rate, line 1", "");
    click("Order 800");
    expect(screen.getByLabelText("Rate, line 1")).toHaveValue("36");
    fill("Quantity, line 1", "499");
    fill("Order date", "2026-12-15");
    expect(hints()).toEqual(says("500 pcs"));
    fill("Order date", "2026-01-31"); // before the first row
    expect(hints()).toEqual([]);
  });

  it("the button reads the price step of the raised quantity, but leaves the rate empty in another currency", async () => {
    await priceListRepo.update("pl-shree-jer-ember", { moq: 1000 }); // 312, and 298 from 1,000 kg
    await start(/Shree/, /FAB-JER-EMB/, "10");
    fill("Rate, line 1", " ");
    click("Order 1,000");
    expect(screen.getByLabelText("Quantity, line 1")).toHaveValue("1000");
    expect(screen.getByLabelText("Rate, line 1")).toHaveValue("298");
    await pick("Currency", /USD/);
    fill("Rate, line 1", "");
    fill("Quantity, line 1", "10");
    click("Order 1,000");
    expect(screen.getByLabelText("Quantity, line 1")).toHaveValue("1000");
    expect(screen.getByLabelText("Rate, line 1")).toHaveValue("");
  });

  it("a kilo material bought in metres is not converted: no warning until the unit is kilos again", async () => {
    await priceListRepo.update("pl-shree-rib-ember", { moq: 500 });
    await start(/Shree/, /FAB-RIB-EMB/, "10");
    expect(hints()).toEqual(says("500 kg"));
    for (const u of [/^m$/, /^roll$/]) {
      await pick("Unit, line 1", u);
      expect(hints()).toEqual([]);
      expect(screen.queryByRole("button", { name: /^Order \d/ })).toBeNull();
    }
    await pick("Unit, line 1", /^kg$/);
    expect(hints()).toEqual(says("500 kg"));
  });

  it("says nothing when there is no price list at all", async () => {
    for (const p of (await priceListRepo.list({ pageSize: 1000 })).items) await priceListRepo.remove(p.id);
    await start(/PackCraft/, /PKG-CTN-5PLY/, "1");
    expect(hints()).toEqual([]);
  });

  it.each([
    ["service", "sup-packcraft", /PackCraft/, "mat-svc-pack-design", /SVC-PACK-DESIGN/],
    ["job-work", "sup-kavya", /Kavya/, "mat-gar-pace-tee", /GAR-PACE-TEE/],
  ])("a %s order shows nothing, even with a smallest order on the price list", async (kind, supplierId, supplier, materialId, material) => {
    await row({ supplierId, materialId, moq: 50 });
    search = `kind=${kind}`;
    await start(supplier, material, "1");
    expect(screen.getByText("Agreed rate ₹38")).toBeInTheDocument(); // the row is found
    expect(hints()).toEqual([]);
  });

  it.each([["Save draft", "draft"], ["Save and send", "sent"]])("%s works while the warning shows", async (button, status) => {
    const before = (await poRepo.list({ pageSize: 1000 })).items.map((p) => p.id);
    await start(/PackCraft/, /PKG-CTN-5PLY/, "100");
    await pick("Deliver to", /^Bhiwandi/);
    fill("What it is for", "Trial cartons");
    fill("Due date, line 1", "2026-12-30");
    expect(hints()).toEqual(says("500 pcs"));
    click(button);
    await waitFor(() => expect(push).toHaveBeenCalled());
    const made = (await poRepo.list({ pageSize: 1000 })).items.filter((p) => !before.includes(p.id));
    expect(made.map((p) => [p.status, p.lines[0].qty, p.lines[0].rate])).toEqual([[status, 100, 38]]);
  });

  it("an order past draft shows it, still asks for a reason, and the button's quantity is saved with the price untouched", async () => {
    await seedOrder({});
    renderAs(<PurchaseOrderForm id={ID} />, "usr-aditi");
    await screen.findByLabelText("Quantity, line 1");
    expect(hints()).toEqual(says("500 pcs"));
    click("Order 500");
    click("Save changes");
    expect(await screen.findByText("Choose a reason")).toBeInTheDocument();
    expect((await poRepo.get(ID))!.lines[0].qty).toBe(100);
    await pick("Why is it changing?", /^Our need changed$/);
    click("Save changes");
    await waitFor(() => expect(push).toHaveBeenCalled());
    const po = (await poRepo.get(ID))!;
    expect([po.lines[0].qty, po.lines[0].rate]).toEqual([500, 38]);
    expect(po.amendments).toHaveLength(1);
  });

  it("a suggested draft from before this story shows it on opening and saves with its note unchanged", async () => {
    const notes = "PKG-CTN-5PLY: Below min.";
    await seedOrder({ status: "draft", purpose: "Suggested buys, 2026-12-01", notes });
    renderAs(<PurchaseOrderForm id={ID} />, "usr-aditi");
    await screen.findByLabelText("Quantity, line 1");
    expect(hints()).toEqual(says("500 pcs"));
    click("Save changes");
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(await poRepo.get(ID)).toMatchObject({ status: "draft", notes, lines: [{ qty: 100 }] });
  });
});
