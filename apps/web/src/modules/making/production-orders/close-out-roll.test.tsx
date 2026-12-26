import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { issueMovements } from "@enzi/domain/procurement/work-order";
import { stateChange } from "@enzi/domain/stock/ledger";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { poRepo } from "../../buying/purchase-orders/data";
import { ledgerRepo } from "../../stock/ledger/data";
import { techPackRepo } from "../tech-packs/data";
import { productionOrderRepo } from "./data";
import { ProductionOrderDetail } from "./detail";

const TERRY = "French terry 280 gsm · Charcoal";
const ID = "mat-try-charcoal";
const AT = "2026-12-13T10:00:00.000Z";

/** The epic's worked example: 250 and 150 of two rolls issued, 1.30 per piece, 300 good pieces. */
async function twoRolls() {
  const order = (await productionOrderRepo.get("prd-000003"))!;
  await techPackRepo.update(order.techPackId, { bom: [{ materialId: ID, qtyPerGarment: 1.3, uom: "kg" }] });
  const po = (await poRepo.get(order.poId))!;
  const lines = [
    { materialId: ID, qty: 250, lotId: "R-1" },
    { materialId: ID, qty: 150, lotId: "R-2" },
  ];
  for (const l of lines) {
    const move = { skuId: ID, locationId: "loc-bhiwandi", lotId: l.lotId, ownerId: "co-in", from: "held" as const, to: "ready" as const, qty: l.qty, at: AT, by: "t", refId: "t" };
    await ledgerRepo.append([{ ...stateChange(move)[1], state: "held", kind: "opening" }]);
    await ledgerRepo.append(stateChange(move));
  }
  await ledgerRepo.append(issueMovements(po, lines, "loc-bhiwandi", "loc-kavya", "t", AT));
  await poRepo.update(po.id, { issues: [{ id: "iss-roll", lines, by: "t", at: AT }] });
}

const open = () => {
  localStorage.setItem(SESSION_KEY, "usr-aditi");
  return render(<ProductionOrderDetail id="prd-000003" />, { wrapper: AppProviders });
};
const box = (name: string) => screen.getByRole("textbox", { name });
const type = (name: string, value: string) => fireEvent.change(box(name), { target: { value } });
const table = () => screen.findByRole("table", { name: "Consumption against plan" });

beforeEach(() => {
  Element.prototype.scrollIntoView ??= () => {};
  localStorage.clear();
});

describe("close-out by roll", () => {
  it("shows the worked example and saves it by roll", async () => {
    await twoRolls();
    open();
    await screen.findByRole("textbox", { name: `Used ${TERRY}, roll R-1` });
    expect(box(`Used ${TERRY}, roll R-1`)).toHaveValue("250");
    expect(box(`Used ${TERRY}, roll R-2`)).toHaveValue("140");
    expect(box(`Wasted ${TERRY}, roll R-2`)).toHaveValue("0");
    for (const [roll, used, wasted] of [["R-1", "240", "5"], ["R-2", "142", "3"]]) {
      type(`Used ${TERRY}, roll ${roll}`, used!);
      type(`Wasted ${TERRY}, roll ${roll}`, wasted!);
    }
    const t = await table();
    expect(within(t).getAllByRole("row")).toHaveLength(3);
    expect(within(t).getAllByRole("cell", { name: "5 kg" })).toHaveLength(2); // left, both rolls
    expect(within(t).getByRole("cell", { name: "0%" })).toBeInTheDocument();
    expect(screen.getByText(/per piece/)).toHaveTextContent("1.273 kg per piece, tech pack 1.300 · waste 2.1%");
    expect(screen.queryByRole("textbox", { name: /^Left/ })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Close out" }));
    const saved = await screen.findByRole("table", { name: "Saved close-out" });
    expect(saved).toHaveTextContent("R-1");
    expect((await productionOrderRepo.get("prd-000003"))?.closeOut?.rows).toEqual([
      { materialId: ID, lotId: "R-1", consumed: 245, wasted: 5 },
      { materialId: ID, lotId: "R-2", consumed: 145, wasted: 3 },
    ]);
  });

  it("names the roll in a refusal", async () => {
    await twoRolls();
    open();
    await screen.findByRole("textbox", { name: `Used ${TERRY}, roll R-2` });
    type(`Used ${TERRY}, roll R-2`, "151");
    fireEvent.click(screen.getByRole("button", { name: "Close out" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("French terry 280 gsm, roll R-2: 151 consumed is more than the 150 at the factory."));
  });

  /** Issue lines that carry a roll number while the stock at the factory is loose, as before E34.5. */
  const oldIssue = { id: "iss-old", lines: [{ materialId: ID, qty: 270, lotId: "R-0" }], by: "t", at: AT };

  it("shows fabric issued by roll before E34.5 as loose, with its there and left, and closes", async () => {
    await poRepo.update((await productionOrderRepo.get("prd-000003"))!.poId, { issues: [oldIssue] });
    open();
    const t = await table();
    await within(t).findByRole("textbox", { name: `Used ${TERRY}` });
    expect(within(t).getAllByRole("cell", { name: TERRY })).toHaveLength(1);
    expect(box(`Used ${TERRY}`)).toHaveValue("165");
    expect(within(t).getByRole("cell", { name: "105 kg" })).toBeInTheDocument(); // left of 270
    fireEvent.click(screen.getByRole("button", { name: "Close out" }));
    await screen.findByRole("table", { name: "Saved close-out" });
  });

  it("shows a new roll and a loose row when old and new roll issues are mixed", async () => {
    await twoRolls();
    const poId = (await productionOrderRepo.get("prd-000003"))!.poId;
    const issues = (await poRepo.get(poId))!.issues!;
    await poRepo.update(poId, { issues: [...issues, { ...oldIssue, lines: [{ materialId: ID, qty: 100, lotId: "R-0" }] }] });
    open();
    await screen.findByRole("textbox", { name: `Used ${TERRY}, roll R-2` });
    expect(box(`Used ${TERRY}, loose`)).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: `Used ${TERRY}, roll R-0` })).toBeNull();
    expect(box(`Used ${TERRY}, loose`)).toHaveValue("0");
    expect(within(await table()).getAllByRole("cell", { name: "100 kg" })).toHaveLength(2); // loose: there and left
  });

  it("shows per piece and waste under a saved close-out, and nothing without pieces", async () => {
    await twoRolls();
    const closeOut = { rows: [{ materialId: ID, lotId: "R-1", consumed: 390, wasted: 8 }], closedBy: "Aditi Rao", closedAt: AT };
    await productionOrderRepo.update("prd-000003", { status: "closed", closeOut: { ...closeOut, pieces: 300 } });
    const first = open();
    expect(await screen.findByText(/per piece/)).toHaveTextContent("1.273 kg per piece · waste 2.1%");
    first.unmount();
    await productionOrderRepo.update("prd-000003", { closeOut });
    open();
    await screen.findByRole("table", { name: "Saved close-out" });
    expect(screen.queryByText(/per piece/)).toBeNull();
  });

  it("has no per piece line for a material with nothing used or wasted, open or saved", async () => {
    open(); // the seed: nothing was issued of the care label
    await screen.findByText(/French terry.*per piece/);
    expect(screen.queryByText(/care label.*per piece/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Close out" }));
    await screen.findByRole("table", { name: "Saved close-out" });
    expect(screen.getByText(/French terry.*per piece/)).toBeInTheDocument();
    expect(screen.queryByText(/care label.*per piece/)).toBeNull();
  });

  it("has no roll columns without rolls", async () => {
    open();
    const t = await table();
    await within(t).findByRole("textbox", { name: `Used ${TERRY}` });
    expect(within(t).queryByRole("columnheader", { name: "Roll" })).toBeNull();
    expect(within(t).queryByRole("columnheader", { name: "There" })).toBeNull();
    expect(within(t).getByRole("columnheader", { name: "Wasted" })).toBeInTheDocument();
  });
});
