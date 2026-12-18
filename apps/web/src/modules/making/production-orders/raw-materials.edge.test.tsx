// E16.12 edges: raw materials for this order (sizes total, leaves only, colour, problem, loading) and the "Made for" fact.
import { configure, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { BomLine } from "@enzi/domain/production/bom";
import type { ProductionOrder } from "@enzi/domain/production/order";
import type { TechPack } from "@enzi/domain/production/tech-pack";
import { materialRepo } from "@/src/modules/buying/materials/data";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { recordHref } from "@/src/shell/links";

import { techPackRepo } from "../tech-packs/data";
import { productionOrderRepo } from "./data";
import { ProductionOrderDetail } from "./detail";
import { MadeFor, RawMaterialsSection } from "./raw-materials";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams("") }));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

beforeEach(() => {
  localStorage.clear();
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});

const ORDER = "prd-000001"; // pace-tee ember, 500 pieces
const PANEL_A = "mat-e1612-panel-a";
const PANEL_B = "mat-e1612-panel-b";
const INK = "mat-e1612-ink";
const TERRY = "French terry 280 gsm · Charcoal";
const TERRY_EMBER = "French terry 280 gsm · Ember";
const CARE = "Printed care label";
const ELASTIC = "Elastic band 25 mm";
const INK_NAME = "Fixture ink 1612";

const line = (materialId: string, qtyPerGarment: number, uom: string, extra: Partial<BomLine> = {}): BomLine => ({ materialId, qtyPerGarment, uom, ...extra });
const semi = (id: string, name: string, bom?: BomLine[]) =>
  materialRepo.createWithId(id, { kind: "semi-finished", code: id.toUpperCase(), name, uom: "pcs", ...(bom ? { bom } : {}) });

const load = async (patch: Partial<ProductionOrder> = {}) => ({ ...(await productionOrderRepo.get(ORDER))!, ...patch });
const packWith = async (order: ProductionOrder, bom: BomLine[]): Promise<TechPack> => ({ ...(await techPackRepo.get(order.techPackId))!, bom });
const section = (order: ProductionOrder, pack: TechPack | undefined) => renderAs(<RawMaterialsSection order={order} pack={pack} />, "usr-aditi");
const table = () => screen.findByRole("table", { name: "Raw materials for this order" });
/** [material, per garment, unit, total] for the row of `label`. */
const cells = async (label: string) => {
  const cell = await within(await table()).findByRole("cell", { name: label });
  return within(cell.closest("tr")!)
    .getAllByRole("cell")
    .map((c) => c.textContent?.trim() ?? "");
};
const bodyRows = async () => within(await table()).getAllByRole("row").length - 1;

describe("edge: For <n> pieces = sum of the size ratio (AC 1)", () => {
  it("several sizes: header and totals use their sum", async () => {
    const order = await load({ sizeRatio: [{ size: "S", qty: 3 }, { size: "M", qty: 4 }, { size: "L", qty: 5 }] });
    section(order, await packWith(order, [line("mat-try-charcoal", 0.5, "kg"), line("mat-lbl-care", 1, "pcs")]));
    expect(await within(await table()).findByRole("columnheader", { name: /For 12 pieces/ })).toBeInTheDocument();
    expect(await cells(TERRY)).toEqual([TERRY, "0.5 kg", "kg", "6 kg"]);
    expect(await cells(CARE)).toEqual([CARE, "1 pcs", "pcs", "12 pcs"]);
  });

  it("a single size of 1 piece: per garment and total are equal", async () => {
    const order = await load({ sizeRatio: [{ size: "M", qty: 1 }] });
    section(order, await packWith(order, [line("mat-try-charcoal", 0.28, "kg")]));
    expect(await within(await table()).findByRole("columnheader", { name: /For 1 pieces/ })).toBeInTheDocument();
    const [, per, , total] = await cells(TERRY);
    expect(per).toBe(total);
  });

  it("per garment rounds to 0 on its own, but the run total keeps the real amount (rounded once)", async () => {
    const order = await load();
    section(order, await packWith(order, [line("mat-try-charcoal", 0.0004, "kg")]));
    const [, per, , total] = await cells(TERRY);
    expect(per).toBe("0 kg");
    expect(total).toBe("0.2 kg"); // 0.0004 x 500
  });
});

describe("edge: two-level BOM lists leaves only (AC 1, AC 5)", () => {
  it("panel inside panel: only raw leaves appear, multiplied down the levels", async () => {
    await materialRepo.createWithId(INK, { kind: "trim", code: "INK-1612", name: INK_NAME, uom: "kg" });
    await semi(PANEL_B, "Fixture print 1612 B", [line(INK, 0.01, "kg"), line("mat-lbl-care", 1, "pcs")]);
    await semi(PANEL_A, "Fixture panel 1612 A", [line("mat-try-charcoal", 0.5, "kg"), line(PANEL_B, 2, "pcs")]);
    const order = await load();
    section(order, await packWith(order, [line(PANEL_A, 1, "pcs"), line("mat-els-25", 0.9, "m")]));
    expect(await cells(INK_NAME)).toEqual([INK_NAME, "0.02 kg", "kg", "10 kg"]);
    const care = await cells(CARE);
    expect(care[1]).toBe("2 pcs");
    expect(care[3]).toMatch(/^1,?000 pcs$/); // 1 x 2 x 500
    expect((await cells(TERRY))[3]).toBe("250 kg");
    expect((await cells(ELASTIC))[3]).toBe("450 m");
    const t = await table();
    expect(t).not.toHaveTextContent("Fixture panel 1612 A");
    expect(t).not.toHaveTextContent("Fixture print 1612 B");
    expect(await bodyRows()).toBe(4);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("edge: colour-specific lines follow the order's colour (AC 1)", () => {
  const bom = [line("mat-try-charcoal", 0.5, "kg", { colourCode: "charcoal" }), line("mat-try-ember", 0.7, "kg", { colourCode: "ember" }), line("mat-lbl-care", 1, "pcs")];

  it("an ember order gets the ember line and the all-colour line, not the charcoal one", async () => {
    const order = await load();
    section(order, await packWith(order, bom));
    expect((await cells(TERRY_EMBER))[3]).toBe("350 kg");
    expect((await cells(CARE))[3]).toBe("500 pcs");
    expect(await table()).not.toHaveTextContent(TERRY);
    expect(await bodyRows()).toBe(2);
  });

  it("a colour with no lines at all shows the empty message, not a table", async () => {
    const order = await load();
    section(order, await packWith(order, [line("mat-try-charcoal", 0.5, "kg", { colourCode: "charcoal" })]));
    expect(await screen.findByText("No raw materials are listed for this colour.")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("edge: an explode problem shows as an alert (AC 1)", () => {
  it("the only line is a panel with no list: alert, no table rows", async () => {
    await semi(PANEL_A, "Fixture panel 1612 A"); // no materials list
    const order = await load();
    section(order, await packWith(order, [line(PANEL_A, 1, "pcs")]));
    expect(await screen.findByRole("alert")).toHaveTextContent(/materials list/);
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });
});

describe("edge: tech pack not loaded yet (AC 5)", () => {
  it("pack undefined: skeleton, no table, no alert, no crash", async () => {
    const order = await load();
    const { container } = section(order, undefined);
    expect(screen.getByRole("heading", { name: "Raw materials for this order" })).toBeInTheDocument();
    expect(container.querySelector('[data-slot="skeleton"]')).not.toBeNull();
    await new Promise((r) => setTimeout(r, 50));
    expect(container.querySelector('[data-slot="skeleton"]')).not.toBeNull();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("edge: Made for (AC 2, AC 5)", () => {
  const made = (order: ProductionOrder) => renderAs(<p data-testid="made">{<MadeFor order={order} />}</p>, "usr-aditi");

  it("legacy order (no supply): Make to stock, no link", async () => {
    const order = await load();
    delete order.supply;
    delete order.salesOrderId;
    made(order);
    expect(screen.getByTestId("made")).toHaveTextContent(/^Make to stock$/);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("to-stock with a stale salesOrderId still reads Make to stock, no link", async () => {
    made(await load({ supply: "to-stock", salesOrderId: "ord-seed-10" }));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getByTestId("made")).toHaveTextContent(/^Make to stock$/);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("to-order with a known order: link text is its number, href from recordHref", async () => {
    made(await load({ supply: "to-order", salesOrderId: "ord-seed-10" }));
    const a = await screen.findByRole("link", { name: "ENZ-100239" });
    expect(a).toHaveAttribute("href", recordHref("orders", "ord-seed-10"));
    expect(screen.getByTestId("made")).toHaveTextContent(/^Make to order · ENZ-100239$/);
  });

  it("to-order with an unknown id: plain id, no link", async () => {
    made(await load({ supply: "to-order", salesOrderId: "ord-e1612-gone" }));
    await new Promise((r) => setTimeout(r, 100));
    expect(screen.getByTestId("made")).toHaveTextContent(/^Make to order · ord-e1612-gone$/);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
});

describe("edge: PRD-000001 seeded numbers on the detail screen (AC 3)", () => {
  it("Single jersey Ember 0.28 kg -> 140 kg; care label 1 -> 500; header For 500 pieces; Made for = Make to stock", async () => {
    renderAs(<ProductionOrderDetail id={ORDER} />, "usr-aditi");
    const t = await table();
    expect(within(t).getByRole("columnheader", { name: /For 500 pieces/ })).toBeInTheDocument();
    const jersey = within(within(t).getByRole("cell", { name: /Single jersey.*Ember/ }).closest("tr")!).getAllByRole("cell").map((c) => c.textContent?.trim());
    expect(jersey.slice(1)).toEqual(["0.28 kg", "kg", "140 kg"]);
    const care = within(within(t).getByRole("cell", { name: /care label/i }).closest("tr")!).getAllByRole("cell").map((c) => c.textContent?.trim());
    expect(care.slice(1)).toEqual(["1 pcs", "pcs", "500 pcs"]);
    expect(screen.getByText("Make to stock")).toBeInTheDocument();
  });
});
