// E16.13 edges: close-out plans and closes on the exploded (raw leaf) materials; an explode problem blocks it.
import { configure, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { BomLine } from "@enzi/domain/production/bom";
import type { Ctx } from "@enzi/domain/procurement/requisition";
import { materialRepo } from "@/src/modules/buying/materials/data";
import { poRepo } from "@/src/modules/buying/purchase-orders/data";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";

import { techPackRepo } from "../tech-packs/data";
import { closeOutOrder, productionOrderRepo } from "./data";
import { ProductionOrderDetail } from "./detail";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams("") }));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

beforeEach(() => {
  localStorage.clear();
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});

const aditi: Ctx = { user: { id: "usr-aditi", name: "Aditi Rao", role: "sourcing" }, at: "2026-12-13T10:00:00.000Z" };
const ORDER = "prd-000003"; // charcoal, received good 300, in production
const PANEL_A = "mat-e1613-panel-a";
const PANEL_B = "mat-e1613-panel-b";
const INK = "mat-e1613-ink";

const TERRY = "French terry 280 gsm · Charcoal";
const TERRY_EMBER = "French terry 280 gsm · Ember";
const ELASTIC = "Elastic band 25 mm";
const CORD = "Cotton drawcord 140 cm · Sage";
const CARE = "Printed care label";
const INK_NAME = "Fixture ink 1613";

/** One close-out row per material, as the screen sends them. */
const used = (figures: Record<string, number>) => Object.entries(figures).map(([materialId, consumed]) => ({ materialId, consumed }));

const line = (materialId: string, qtyPerGarment: number, uom: string, extra: Partial<BomLine> = {}): BomLine => ({ materialId, qtyPerGarment, uom, ...extra });
const semi = (id: string, name: string, bom?: BomLine[]) =>
  materialRepo.createWithId(id, { kind: "semi-finished", code: id.toUpperCase(), name, uom: "pcs", ...(bom ? { bom } : {}) });
const ink = () => materialRepo.createWithId(INK, { kind: "trim", code: "INK-1613", name: INK_NAME, uom: "kg" });
const packBom = async (bom: BomLine[]) => {
  const order = (await productionOrderRepo.get(ORDER))!;
  await techPackRepo.update(order.techPackId, { bom });
};
const setReceived = async (qty: number) => {
  const order = (await productionOrderRepo.get(ORDER))!;
  const po = (await poRepo.get(order.poId))!;
  await poRepo.update(po.id, { lines: po.lines.map((l) => (l.id === order.poLineId ? { ...l, receivedQty: qty } : l)) });
};

const detail = () => renderAs(<ProductionOrderDetail id={ORDER} />, "usr-aditi");
const table = () => screen.findByRole("table", { name: "Consumption against plan" });
/** Waits for the row (materials loaded) and returns [material, planned, issued, consumed-cell, leftover, variance]. */
const cells = async (label: string) => {
  const t = await table();
  const cell = await within(t).findByRole("cell", { name: label });
  return within(cell.closest("tr")!)
    .getAllByRole("cell")
    .map((c) => c.textContent?.trim() ?? "");
};
const planned = async (label: string) => (await cells(label))[1];
const bodyRows = async () => within(await table()).getAllByRole("row").length - 1;
const moveCount = async () => (await ledgerRepo.list({ pageSize: Number.MAX_SAFE_INTEGER })).total;

/** The two-level fixture: pack = panel A x1 + elastic; A = terry 0.5 kg + panel B x2; B = ink 0.01 kg + care label 1. */
const twoLevel = async () => {
  await ink();
  await semi(PANEL_B, "Fixture print B", [line(INK, 0.01, "kg"), line("mat-lbl-care", 1, "pcs")]);
  await semi(PANEL_A, "Fixture panel A", [line("mat-try-charcoal", 0.5, "kg"), line(PANEL_B, 2, "pcs")]);
  await packBom([line(PANEL_A, 1, "pcs"), line("mat-els-25", 0.9, "m")]);
};

/* ---------------- AC 1: raw leaves only ---------------- */

describe("edge: two-level BOM lists raw leaves (AC 1)", () => {
  it("semi-finished inside semi-finished: only leaves appear, with quantities multiplied down the levels", async () => {
    await twoLevel();
    detail();
    expect(await planned(TERRY)).toBe("150 kg"); // 0.5 x 300
    expect(await planned(INK_NAME)).toBe("6 kg"); // 0.01 x 2 x 300, rounded once
    expect(await planned(CARE)).toBe("600 pcs"); // 1 x 2 x 300
    expect(await planned(ELASTIC)).toBe("270 m");
    const t = await table();
    expect(t).not.toHaveTextContent("Fixture panel A");
    expect(t).not.toHaveTextContent("Fixture print B");
    expect(t).not.toHaveTextContent("no longer listed");
    expect(await bodyRows()).toBe(4);
    expect(screen.queryByText(/materials list/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close out" })).toBeEnabled();
  });

  it("closeOutOrder saves leaf rows only, never a semi-finished id, and moves only leaf stock", async () => {
    await twoLevel();
    const before = await moveCount();
    const leaves = used({ "mat-try-charcoal": 150, [INK]: 0, "mat-lbl-care": 0, "mat-els-25": 0 });
    for (const id of [PANEL_A, PANEL_B]) expect((await closeOutOrder(ORDER, [...leaves, ...used({ [id]: 0 })], aditi)).ok).toBe(false);
    const r = await closeOutOrder(ORDER, leaves, aditi);
    if (!r.ok) throw new Error(r.error);
    const order = (await productionOrderRepo.get(ORDER))!;
    expect(order.status).toBe("closed");
    const ids = order.closeOut!.rows.map((x) => x.materialId).sort();
    expect(ids).toEqual([INK, "mat-els-25", "mat-lbl-care", "mat-try-charcoal"].sort());
    expect(ids).not.toContain(PANEL_A);
    expect(ids).not.toContain(PANEL_B);
    // terry: min(planned 150, issued 270) = 150; the rest were never issued, so 0 and no movement
    expect(order.closeOut!.rows).toContainEqual({ materialId: "mat-try-charcoal", consumed: 150 });
    const mine = (await ledgerRepo.list({ pageSize: Number.MAX_SAFE_INTEGER })).items.filter((m) => m.refId === ORDER);
    expect(mine.map((m) => m.skuId)).toEqual(["mat-try-charcoal"]);
    expect(await moveCount()).toBe(before + 1);
  });

  it("the same leaf directly and via a panel is summed into one row", async () => {
    await semi(PANEL_A, "Fixture panel A", [line("mat-try-charcoal", 0.25, "kg"), line("mat-els-25", 0.1, "m")]);
    await packBom([line("mat-try-charcoal", 0.55, "kg"), line(PANEL_A, 2, "pcs"), line("mat-els-25", 0.9, "m")]);
    detail();
    expect(await planned(TERRY)).toBe("315 kg"); // (0.55 + 2 x 0.25) x 300
    expect(await planned(ELASTIC)).toBe("330 m"); // (0.9 + 2 x 0.1) x 300
    expect(within(await table()).getAllByRole("cell", { name: TERRY })).toHaveLength(1);
    expect(await bodyRows()).toBe(2);
  });

  it("shrinkage on the panel line compounds onto its leaves", async () => {
    await semi(PANEL_A, "Fixture panel A", [line("mat-try-charcoal", 0.5, "kg", { shrinkagePct: 10 })]);
    await packBom([line(PANEL_A, 1, "pcs", { shrinkagePct: 20 })]);
    detail();
    expect(await planned(TERRY)).toBe("198 kg"); // 300 x 1.2 x 0.5 x 1.1
  });
});

/* ---------------- colour ---------------- */

describe("edge: coloured leaves follow the order's colour", () => {
  const coloured = async () => {
    await semi(PANEL_A, "Fixture panel A", [
      line("mat-try-charcoal", 0.5, "kg", { colourCode: "charcoal" }),
      line("mat-try-ember", 0.7, "kg", { colourCode: "ember" }),
      line("mat-lbl-care", 1, "pcs"),
    ]);
    await packBom([line(PANEL_A, 1, "pcs")]);
  };

  it("a charcoal order gets the charcoal leaf, not the ember one", async () => {
    await coloured();
    detail();
    expect(await planned(TERRY)).toBe("150 kg");
    expect(await planned(CARE)).toBe("300 pcs");
    expect(await table()).not.toHaveTextContent(TERRY_EMBER);
    expect(await bodyRows()).toBe(2);
  });

  it("the same pack on an ember order gets the ember leaf (also in closeOutOrder)", async () => {
    await coloured();
    await productionOrderRepo.update(ORDER, { colourCode: "ember" });
    detail();
    expect(await planned(TERRY_EMBER)).toBe("210 kg");
    expect(await table()).not.toHaveTextContent(TERRY);
    const r = await closeOutOrder(ORDER, used({ "mat-try-ember": 0, "mat-lbl-care": 0 }), aditi);
    if (!r.ok) throw new Error(r.error);
    expect(r.patch.closeOut!.rows.map((x) => x.materialId).sort()).toEqual(["mat-lbl-care", "mat-try-ember"]);
  });

  it("a broken branch for another colour does not block this order", async () => {
    await semi(PANEL_B, "Fixture print B"); // no list: a problem, but only on the ember line
    await packBom([line("mat-try-charcoal", 0.55, "kg"), line(PANEL_B, 1, "pcs", { colourCode: "ember" })]);
    detail();
    expect(await planned(TERRY)).toBe("165 kg");
    expect(screen.queryByText(/has no materials list yet/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close out" })).toBeEnabled();
    expect((await closeOutOrder(ORDER, used({ "mat-try-charcoal": 165 }), aditi)).ok).toBe(true);
  });
});

/* ---------------- quantities scale with received good ---------------- */

describe("edge: leaf quantities scale with received good pieces", () => {
  it.each([
    [120, "60 kg", "2.4 kg", "240 pcs", "108 m"],
    [1, "0.5 kg", "0.02 kg", "2 pcs", "0.9 m"],
  ])("received %i -> terry %s, ink %s, care %s, elastic %s", async (received, terry, inkQty, care, elastic) => {
    await twoLevel();
    await setReceived(received);
    detail();
    expect(await screen.findByText(/passed final inspection/)).toHaveTextContent(`Received good: ${received}`);
    expect(await planned(TERRY)).toBe(terry);
    expect(await planned(INK_NAME)).toBe(inkQty);
    expect(await planned(CARE)).toBe(care);
    expect(await planned(ELASTIC)).toBe(elastic);
  });

  it("received 0: leaves plan 0 and closeOutOrder refuses for no good garments, not for the BOM", async () => {
    await twoLevel();
    await setReceived(0);
    detail();
    expect(await planned(TERRY)).toBe("0 kg");
    expect(screen.queryByText(/materials list/)).not.toBeInTheDocument();
    const r = await closeOutOrder(ORDER, [], aditi);
    if (r.ok) throw new Error("expected a refusal");
    expect(r.error).toMatch(/No good garments have been received/);
  });
});

/* ---------------- AC 2: explode problems ---------------- */

const chain = async (depth: number) => {
  // S1 -> S2 -> ... -> S<depth> -> care label leaf
  for (let i = depth; i >= 1; i--) {
    const child = i === depth ? line("mat-lbl-care", 1, "pcs") : line(`mat-e1613-s${i + 1}`, 1, "pcs");
    await semi(`mat-e1613-s${i}`, `Fixture level ${i}`, [child]);
  }
  await packBom([line("mat-e1613-s1", 1, "pcs"), line("mat-try-charcoal", 0.55, "kg")]);
};

const PROBLEMS: Array<[string, () => Promise<void>, RegExp]> = [
  ["semi-finished with no list", async () => {
    await semi(PANEL_A, "Fixture panel A");
    await packBom([line(PANEL_A, 1, "pcs"), line("mat-try-charcoal", 0.55, "kg")]);
  }, /Fixture panel A has no materials list yet\./],
  ["semi-finished with an empty list", async () => {
    await semi(PANEL_A, "Fixture panel A", []);
    await packBom([line(PANEL_A, 1, "pcs")]);
  }, /Fixture panel A has no materials list yet\./],
  ["nested semi-finished with no list", async () => {
    await semi(PANEL_B, "Fixture print B");
    await semi(PANEL_A, "Fixture panel A", [line("mat-try-charcoal", 0.5, "kg"), line(PANEL_B, 1, "pcs")]);
    await packBom([line(PANEL_A, 1, "pcs")]);
  }, /Fixture print B has no materials list yet\./],
  ["a cycle A -> B -> A", async () => {
    await semi(PANEL_A, "Fixture panel A", [line(PANEL_B, 1, "pcs")]);
    await semi(PANEL_B, "Fixture print B", [line(PANEL_A, 1, "pcs")]);
    await packBom([line(PANEL_A, 1, "pcs")]);
  }, /is made from itself/],
  ["a list more than 6 levels deep", () => chain(6), /more than 6 levels deep/],
  ["a non-semi-finished material with its own list", async () => {
    await materialRepo.createWithId(INK, { kind: "trim", code: "INK-1613", name: INK_NAME, uom: "kg", bom: [line("mat-lbl-care", 1, "pcs")] });
    await packBom([line(INK, 0.01, "kg"), line("mat-try-charcoal", 0.55, "kg")]);
  }, /Only semi-finished items have their own materials list\./],
];

describe("edge: an explode problem shows, disables Close out and refuses closeOutOrder (AC 2 + guard)", () => {
  it.each(PROBLEMS)("%s: FieldError and a disabled Close out", async (_, arrange, message) => {
    await arrange();
    detail();
    const err = await screen.findByText(message);
    expect(err).toHaveAttribute("data-slot", "field-error");
    expect(err).toHaveAttribute("role", "alert");
    expect(screen.getByRole("button", { name: "Close out" })).toBeDisabled();
  });

  it.each(PROBLEMS)("%s: closeOutOrder refuses, no ledger movement, status unchanged", async (_, arrange, message) => {
    await arrange();
    const before = await moveCount();
    const r = await closeOutOrder(ORDER, [], aditi);
    if (r.ok) throw new Error("expected a refusal");
    expect(r.error).toMatch(message);
    expect(await moveCount()).toBe(before);
    const order = (await productionOrderRepo.get(ORDER))!;
    expect(order.status).toBe("in-production");
    expect(order.closeOut).toBeUndefined();
  });

  it("depth boundary: 5 nested semi-finished items (leaf at level 6) are fine", async () => {
    await chain(5);
    detail();
    expect(await planned(CARE)).toBe("300 pcs");
    expect(await planned(TERRY)).toBe("165 kg");
    expect(screen.queryByText(/levels deep/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close out" })).toBeEnabled();
    expect((await closeOutOrder(ORDER, used({ "mat-lbl-care": 0, "mat-try-charcoal": 165 }), aditi)).ok).toBe(true);
  });

  it("the problem is the first one only, shown once", async () => {
    await semi(PANEL_A, "Fixture panel A");
    await semi(PANEL_B, "Fixture print B");
    await packBom([line(PANEL_A, 1, "pcs"), line(PANEL_B, 1, "pcs")]);
    detail();
    expect(await screen.findByText(/Fixture panel A has no materials list yet/)).toBeInTheDocument();
    expect(screen.queryByText(/Fixture print B has no materials list yet/)).not.toBeInTheDocument();
  });

  it("an unknown material id is not an explode problem: it stays a raw row and does not block close-out", async () => {
    await packBom([line("mat-e1613-missing", 1, "pcs"), line("mat-try-charcoal", 0.55, "kg")]);
    detail();
    expect(await planned("A material that is no longer listed")).toBe("300 pcs");
    expect(screen.getByRole("button", { name: "Close out" })).toBeEnabled();
  });
});

/* ---------------- AC 3: flat BOM unchanged ---------------- */

describe("edge: a flat BOM is unchanged", () => {
  it("seed pack: the same 4 rows and quantities, even with an unrelated semi-finished item in the masters", async () => {
    await twoLevel(); // creates panels, then put the seed-like flat list back
    await packBom([
      line("mat-try-charcoal", 0.55, "kg"),
      line("mat-els-25", 0.9, "m"),
      line("mat-drw-cot-140", 1, "pcs"),
      line("mat-lbl-care", 1, "pcs"),
    ]);
    detail();
    expect(await planned(TERRY)).toBe("165 kg");
    expect(await planned(ELASTIC)).toBe("270 m");
    expect(await planned(CORD)).toBe("300 pcs");
    expect(await planned(CARE)).toBe("300 pcs");
    expect(await bodyRows()).toBe(4);
    expect(screen.getByRole("button", { name: "Close out" })).toBeEnabled();
  });

  it("untouched seed: 4 rows, closeOutOrder saves 4 rows", async () => {
    detail();
    expect(await planned(TERRY)).toBe("165 kg");
    expect(await bodyRows()).toBe(4);
    const r = await closeOutOrder(ORDER, used({ "mat-try-charcoal": 165, "mat-els-25": 0, "mat-drw-cot-140": 300, "mat-lbl-care": 0 }), aditi);
    if (!r.ok) throw new Error(r.error);
    expect(r.patch.closeOut!.rows).toHaveLength(4);
  });
});
