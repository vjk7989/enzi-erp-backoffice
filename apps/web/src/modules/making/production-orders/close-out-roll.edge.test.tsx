// E34.6 edges: close-out per roll on screen (R8-R10, ADR-252, ADR-258). Every figure is worked out by hand.
import { configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { issueMovements } from "@enzi/domain/procurement/work-order";
import { balances, stateChange } from "@enzi/domain/stock/ledger";
import { poRepo } from "@/src/modules/buying/purchase-orders/data";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";

import { techPackRepo } from "../tech-packs/data";
import { closeOutOrder, productionOrderRepo } from "./data";
import { ProductionOrderDetail } from "./detail";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams("") }));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30000 });

const ORDER = "prd-000003"; // charcoal, 300 good pieces received
const PO = "po-in-000225";
const OTHER_PO = "po-in-000224"; // the same factory
const ID = "mat-try-charcoal"; // 470 kg loose at the factory in the seed
const NAME = "French terry 280 gsm";
const TERRY = `${NAME} · Charcoal`;
const CORD = "Cotton drawcord 140 cm · Sage";
const AT = "2026-12-13T10:00:00.000Z";
const aditi = { user: { id: "usr-aditi", name: "Aditi Rao", role: "sourcing" as const }, at: AT };

beforeEach(() => {
  localStorage.clear();
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});

type Line = { materialId: string; qty: number; lotId?: string };
const roll = (lotId: string, qty: number): Line => ({ materialId: ID, qty, lotId });

/** Puts a roll in the warehouse, ready to issue. */
async function receive(lotId: string, qty: number) {
  const move = { skuId: ID, locationId: "loc-bhiwandi", lotId, ownerId: "co-in", from: "held" as const, to: "ready" as const, qty, at: AT, by: "t", refId: "t" };
  await ledgerRepo.append([{ ...stateChange(move)[1], state: "held", kind: "opening" }]);
  await ledgerRepo.append(stateChange(move));
}
/** Moves the lines to the factory, as the issue dialog does since E34.5. */
const send = async (poId: string, lines: Line[]) => ledgerRepo.append(issueMovements((await poRepo.get(poId))!, lines, "loc-bhiwandi", "loc-kavya", "t", AT));
/** What the purchase order says was issued to this production order. */
const issued = (lines: Line[]) => poRepo.update(PO, { issues: [{ id: "iss-edge", lines, by: "t", at: AT }] });
/** The order needs only the fabric, `perPiece` of it. */
const fabricOnly = async (perPiece: number) =>
  techPackRepo.update((await productionOrderRepo.get(ORDER))!.techPackId, { bom: [{ materialId: ID, qtyPerGarment: perPiece, uom: "kg" }] });

/** The worked example: rolls of 250 and 150 issued, 1.30 per piece. */
async function twoRolls() {
  await fabricOnly(1.3);
  const lines = [roll("R-1", 250), roll("R-2", 150)];
  await receive("R-1", 250);
  await receive("R-2", 150);
  await send(PO, lines);
  await issued(lines);
}

const moves = async () => (await ledgerRepo.list({ pageSize: Number.MAX_SAFE_INTEGER })).items;
/** Ready fabric at the factory by roll; "" is loose. */
const atFactory = async () =>
  Object.fromEntries(balances(await moves(), { skuId: ID, state: "ready", locationId: "loc-kavya", ownerId: "co-in" }).filter((b) => b.qty !== 0).map((b) => [b.lotId ?? "", b.qty]));
const order = async () => (await productionOrderRepo.get(ORDER))!;

const open = async (userId = "usr-aditi") => {
  const view = renderAs(<ProductionOrderDetail id={ORDER} />, userId);
  const t = await screen.findByRole("table", { name: "Consumption against plan" });
  await within(t).findAllByRole("cell", { name: TERRY });
  return view;
};
const box = (name: string) => screen.getByRole("textbox", { name });
const enter = (what: string, used: string, wasted: string) => {
  fireEvent.change(box(`Used ${TERRY}${what}`), { target: { value: used } });
  fireEvent.change(box(`Wasted ${TERRY}${what}`), { target: { value: wasted } });
};
const tableText = (name: string) =>
  within(screen.getByRole("table", { name }))
    .getAllByRole("row")
    .slice(1)
    .map((r) => within(r).getAllByRole("cell").map((c) => c.textContent?.trim() ?? ""));
const plan = () => tableText("Consumption against plan");
const headers = (name: string) => within(screen.getByRole("table", { name })).getAllByRole("columnheader").map((h) => h.textContent?.trim());
const section = () => screen.getByRole("region", { name: "Close-out" });
const clickClose = () => fireEvent.click(screen.getByRole("button", { name: "Close out" }));
const saved = () => screen.findByRole("table", { name: "Saved close-out" });

describe("edge: the worked example (AC 1)", () => {
  it("fills in from plan, works out left, per piece and waste, and stores and moves 245 and 145", async () => {
    await twoRolls();
    await open();
    expect(["R-1", "R-2"].map((r) => ["Used", "Wasted"].map((w) => (box(`${w} ${TERRY}, roll ${r}`) as HTMLInputElement).value))).toEqual([["250", "0"], ["140", "0"]]);
    enter(", roll R-1", "240", "5");
    enter(", roll R-2", "142", "3");
    // material, roll, planned, issued, there, used box, wasted box, left, variance
    expect(plan()).toEqual([
      [TERRY, "R-1", "390 kg", "400 kg", "250 kg", "", "", "5 kg", "0%"],
      [TERRY, "R-2", "", "", "150 kg", "", "", "5 kg", ""],
    ]);
    expect(section()).toHaveTextContent(`${TERRY}: 1.273 kg per piece, tech pack 1.300 · waste 2.1%`);
    clickClose();
    await saved();
    expect((await order()).closeOut).toMatchObject({ pieces: 300, rows: [{ materialId: ID, lotId: "R-1", consumed: 245, wasted: 5 }, { materialId: ID, lotId: "R-2", consumed: 145, wasted: 3 }] });
    expect((await moves()).filter((m) => m.refId === ORDER).map((m) => [m.lotId, m.qty])).toEqual([["R-1", -245], ["R-2", -145]]);
    expect(await atFactory()).toEqual({ "": 470, "R-1": 5, "R-2": 5 });
    expect(headers("Saved close-out")).toEqual(["Material", "Roll", "Used", "Wasted"]);
    expect(tableText("Saved close-out")).toEqual([[TERRY, "R-1", "240 kg", "5 kg"], [TERRY, "R-2", "142 kg", "3 kg"]]);
    expect(section()).toHaveTextContent("1.273 kg per piece · waste 2.1%");
  });
});

describe("edge: rolls, loose and shared stock (R8, ADR-258)", () => {
  it("a roll and a loose row: the roll fills first, each row has its own left, and both are stored", async () => {
    await fabricOnly(1); // 300 planned, 350 issued
    await receive("R-1", 250);
    await send(PO, [roll("R-1", 250)]);
    await issued([roll("R-1", 250), { materialId: ID, qty: 100 }]);
    await open();
    expect(box(`Used ${TERRY}, roll R-1`)).toHaveValue("250");
    expect(box(`Used ${TERRY}, loose`)).toHaveValue("50");
    enter(", loose", "40", "5");
    // 295 of 300 = -1.7%; used 290 / 300 = 0.967; waste 5 / 295 = 1.7%
    expect(plan()).toEqual([
      [TERRY, "R-1", "300 kg", "350 kg", "250 kg", "", "", "0 kg", "-1.7%"],
      [TERRY, "Loose", "", "", "100 kg", "", "", "55 kg", ""],
    ]);
    expect(section()).toHaveTextContent("0.967 kg per piece, tech pack 1.000 · waste 1.7%");
    clickClose();
    await saved();
    expect((await order()).closeOut?.rows).toEqual([{ materialId: ID, lotId: "R-1", consumed: 250, wasted: 0 }, { materialId: ID, consumed: 45, wasted: 5 }]);
    expect(await atFactory()).toEqual({ "": 425 });
    expect(tableText("Saved close-out")).toEqual([[TERRY, "R-1", "250 kg", "0 kg"], [TERRY, "Loose", "40 kg", "5 kg"]]);
  });

  it("fabric issued by roll before E34.5 is one loose row, and closes from the loose stock", async () => {
    await fabricOnly(0.55); // 165 planned
    await issued([roll("R-0", 270)]); // the roll number never reached the factory
    await open();
    expect(plan()).toEqual([[TERRY, "165 kg", "270 kg", "", "", "105 kg", "0%"]]);
    enter("", "163", "2");
    expect(plan()[0]![5]).toBe("105 kg");
    clickClose();
    await saved();
    expect((await order()).closeOut?.rows).toEqual([{ materialId: ID, consumed: 165, wasted: 2 }]);
    expect(await atFactory()).toEqual({ "": 305 });
  });

  it("of a roll shared with another order only this order's 100 is there; 101 is refused, 100 closes", async () => {
    await fabricOnly(1.3);
    await receive("R-1", 250);
    await send(PO, [roll("R-1", 100)]);
    await send(OTHER_PO, [roll("R-1", 150)]);
    await issued([roll("R-1", 100)]);
    await open();
    expect(plan()).toEqual([[TERRY, "R-1", "390 kg", "100 kg", "100 kg", "", "", "0 kg", "-74.4%"]]); // (100 - 390) / 390
    enter(", roll R-1", "98", "3");
    clickClose();
    expect(await screen.findByRole("alert")).toHaveTextContent(`${NAME}, roll R-1: 101 consumed is more than the 100 at the factory.`);
    enter(", roll R-1", "98", "2");
    clickClose();
    await saved();
    expect(await atFactory()).toEqual({ "": 470, "R-1": 150 });
  });
});

describe("edge: what can be typed (AC 3, 4)", () => {
  it("one over the roll is refused by name, writes nothing and keeps every box; the full roll then closes", async () => {
    await twoRolls();
    const before = (await moves()).length;
    await open();
    enter(", roll R-1", "240", "5");
    enter(", roll R-2", "148", "3");
    clickClose();
    expect(await screen.findByRole("alert")).toHaveTextContent(`${NAME}, roll R-2: 151 consumed is more than the 150 at the factory.`);
    expect(["R-1", "R-2"].map((r) => ["Used", "Wasted"].map((w) => (box(`${w} ${TERRY}, roll ${r}`) as HTMLInputElement).value))).toEqual([["240", "5"], ["148", "3"]]);
    expect((await moves()).length).toBe(before);
    expect((await order()).status).toBe("in-production");
    enter(", roll R-2", "147", "3");
    clickClose();
    await saved();
    expect(await atFactory()).toEqual({ "": 470, "R-1": 5 });
  });

  const BAD: [string, string, string, string][] = [
    // why, used, wasted, left of 150
    ["used is negative", "-5", "0", "155 kg"],
    ["used is negative, hidden by the waste", "-5", "10", "145 kg"],
    ["used is empty", "", "0", "—"],
    ["used is text", "abc", "0", "—"],
    ["wasted is negative", "100", "-1", "51 kg"],
    ["wasted is empty", "100", " ", "—"],
    ["wasted is text", "100", "3 kg", "—"],
  ];
  it.each(BAD)("%s: refused, nothing written, the boxes keep it", async (_why, used, wasted, left) => {
    await twoRolls();
    const before = (await moves()).length;
    await open();
    enter(", roll R-2", used, wasted);
    expect(plan()[1]![7]).toBe(left);
    clickClose();
    expect(await screen.findByRole("alert")).not.toBeEmptyDOMElement();
    expect(box(`Used ${TERRY}, roll R-2`)).toHaveValue(used);
    expect(box(`Wasted ${TERRY}, roll R-2`)).toHaveValue(wasted);
    expect(section()).not.toHaveTextContent("NaN");
    expect((await moves()).length).toBe(before);
    expect(await order()).toMatchObject({ status: "in-production" });
    expect((await order()).closeOut).toBeUndefined();
  });

  it.each([BAD[0]!, BAD[2]!, BAD[6]!])("%s: the refusal names the roll (AC 4)", async (_why, used, wasted) => {
    await twoRolls();
    await open();
    enter(", roll R-2", used, wasted);
    clickClose();
    expect(await screen.findByRole("alert")).toHaveTextContent("roll R-2");
  });

  it("decimals: 240.125 + 4.875 and 0.1 + 0.2 are stored to three decimals", async () => {
    await twoRolls();
    await open();
    enter(", roll R-1", "240.125", "4.875");
    enter(", roll R-2", "0.1", "0.2");
    expect(plan().map((r) => r[7])).toEqual(["5 kg", "149.7 kg"]);
    expect(section()).toHaveTextContent("0.801 kg per piece, tech pack 1.300 · waste 2.1%"); // 240.225 / 300; 5.075 / 245.3
    clickClose();
    await saved();
    expect((await order()).closeOut?.rows).toEqual([{ materialId: ID, lotId: "R-1", consumed: 245, wasted: 4.875 }, { materialId: ID, lotId: "R-2", consumed: 0.3, wasted: 0.2 }]);
    expect(await atFactory()).toEqual({ "": 470, "R-1": 5, "R-2": 149.7 });
  });

  it("left is never a box, also when it goes below zero", async () => {
    await twoRolls();
    await open();
    enter(", roll R-2", "160", "0");
    expect(plan()[1]![7]).toBe("−10 kg");
    expect(within(section()).getAllByRole("textbox").map((b) => b.getAttribute("aria-label"))).toEqual(
      ["R-1", "R-2"].flatMap((r) => [`Used ${TERRY}, roll ${r}`, `Wasted ${TERRY}, roll ${r}`]),
    );
  });
});

describe("edge: orders without rolls, the factory's material, no pieces (AC 2)", () => {
  it("without rolls: one row per material and one column more than before, waste 0", async () => {
    await open();
    expect(headers("Consumption against plan")).toEqual(["Material", "Planned", "Issued", "Used", "Wasted", "Left", "Variance"]);
    expect(plan()).toHaveLength(4);
    expect(plan()[0]).toEqual([TERRY, "165 kg", "270 kg", "", "", "105 kg", "0%"]);
    expect(box(`Used ${TERRY}`)).toHaveValue("165");
    for (const b of screen.getAllByRole("textbox", { name: /^Wasted / })) expect(b).toHaveValue("0");
  });

  it("the factory's own fabric has no boxes and no per-piece line, and is not stored", async () => {
    await productionOrderRepo.update(ORDER, { fabricBy: "factory" });
    await open();
    expect(plan()[0]).toEqual([TERRY, "165 kg", "factory", "factory", "—", "—", "0%"]);
    expect(screen.queryByRole("textbox", { name: new RegExp(TERRY) })).toBeNull();
    expect(section()).not.toHaveTextContent(`${TERRY}:`);
    expect(section()).toHaveTextContent(`${CORD}: 1.000 pcs per piece, tech pack 1.000 · waste 0%`);
    clickClose();
    await saved();
    expect((await order()).closeOut?.rows.map((r) => r.materialId)).toEqual(["mat-els-25", "mat-drw-cot-140", "mat-lbl-care"]);
    expect(await atFactory()).toEqual({ "": 470 });
  });

  it("no good pieces received: no per-piece line, and closing says why", async () => {
    await twoRolls();
    const po = (await poRepo.get(PO))!;
    await poRepo.update(PO, { lines: po.lines.map((l) => ({ ...l, receivedQty: 0 })) });
    await open();
    expect(plan().map((r) => [r[2], r[7]])).toEqual([["0 kg", "250 kg"], ["", "150 kg"]]);
    expect(section()).not.toHaveTextContent(/per piece|NaN|Infinity/);
    clickClose();
    expect(await screen.findByRole("alert")).toHaveTextContent("No good garments have been received yet");
    expect((await order()).status).toBe("in-production");
  });
});

describe("edge: closing once, and closed orders", () => {
  it("a double click closes once", async () => {
    await twoRolls();
    await open();
    clickClose();
    clickClose();
    await saved();
    expect(screen.queryByRole("alert")).toBeNull();
    expect((await moves()).filter((m) => m.refId === ORDER).map((m) => [m.lotId, m.qty])).toEqual([["R-1", -250], ["R-2", -140]]);
  });

  it("closed in another tab meanwhile: this tab writes nothing and shows the other tab's rows", async () => {
    await twoRolls();
    await open();
    enter(", roll R-1", "100", "0");
    const other = [{ materialId: ID, lotId: "R-1", consumed: 200, wasted: 1 }, { materialId: ID, lotId: "R-2", consumed: 0, wasted: 0 }];
    expect((await closeOutOrder(ORDER, other, aditi)).ok).toBe(true);
    clickClose();
    await saved();
    expect(tableText("Saved close-out")).toEqual([[TERRY, "R-1", "199 kg", "1 kg"], [TERRY, "R-2", "0 kg", "0 kg"]]);
    expect((await order()).closeOut?.rows).toEqual(other);
    expect(await atFactory()).toEqual({ "": 470, "R-1": 50, "R-2": 150 });
  });

  it("an older closed order has no roll or waste column and no per-piece line", async () => {
    renderAs(<ProductionOrderDetail id="prd-000004" />, "usr-anil");
    await saved();
    await waitFor(() => expect(tableText("Saved close-out").map((r) => r[1])).toEqual(["92 kg", "410 pcs"]));
    expect(headers("Saved close-out")).toEqual(["Material", "Used"]);
    expect(section()).not.toHaveTextContent(/per piece|waste|NaN/i);
  });

  it.each(["usr-anil", "usr-meera"])("%s sees the figures by roll without boxes or button", async (userId) => {
    await twoRolls();
    await open(userId);
    expect(plan()).toEqual([
      [TERRY, "R-1", "390 kg", "400 kg", "250 kg", "250 kg", "0 kg", "0 kg", "0%"],
      [TERRY, "R-2", "", "", "150 kg", "140 kg", "0 kg", "10 kg", ""],
    ]);
    expect(section()).toHaveTextContent("1.300 kg per piece, tech pack 1.300 · waste 0%");
    expect(within(section()).queryByRole("textbox")).toBeNull();
    expect(within(section()).queryByRole("button", { name: "Close out" })).toBeNull();
  });
});
