// S5.15 screen edges: close-out table, Close out action, saved close-out, inspections panel (ADR-047).
import { configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { MovementSchema, balances } from "@enzi/domain/stock/ledger";
import type { Ctx } from "@enzi/domain/procurement/requisition";
import users from "@/src/data/seed/users.json";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";

import { InspectionsForOrder } from "../inspections/for-order";
import { closeOutOrder, productionOrderRepo } from "./data";
import { ProductionOrderDetail } from "./detail";

const toast = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams("") }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast }));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

beforeEach(() => {
  localStorage.clear();
  toast.mockClear();
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});

const aditi: Ctx = { user: { id: "usr-aditi", name: "Aditi Rao", role: "sourcing" }, at: "2026-12-13T10:00:00.000Z" };
const meera: Ctx = { user: { id: "usr-meera", name: "Meera Iyer", role: "qc" }, at: "2026-12-13T10:00:00.000Z" };
const ROLES = users.map((u) => [u.id, u.role] as const);
const MANAGERS = new Set(["founder", "sourcing"]);
const PLANNERS = new Set(["qc", "sourcing", "founder"]);

const TERRY = "French terry 280 gsm · Charcoal";
const ELASTIC = "Elastic band 25 mm";
const CORD = "Cotton drawcord 140 cm · Sage";
const CARE = "Printed care label";

/** What the screen sends for prd-000003 when nothing is typed: planned, capped at what was issued. `terry` is the typed figure. */
const rows3 = (terry = 165) => [
  { materialId: "mat-try-charcoal", consumed: terry },
  { materialId: "mat-els-25", consumed: 0 },
  { materialId: "mat-drw-cot-140", consumed: 300 },
  { materialId: "mat-lbl-care", consumed: 0 },
];

const detail = (id: string, userId = "usr-aditi") => renderAs(<ProductionOrderDetail id={id} />, userId);
const table = () => screen.findByRole("table", { name: "Consumption against plan" });
const cells = async (label: string) => {
  const t = await table();
  const tr = within(t).getByRole("cell", { name: label }).closest("tr")!;
  return within(tr)
    .getAllByRole("cell")
    .map((c) => c.textContent?.trim() ?? "");
};
const allMoves = async () => (await ledgerRepo.list({ pageSize: Number.MAX_SAFE_INTEGER })).items;
const moveCount = async () => (await ledgerRepo.list({ pageSize: Number.MAX_SAFE_INTEGER })).total;
const onHand = async (skuId: string) =>
  balances(await allMoves(), { state: "ready", locationId: "loc-kavya", ownerId: "co-in" })
    .filter((b) => b.skuId === skuId)
    .reduce((s, b) => s + b.qty, 0);
const type = (label: string, value: string) => fireEvent.change(screen.getByRole("textbox", { name: `Used ${label}` }), { target: { value } });
const clickClose = () => fireEvent.click(screen.getByRole("button", { name: "Close out" }));

/* ---------------- AC 1: the table ---------------- */

describe("edge: close-out table (AC 1)", () => {
  it("prd-000003: planned = BOM x received good, issued, default consumed, leftover, variance per material", async () => {
    detail("prd-000003");
    // [material, planned, issued, used, wasted, left, variance]; the used and wasted boxes are left out
    expect((await cells(TERRY)).filter((_, i) => i !== 3 && i !== 4)).toEqual([TERRY, "165 kg", "270 kg", "105 kg", "0%"]);
    expect(screen.getByRole("textbox", { name: `Used ${TERRY}` })).toHaveValue("165");
    expect((await cells(ELASTIC)).filter((_, i) => i !== 3 && i !== 4)).toEqual([ELASTIC, "270 m", "0 m", "0 m", "-100%"]);
    expect((await cells(CORD)).filter((_, i) => i !== 3 && i !== 4)).toEqual([CORD, "300 pcs", "600 pcs", "300 pcs", "0%"]);
    expect((await cells(CARE)).filter((_, i) => i !== 3 && i !== 4)).toEqual([CARE, "300 pcs", "0 pcs", "0 pcs", "-100%"]);
    expect(screen.getByText(/passed final inspection/)).toHaveTextContent("Received good: 300 · passed final inspection: 600");
  });

  it("typing a consumed amount updates leftover and rounds variance % to one decimal", async () => {
    detail("prd-000003");
    await table();
    type(TERRY, "166");
    await waitFor(async () => expect((await cells(TERRY))[5]).toBe("104 kg"));
    expect((await cells(TERRY))[6]).toBe("0.6%");
    type(TERRY, "170");
    await waitFor(async () => expect((await cells(TERRY))[6]).toBe("3%"));
    type(TERRY, "164.95"); // -0.0303 % rounds to 0, never "-0%"
    await waitFor(async () => expect((await cells(TERRY))[6]).toBe("0%"));
  });

  it("colour-specific BOM: prd-000001 (ember) lists only the ember fabric and the shared care label", async () => {
    detail("prd-000001");
    const t = await table();
    expect(within(t).getByRole("cell", { name: "Single jersey 180 gsm · Ember" })).toBeInTheDocument();
    expect(within(t).getByRole("cell", { name: CARE })).toBeInTheDocument();
    expect(within(t).queryByRole("cell", { name: "Single jersey 180 gsm · Bone" })).toBeNull();
    expect(within(t).queryByRole("cell", { name: "Single jersey 180 gsm · Charcoal" })).toBeNull();
    expect(within(t).getAllByRole("row")).toHaveLength(3); // header + 2
  });

  it("factory-bought fabric shows 'factory', has no input and is never drawn from ENZI stock", async () => {
    await productionOrderRepo.update("prd-000003", { fabricBy: "factory" });
    detail("prd-000003");
    const row = await cells(TERRY);
    expect(row[2]).toBe("factory");
    expect(row[3]).toBe("factory");
    expect(row[5]).toBe("—");
    expect(screen.queryByRole("textbox", { name: `Used ${TERRY}` })).toBeNull();
    expect(screen.getByRole("textbox", { name: `Used ${CORD}` })).toBeInTheDocument();

    const terryBefore = await onHand("mat-try-charcoal");
    const before = await moveCount();
    expect((await closeOutOrder("prd-000003", rows3(999), aditi)).ok).toBe(false); // a row for the factory's fabric is refused
    expect(await moveCount()).toBe(before);
    const r = await closeOutOrder("prd-000003", rows3().slice(1), aditi);
    expect(r.ok).toBe(true);
    const mine = (await allMoves()).filter((m) => m.refId === "prd-000003");
    expect(mine.map((m) => m.skuId)).toEqual(["mat-drw-cot-140"]);
    expect(await onHand("mat-try-charcoal")).toBe(terryBefore);
  });

  it("an order not in production (planned) shows no close-out and the action refuses", async () => {
    await productionOrderRepo.update("prd-000003", { status: "planned" });
    detail("prd-000003");
    await screen.findByRole("heading", { name: "PRD-000003" });
    expect(screen.queryByRole("table", { name: "Consumption against plan" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Close out" })).toBeNull();
    const before = await moveCount();
    const r = await closeOutOrder("prd-000003", rows3(), aditi);
    expect(r.ok).toBe(false);
    expect(await moveCount()).toBe(before);
    expect((await productionOrderRepo.get("prd-000003"))?.status).toBe("planned");
  });
});

/* ---------------- AC 2/3: roles ---------------- */

describe("edge: who sees Close out, inputs and Plan inspection (AC 2, 3)", () => {
  it.each(ROLES)("%s (%s)", async (userId, role) => {
    detail("prd-000003", userId);
    await table();
    await screen.findByRole("link", { name: "INS-000003" });
    const manage = MANAGERS.has(role);
    expect(screen.queryByRole("button", { name: "Close out" }) !== null).toBe(manage);
    expect(screen.queryAllByRole("textbox", { name: /^(Used|Wasted) / }).length > 0).toBe(manage);
    expect(screen.queryByRole("link", { name: "Plan inspection" }) !== null).toBe(PLANNERS.has(role));
    if (!manage) expect((await cells(TERRY))[3]).toBe("165 kg");
  });

  it("qc can plan an inspection but the close-out itself refuses a qc user and writes nothing", async () => {
    const before = await moveCount();
    const r = await closeOutOrder("prd-000003", rows3(), meera);
    expect(r.ok).toBe(false);
    expect(await moveCount()).toBe(before);
    expect((await productionOrderRepo.get("prd-000003"))?.status).toBe("in-production");
  });
});

/* ---------------- AC 2: closing ---------------- */

describe("edge: Close out (AC 2)", () => {
  it("closes prd-000003: ledger consumption at the factory, then the order closed with closeOut", async () => {
    const terry = await onHand("mat-try-charcoal");
    const cord = await onHand("mat-drw-cot-140");
    const before = await moveCount();
    detail("prd-000003");
    await table();
    type(TERRY, "170");
    clickClose();
    await screen.findByRole("table", { name: "Saved close-out" });
    expect(toast).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/Closed by Aditi Rao/)).toBeInTheDocument();

    const order = (await productionOrderRepo.get("prd-000003"))!;
    expect(order.status).toBe("closed");
    expect(order.closeOut?.rows).toEqual(
      expect.arrayContaining([
        { materialId: "mat-try-charcoal", consumed: 170, wasted: 0 },
        { materialId: "mat-drw-cot-140", consumed: 300, wasted: 0 },
        { materialId: "mat-els-25", consumed: 0, wasted: 0 },
        { materialId: "mat-lbl-care", consumed: 0, wasted: 0 },
      ]),
    );
    expect(order.closeOut?.rows).toHaveLength(4);

    const mine = (await allMoves()).filter((m) => m.refId === "prd-000003");
    expect(await moveCount()).toBe(before + 2); // zero rows recorded but no movement
    expect(mine.map((m) => m.skuId).sort()).toEqual(["mat-drw-cot-140", "mat-try-charcoal"]);
    for (const m of mine) {
      expect(MovementSchema.safeParse(m).success).toBe(true);
      expect(m).toMatchObject({ kind: "consumption", state: "ready", locationId: "loc-kavya", ownerId: "co-in", refType: "production-order", refId: "prd-000003" });
      expect(m.qty).toBeLessThan(0);
    }
    expect(await onHand("mat-try-charcoal")).toBe(terry - 170);
    expect(await onHand("mat-drw-cot-140")).toBe(cord - 300);
  });

  it("consuming exactly what is on hand at the factory is allowed (boundary)", async () => {
    const terry = await onHand("mat-try-charcoal");
    const r = await closeOutOrder("prd-000003", rows3(terry), aditi);
    expect(r.ok).toBe(true);
    expect(await onHand("mat-try-charcoal")).toBe(0);
  });

  it.each([
    ["more than on hand", TERRY, "470.001"],
    ["on hand is zero", ELASTIC, "1"],
    ["negative", CORD, "-5"],
    ["blank", CORD, ""],
    ["not a number", CORD, "abc"],
  ])("refuses when consumed is %s: message, nothing written", async (_why, label, value) => {
    const before = await moveCount();
    detail("prd-000003");
    await table();
    type(label, value);
    clickClose();
    expect(await screen.findByRole("alert")).not.toBeEmptyDOMElement();
    expect(toast).not.toHaveBeenCalled();
    expect(await moveCount()).toBe(before);
    const order = (await productionOrderRepo.get("prd-000003"))!;
    expect(order.status).toBe("in-production");
    expect(order.closeOut).toBeUndefined();
    expect(screen.getByRole("button", { name: "Close out" })).toBeInTheDocument();
  });

  it("prd-000002 (received 0) refuses with a message, ledger and order unchanged", async () => {
    const before = await moveCount();
    const r = await closeOutOrder("prd-000002", rows3(0).map((x) => ({ ...x, consumed: 0 })), aditi);
    expect(r.ok).toBe(false);
    expect(await moveCount()).toBe(before);
    expect((await productionOrderRepo.get("prd-000002"))?.status).toBe("in-production");
  });

  it("double click closes once, with one toast and no 'already closed' alert", async () => {
    const before = await moveCount();
    detail("prd-000003");
    await table();
    clickClose();
    clickClose();
    await screen.findByRole("table", { name: "Saved close-out" });
    expect(toast).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(await moveCount()).toBe(before + 2);
  });

  it("two concurrent closes with different amounts: exactly one wins, ledger written once", async () => {
    const before = await moveCount();
    const [a, b] = await Promise.all([
      closeOutOrder("prd-000003", rows3(160), aditi),
      closeOutOrder("prd-000003", rows3(170), aditi),
    ]);
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
    expect(await moveCount()).toBe(before + 2);
    expect((await allMoves()).filter((m) => m.refId === "prd-000003" && m.skuId === "mat-try-charcoal")).toHaveLength(1);
  });

  it("a stale second tab clicking Close out after another tab closed is refused and writes nothing", async () => {
    detail("prd-000003");
    await table();
    expect((await closeOutOrder("prd-000003", rows3(), aditi)).ok).toBe(true);
    const after = await moveCount();
    clickClose();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Close out" })).toBeNull());
    expect(toast).not.toHaveBeenCalled();
    expect(await moveCount()).toBe(after);
  });
});

/* ---------------- AC 2: closed orders ---------------- */

describe("edge: a closed order is read-only (AC 2)", () => {
  it.each(["usr-aditi", "usr-anil"])("prd-000004 as %s shows the saved close-out and 'Closed by Aditi Rao', no button or input", async (userId) => {
    detail("prd-000004", userId);
    const saved = await screen.findByRole("table", { name: "Saved close-out" });
    expect(screen.getByText(/Closed by Aditi Rao on/)).toBeInTheDocument();
    expect(within(saved).getByRole("cell", { name: "92 kg" })).toBeInTheDocument();
    expect(within(saved).getByRole("cell", { name: "410 pcs" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Close out" })).toBeNull();
    expect(screen.queryAllByRole("textbox", { name: /^(Used|Wasted) / })).toHaveLength(0);
  });

  it("closing prd-000004 again is refused and writes nothing", async () => {
    const before = await moveCount();
    const r = await closeOutOrder("prd-000004", [{ materialId: "mat-jer-ember", consumed: 0 }, { materialId: "mat-lbl-care", consumed: 0 }], aditi);
    expect(r.ok).toBe(false);
    expect(await moveCount()).toBe(before);
  });
});

/* ---------------- AC 3: inspections panel ---------------- */

describe("edge: inspections panel (AC 3)", () => {
  it("lists exactly the order's inspections, both rounds of the chain, newest first", async () => {
    detail("prd-000003");
    const t = await screen.findByRole("table", { name: "Inspections of this order" });
    const rows = within(t).getAllByRole("row").slice(1);
    expect(rows.map((r) => within(r).getByRole("link").textContent)).toEqual(["INS-000003", "INS-000002"]);
    expect(within(rows[0]!).getAllByRole("cell").map((c) => c.textContent)).toEqual(expect.arrayContaining(["Final", "2", "Passed"]));
    expect(within(rows[1]!).getAllByRole("cell").map((c) => c.textContent)).toEqual(expect.arrayContaining(["Final", "1", "Failed"]));
    for (const other of ["INS-000001", "INS-000004", "INS-000005", "INS-000006", "INS-000007"]) {
      expect(within(t).queryByRole("link", { name: other })).toBeNull();
    }
    expect(screen.getByRole("link", { name: "Plan inspection" })).toHaveAttribute("href", "/making/inspections/new?prd=prd-000003");
  });

  it("an order with no inspections shows the empty message, not an empty table", async () => {
    renderAs(<InspectionsForOrder orderId="prd-none" />, "usr-aditi");
    expect(await screen.findByText("No inspections have been planned for this order yet.")).toBeInTheDocument();
    expect(screen.queryByRole("table", { name: "Inspections of this order" })).toBeNull();
  });
});
