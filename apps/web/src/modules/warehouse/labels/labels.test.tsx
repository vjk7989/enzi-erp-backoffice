import { fireEvent, screen, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { transferRepo } from "@/src/modules/stock/transfers/data";
import { LabelSheet } from "./label-sheet";
import { LabelsPage } from "./labels-page";

let query = "";
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams(query) }));

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
  window.print = vi.fn();
});
beforeEach(() => {
  localStorage.clear();
  query = "";
});

const WAREHOUSE = "usr-rajesh";
const pick = async (label: string | RegExp, option: string | RegExp) => {
  fireEvent.keyDown(await screen.findByRole("combobox", { name: label }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
};

describe("Labels page", () => {
  it("links each choice to a print sheet with URL-encoded params", async () => {
    renderAs(<LabelsPage />, WAREHOUSE);
    await pick("Style", "Pace Tee");
    fireEvent.change(screen.getByLabelText("Copies per SKU"), { target: { value: "2" } });
    expect(screen.getByRole("link", { name: "Print SKU labels" })).toHaveAttribute("href", "/warehouse/labels/print?kind=sku&style=sty-pace-tee&copies=2");
    expect(await screen.findByRole("link", { name: "Print bin labels" })).toHaveAttribute("href", "/warehouse/labels/print?kind=bin&zone=all");
    await pick(/^Zone at/, /^R · /);
    expect(screen.getByRole("link", { name: "Print bin labels" })).toHaveAttribute("href", expect.stringContaining("kind=bin&zone=R"));
    expect(screen.getByText("No cartons yet.")).toBeInTheDocument();
  });
  it("offers carton labels for a transfer that has cartons", async () => {
    await transferRepo.update("tr-seed-1", { cartons: [{ code: "TR-000001-C1", lines: [{ skuId: "sku-flex-jogger-charcoal-m", qty: 3 }] }] });
    renderAs(<LabelsPage />, WAREHOUSE);
    await pick("Transfer", "TR-000001");
    expect(screen.getByRole("link", { name: "Print carton labels" })).toHaveAttribute("href", "/warehouse/labels/print?kind=carton&transfer=tr-seed-1");
  });
});

describe("Label sheet", () => {
  it("prints SKU labels: code, name, size and colour, one per copy, with the note and the print button", async () => {
    query = "kind=sku&style=sty-pace-tee&copies=2";
    renderAs(<LabelSheet />, WAREHOUSE);
    const list = await screen.findByRole("list", { name: "Labels" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(3 * 6 * 2);
    expect(within(list).getAllByText(/^ENZ-.*-PACE-TEE-EMBER-XS$/).length).toBeGreaterThan(0);
    expect(screen.getByText("SKU labels carry an EAN-13 barcode. Bins and cartons print their code as text.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Print or save as PDF" }));
    expect(window.print).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Print or save as PDF" }).parentElement).toHaveClass("print:hidden");
  });
  it("prints bin labels for one zone with the zone name", async () => {
    query = "kind=bin&zone=R";
    renderAs(<LabelSheet />, WAREHOUSE);
    const items = within(await screen.findByRole("list", { name: "Labels" })).getAllByRole("listitem");
    expect(items.length).toBeGreaterThan(0);
    for (const i of items) expect(i).toHaveTextContent(/^R-\d\d-\d\dZone R · /);
  });
  it("prints carton labels with the store and the piece count", async () => {
    await transferRepo.update("tr-seed-1", { cartons: [{ code: "TR-000001-C1", lines: [{ skuId: "sku-flex-jogger-charcoal-m", qty: 3 }] }] });
    query = "kind=carton&transfer=tr-seed-1";
    renderAs(<LabelSheet />, WAREHOUSE);
    const item = within(await screen.findByRole("list", { name: "Labels" })).getByRole("listitem");
    expect(item).toHaveTextContent("TR-000001-C1");
    expect(item).toHaveTextContent("Mumbai Bandra store");
    expect(item).toHaveTextContent("3 pieces");
  });
  it.each([
    ["", "Choose what to print."],
    ["kind=sku&style=nope", "We can't find that style."],
    ["kind=sku&style=sty-pace-tee&copies=abc", /Copies must be a whole number/],
    ["kind=sku&style=sty-pace-tee&copies=0", /Copies must be a whole number/],
    ["kind=bin&zone=zzz", "We can't find that zone."],
    ["kind=carton&transfer=nope", "We can't find that transfer."],
    ["kind=carton&transfer=tr-seed-1", "No cartons yet."],
  ])("shows a plain message for '%s', not a crash", async (q, text) => {
    query = q;
    renderAs(<LabelSheet />, WAREHOUSE);
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Labels" })).not.toBeInTheDocument();
  });
});
