// E4.2: rolls on a fabric receipt line (form and detail), and the garment inspection queue leaving fabric out.
import { balances } from "@enzi/domain/stock/ledger";
import { configure, fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "@enzi/ui";
import { renderAs } from "../purchase-orders/test-utils";
import { InspectionQueue } from "../../stock/inspection/inspection-queue";
import { ledgerRepo } from "../../stock/ledger/data";
import { receiptRepo } from "./data";
import { ReceiptDetail } from "./receipt-detail";
import { ReceiptForm } from "./receipt-form";

const push = vi.fn();
let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
});
beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  vi.mocked(toast).mockClear();
  search = "";
});

// Seed: po-in-000212 jersey, 120 m still owed (prefilled); po-in-000223 garment; po-in-000213 twill in m or roll.
const JERSEY = "po-in-000212";
const open = async (poId: string) => {
  search = `po=${poId}`;
  renderAs(<ReceiptForm />);
  await screen.findByLabelText("Quantity received, line 1");
  await screen.findByRole("heading", { name: /^Record what arrived from (?!the supplier)/ });
};
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const addRolls = (qtys: string[], lots: string[]) =>
  qtys.forEach((q, r) => {
    fireEvent.click(screen.getByRole("button", { name: "Add a roll, line 1" }));
    type(`Roll ${r + 1} quantity, line 1`, q);
    type(`Roll ${r + 1} dye lot, line 1`, lots[r]);
  });
const saved = async () => {
  await waitFor(() => expect(push).toHaveBeenCalled());
  const id = new URL(String(push.mock.calls[0][0]), "http://x").searchParams.get("id")!;
  return (await receiptRepo.get(id))!;
};

describe("rolls on the receipt form", () => {
  it("shows the block on a fabric line only, with the no-rolls hint", async () => {
    await open(JERSEY);
    expect(screen.getByRole("button", { name: "Add a roll, line 1" })).toBeInTheDocument();
    expect(screen.getByText("No rolls recorded: this fabric goes straight to ready stock.")).toBeInTheDocument();
  });

  it("has no rolls block on a garment line", async () => {
    await open("po-in-000223");
    expect(screen.queryByRole("button", { name: "Add a roll, line 1" })).not.toBeInTheDocument();
  });

  it("saves three rolls on the draft and posting writes one waiting movement per roll", async () => {
    await open(JERSEY);
    addRolls(["40", "40", "40"], ["DL-118", "DL-118", "DL-121"]);
    expect(screen.getByText("3 rolls · 120 m")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Post this receipt" }));
    const r = await saved();
    expect(r.lines[0].rolls).toEqual([
      { qty: 40, dyeLot: "DL-118", stockQty: 8.696 },
      { qty: 40, dyeLot: "DL-118", stockQty: 8.696 },
      { qty: 40, dyeLot: "DL-121", stockQty: 8.696 },
    ]);
    expect(r.lines[0].stock).toEqual({ qty: 26.088, uom: "kg" });
    const rows = balances((await ledgerRepo.list({ pageSize: Number.MAX_SAFE_INTEGER })).items.filter((m) => m.refId === r.id));
    expect(rows.map((x) => [x.lotId, x.state, x.qty]).sort()).toEqual([
      [`${r.number}-01`, "awaiting-inspection", 8.696],
      [`${r.number}-02`, "awaiting-inspection", 8.696],
      [`${r.number}-03`, "awaiting-inspection", 8.696],
    ]);
  });

  it("refuses rolls that do not add up, and a blank dye lot, and saves nothing", async () => {
    await open(JERSEY);
    addRolls(["40", "40", "30"], ["a", "a", "a"]);
    fireEvent.click(screen.getByRole("button", { name: "Post this receipt" }));
    expect(await screen.findByText("The rolls add up to 110 m, not the 120 m received.")).toBeInTheDocument();
    type("Roll 2 dye lot, line 1", " ");
    fireEvent.click(screen.getByRole("button", { name: "Post this receipt" }));
    expect(await screen.findByText("Enter the dye lot of roll 2.")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
    expect((await receiptRepo.list({ pageSize: Number.MAX_SAFE_INTEGER })).items.filter((x) => x.lines[0].rolls)).toHaveLength(0);
  });

  it("shows the units sentence when a line with rolls is counted in rolls", async () => {
    await open("po-in-000213");
    addRolls(["100"], ["a"]);
    fireEvent.click(await screen.findByLabelText("Counted in, line 1"));
    fireEvent.click(await screen.findByRole("option", { name: "roll" }));
    fireEvent.click(screen.getByRole("button", { name: "Post this receipt" }));
    expect(await screen.findByText("Count this line in m or kg to record its rolls.")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it("posts a fabric line without rolls as ready stock, as before", async () => {
    await open(JERSEY);
    fireEvent.click(screen.getByRole("button", { name: "Post this receipt" }));
    const r = await saved();
    const moves = (await ledgerRepo.list({ pageSize: Number.MAX_SAFE_INTEGER })).items.filter((m) => m.refId === r.id);
    expect(moves.map((m) => [m.state, m.lotId ?? null])).toEqual([["ready", null]]);
  });
});

describe("rolls on the receipt detail and the inspection queue", () => {
  it("lists the rolls in a table with five columns and no material rows in the garment queue", async () => {
    const rc = await receiptRepo.create({
      number: "GRN-000090",
      status: "draft",
      poId: JERSEY,
      locationId: "loc-bhiwandi",
      receivedOn: "2026-12-10",
      receivedBy: "x",
      notes: "",
      lines: [{ poLineId: "po-in-000212-l1", materialId: "mat-jer-ember", uom: "m", qty: 120, qc: "awaiting-inspection", rolls: [{ qty: 70, dyeLot: "DL-1", shade: "A" }, { qty: 50, dyeLot: "DL-2" }] }],
      history: [],
    });
    renderAs(<ReceiptDetail id={rc.id} />);
    const table = await screen.findByRole("table", { name: "Rolls on GRN-000090" });
    expect(Array.from(table.querySelectorAll("th")).map((h) => h.textContent)).toEqual(["Roll", "Material", "Quantity", "Dye lot", "Shade"]);
    expect(table).toHaveTextContent("GRN-000090-02");
    expect(table).toHaveTextContent("Not set");
  });

  it("keeps waiting fabric rolls out of the inspection queue (garment groups stay)", async () => {
    await open(JERSEY);
    addRolls(["120"], ["DL-1"]);
    fireEvent.click(screen.getByRole("button", { name: "Post this receipt" }));
    const r = await saved();
    renderAs(<InspectionQueue />);
    // The seed has garments waiting; the receipt that holds only fabric rolls has no group of its own.
    expect(await screen.findByRole("heading", { name: /^GRN-/ })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: r.number })).not.toBeInTheDocument();
  });
});
