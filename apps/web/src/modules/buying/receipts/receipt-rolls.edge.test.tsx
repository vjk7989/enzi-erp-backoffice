// E4.2 edge tests: rolls on fabric receipt lines (form + detail) and the garment inspection queue leaving fabric out.
// Spec: docs/bmad/epics/e4-fabric-rolls.md §2.1 R1/R2/R7, §4.1-§4.3, story E4.2 AC 1-7.
import { cleanup, configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "@enzi/ui";
import { renderAs } from "../purchase-orders/test-utils";
import { poRepo } from "../purchase-orders/data";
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
vi.setConfig({ testTimeout: 30000 });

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

const ALL = { pageSize: Number.MAX_SAFE_INTEGER };
// Seed: PO-IN-000218 line 1 is Ember jersey, 800 m ordered, at Bhiwandi; it is "sent", so it is moved on to take a delivery.
const P218 = "po-in-000218";
const GARMENT_PO = "po-in-000223";
const TRIM_PO = "po-in-000209";
const TWILL = "po-in-000213";
const NO_ROLLS = "No rolls recorded: this fabric goes straight to ready stock.";

const shipped218 = () => poRepo.update(P218, { status: "shipped" });
const open = async (poId: string) => {
  search = `po=${poId}`;
  renderAs(<ReceiptForm />);
  await screen.findByLabelText("Quantity received, line 1");
  await screen.findByRole("heading", { name: /^Record what arrived from (?!the supplier)/ });
};
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const addRoll = (line = 1) => fireEvent.click(screen.getByRole("button", { name: `Add a roll, line ${line}` }));
const addRolls = (rolls: [qty: string, lot: string, shade?: string][], line = 1) =>
  rolls.forEach(([q, lot, shade], r) => {
    addRoll(line);
    type(`Roll ${r + 1} quantity, line ${line}`, q);
    type(`Roll ${r + 1} dye lot, line ${line}`, lot);
    if (shade !== undefined) type(`Roll ${r + 1} shade, line ${line}`, shade);
  });
const post = () => fireEvent.click(screen.getByRole("button", { name: "Post this receipt" }));
const saved = async () => {
  await waitFor(() => expect(push).toHaveBeenCalled());
  const id = new URL(String(push.mock.calls[0][0]), "http://x").searchParams.get("id")!;
  return (await receiptRepo.get(id))!;
};
const movesOf = async (refId: string) => (await ledgerRepo.list(ALL)).items.filter((m) => m.refId === refId);
const counts = async () => ({ receipts: (await receiptRepo.list(ALL)).items.length, moves: (await ledgerRepo.list(ALL)).items.length });

/* ---------------- AC1 / §4.1: where the block shows, labels and ids ---------------- */

describe("AC1: the rolls block on fabric lines only", () => {
  it("shows on every fabric line with per-line labels and ids, and not on a trim line between them", async () => {
    await shipped218();
    const po = (await poRepo.get(P218))!;
    const l1 = po.lines[0];
    await poRepo.update(P218, {
      lines: [l1, { ...l1, id: `${l1.id}-trim`, materialId: "mat-els-25", qty: 100 }, { ...l1, id: `${l1.id}-twl`, materialId: "mat-twl-navy", qty: 100 }],
    });
    await open(P218);
    expect(screen.getByRole("button", { name: "Add a roll, line 1" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add a roll, line 2" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add a roll, line 3" })).toBeInTheDocument();
    expect(screen.getAllByText(NO_ROLLS)).toHaveLength(2);
    addRoll(3);
    expect(screen.getByLabelText("Roll 1 quantity, line 3")).toHaveAttribute("id", "rc-roll-qty-2-0");
    expect(screen.getByLabelText("Roll 1 dye lot, line 3")).toHaveAttribute("id", "rc-roll-lot-2-0");
    expect(screen.getByLabelText("Roll 1 shade, line 3")).toHaveAttribute("id", "rc-roll-shade-2-0");
    expect(screen.getByRole("button", { name: "Remove roll 1, line 3" })).toBeInTheDocument();
    // Line 1 is untouched by line 3's roll.
    expect(screen.queryByLabelText("Roll 1 quantity, line 1")).not.toBeInTheDocument();
    addRoll(1);
    addRoll(1);
    expect(screen.getByLabelText("Roll 2 quantity, line 1")).toHaveAttribute("id", "rc-roll-qty-0-1");
  });

  it("has no rolls block on a garment-only order", async () => {
    await open(GARMENT_PO);
    expect(screen.queryByRole("button", { name: /^Add a roll/ })).not.toBeInTheDocument();
    expect(screen.queryByText(NO_ROLLS)).not.toBeInTheDocument();
  });

  it("has no rolls block on a trim-only order", async () => {
    await open(TRIM_PO);
    expect(screen.queryByRole("button", { name: /^Add a roll/ })).not.toBeInTheDocument();
    expect(screen.queryByText(NO_ROLLS)).not.toBeInTheDocument();
  });
});

/* ---------------- §4.1: add / remove and the hint ---------------- */

describe("§4.1: adding and removing rolls, and the hint", () => {
  it("removing roll 2 of 3 renumbers the rest and the hint follows; removing all brings back the no-rolls hint", async () => {
    await shipped218();
    await open(P218);
    addRolls([["100", "A"], ["50", "B"], ["25", "C"]]);
    expect(screen.getByText("3 rolls · 175 m")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove roll 2, line 1" }));
    expect(screen.getByLabelText("Roll 2 dye lot, line 1")).toHaveValue("C");
    expect(screen.getByLabelText("Roll 2 quantity, line 1")).toHaveValue("25");
    expect(screen.getByLabelText("Roll 2 dye lot, line 1")).toHaveAttribute("id", "rc-roll-lot-0-1");
    expect(screen.queryByLabelText("Roll 3 quantity, line 1")).not.toBeInTheDocument();
    expect(screen.getByText("2 rolls · 125 m")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove roll 2, line 1" }));
    expect(screen.getByText("1 roll · 100 m")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove roll 1, line 1" }));
    expect(screen.getByText(NO_ROLLS)).toBeInTheDocument();
  });

  it("the hint groups thousands and keeps up to 3 decimals (en-IN)", async () => {
    await shipped218();
    await open(P218);
    addRolls([["600", "A"], ["600.5", "A"]]);
    expect(screen.getByText("2 rolls · 1,200.5 m")).toBeInTheDocument();
    type("Roll 2 quantity, line 1", "599.995");
    // 1,199.995 m: a 2-decimal hint would read 1,200 m while R1 refuses the sum, so the hint must show all 3 decimals.
    expect(screen.getByText("2 rolls · 1,199.995 m")).toBeInTheDocument();
  });
});

/* ---------------- AC2 / R2: the PO-IN-000218 worked example ---------------- */

describe("AC2 / R2: posting rolls on PO-IN-000218", () => {
  it("three rolls of 100 m post 3 waiting roll movements coded <GRN>-01..03, trimmed, and the PO receives 300", async () => {
    await shipped218();
    await open(P218);
    type("Quantity received, line 1", "300");
    addRolls([["100", " DL-118 ", " A "], ["100", "DL-118", "A"], ["100", "DL-121", ""]]);
    expect(screen.getByText("3 rolls · 300 m")).toBeInTheDocument();
    post();
    const r = await saved();
    expect(r.status).toBe("posted");
    expect(r.lines[0].rolls).toEqual([
      { qty: 100, dyeLot: "DL-118", shade: "A", stockQty: 21.739 },
      { qty: 100, dyeLot: "DL-118", shade: "A", stockQty: 21.739 },
      { qty: 100, dyeLot: "DL-121", stockQty: 21.739 },
    ]); // 100 m at 4.6 m per kg
    const moves = await movesOf(r.id);
    expect(moves).toHaveLength(3);
    expect(moves.map((m) => m.lotId).sort()).toEqual([`${r.number}-01`, `${r.number}-02`, `${r.number}-03`]);
    for (const m of moves) {
      expect(m).toMatchObject({ skuId: "mat-jer-ember", state: "awaiting-inspection", qty: 21.739, kind: "receipt", refType: "receipt", locationId: "loc-bhiwandi" });
      expect(m.binId ?? null).toBeNull();
    }
    expect((await poRepo.get(P218))!.lines[0].receivedQty).toBe(300);
  });

  it("AC4: a fabric line without rolls still posts one ready movement with no lot", async () => {
    await shipped218();
    await open(P218);
    type("Quantity received, line 1", "300");
    expect(screen.getByText(NO_ROLLS)).toBeInTheDocument();
    post();
    const r = await saved();
    expect(r.lines[0].rolls).toBeUndefined();
    const moves = await movesOf(r.id);
    expect(moves.map((m) => [m.skuId, m.state, m.qty, m.lotId ?? null])).toEqual([["mat-jer-ember", "ready", 65.217, null]]);
  });

  it("adding rolls then removing them all posts as no rolls (empty list counts as none)", async () => {
    await shipped218();
    await open(P218);
    type("Quantity received, line 1", "300");
    addRolls([["10", "A"]]);
    fireEvent.click(screen.getByRole("button", { name: "Remove roll 1, line 1" }));
    post();
    const r = await saved();
    expect(r.lines[0].rolls ?? []).toEqual([]);
    expect((await movesOf(r.id)).map((m) => m.state)).toEqual(["ready"]);
  });
});

/* ---------------- AC3 / R1 / R7: refusals in the per-line slot, nothing written ---------------- */

describe("AC3 / R1 / R7: roll refusals", () => {
  const refused = async (sentence: string, before: { receipts: number; moves: number }) => {
    expect(await screen.findByText(sentence)).toBeInTheDocument();
    expect(screen.getAllByText(sentence)).toHaveLength(1);
    expect(push).not.toHaveBeenCalled();
    expect(await counts()).toEqual(before);
    expect((await poRepo.get(P218))!.lines[0].receivedQty).toBe(0);
    // R7: the buttons stay enabled.
    expect(screen.getByRole("button", { name: "Post this receipt" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Save as draft" })).toBeEnabled();
  };

  it("rolls of 100 + 100 + 50 on 300 m give the sum sentence, on Post and on Save as draft", async () => {
    await shipped218();
    const before = await counts();
    await open(P218);
    type("Quantity received, line 1", "300");
    addRolls([["100", "DL-118"], ["100", "DL-118"], ["50", "DL-121"]]);
    post();
    await refused("The rolls add up to 250 m, not the 300 m received.", before);
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    await refused("The rolls add up to 250 m, not the 300 m received.", before);
  });

  it("a sum off by a thousandth is refused, printed en-IN with 3 decimals", async () => {
    await shipped218();
    const before = await counts();
    await open(P218);
    type("Quantity received, line 1", "1200");
    addRolls([["600", "A"], ["599.999", "A"]]);
    post();
    // 1200 is over the 840 m this line can take, so the tolerance sentence comes first; bring the line within it.
    await screen.findByText(/this line can still take/);
    type("Quantity received, line 1", "800");
    type("Roll 1 quantity, line 1", "400");
    type("Roll 2 quantity, line 1", "399.999");
    post();
    await refused("The rolls add up to 799.999 m, not the 800 m received.", before);
  });

  it("a blank (spaces only) dye lot on roll 2 is refused", async () => {
    await shipped218();
    const before = await counts();
    await open(P218);
    type("Quantity received, line 1", "300");
    addRolls([["100", "DL-118"], ["100", "   "], ["100", "DL-121"]]);
    post();
    await refused("Enter the dye lot of roll 2.", before);
  });

  it("a blank roll quantity and a roll of 40.0005 both give the quantity sentence for that roll", async () => {
    await shipped218();
    const before = await counts();
    await open(P218);
    type("Quantity received, line 1", "80");
    addRolls([["40", "A"], ["", "A"]]);
    post();
    await refused("Enter a quantity above 0 for roll 2, with at most 3 decimals.", before);
    type("Roll 2 quantity, line 1", "40.0005");
    post();
    await refused("Enter a quantity above 0 for roll 2, with at most 3 decimals.", before);
    type("Roll 2 quantity, line 1", "0");
    post();
    await refused("Enter a quantity above 0 for roll 2, with at most 3 decimals.", before);
  });

  it("a dye lot of 21 characters and a shade of 11 are refused; 20 and 10 are accepted", async () => {
    await shipped218();
    const before = await counts();
    await open(P218);
    type("Quantity received, line 1", "100");
    addRolls([["100", "L".repeat(21), "S".repeat(10)]]);
    post();
    await refused("Use 20 characters or fewer for the dye lot of roll 1.", before);
    type("Roll 1 dye lot, line 1", "L".repeat(20));
    type("Roll 1 shade, line 1", "S".repeat(11));
    post();
    await refused("Use 10 characters or fewer for the shade of roll 1.", before);
    type("Roll 1 shade, line 1", "S".repeat(10));
    post();
    const r = await saved();
    expect(r.lines[0].rolls).toEqual([{ qty: 100, dyeLot: "L".repeat(20), shade: "S".repeat(10), stockQty: 21.739 }]);
  });

  it("a line with rolls counted in roll units gives the units sentence and writes nothing", async () => {
    const before = await counts();
    await open(TWILL);
    addRolls([["100", "A"]]);
    fireEvent.click(await screen.findByLabelText("Counted in, line 1"));
    fireEvent.click(await screen.findByRole("option", { name: "roll" }));
    post();
    expect(await screen.findByText("Count this line in m or kg to record its rolls.")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
    expect(await counts()).toEqual(before);
    expect((await poRepo.get(TWILL))!.lines[0].receivedQty).toBe(0);
  });
});

/* ---------------- Save draft, reopen, detail (§4.2, AC5) ---------------- */

describe("AC2 / AC5 / §4.2: the draft and the receipt detail", () => {
  it("Save as draft keeps the rolls and writes no stock; reopening shows them unlinked, posting links them", async () => {
    await shipped218();
    await open(P218);
    type("Quantity received, line 1", "300");
    addRolls([["100", "DL-118", "A"], ["100", "DL-118", "A"], ["100", "DL-121"]]);
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    const r = await saved();
    expect(r.status).toBe("draft");
    expect(r.lines[0].rolls).toHaveLength(3);
    expect(await movesOf(r.id)).toHaveLength(0);

    cleanup();
    renderAs(<ReceiptDetail id={r.id} />);
    const table = await screen.findByRole("table", { name: `Rolls on ${r.number}` });
    expect(within(table).getByText(`${r.number}-01`)).toBeInTheDocument();
    expect(within(table).getByText(`${r.number}-03`)).toBeInTheDocument();
    expect(within(table).queryByRole("link")).not.toBeInTheDocument();
    expect(within(table).getAllByText("Not set")).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: "Post this receipt" }));
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Post this receipt" }));
    await waitFor(async () => expect((await receiptRepo.get(r.id))!.status).toBe("posted"));
    expect((await movesOf(r.id)).map((m) => m.lotId).sort()).toEqual([`${r.number}-01`, `${r.number}-02`, `${r.number}-03`]);
    const link = await within(await screen.findByRole("table", { name: `Rolls on ${r.number}` })).findByRole("link", { name: `${r.number}-01` });
    expect(link).toHaveAttribute("href", `/stock/rolls/view?id=${r.number}-01`);
  });

  it("a posted receipt lists rolls across lines in line order, with 5 columns, material, quantity and shade", async () => {
    const rc = await receiptRepo.create({
      number: "GRN-000091",
      status: "posted",
      poId: P218,
      locationId: "loc-bhiwandi",
      receivedOn: "2026-12-10",
      receivedBy: "x",
      notes: "",
      lines: [
        { poLineId: "po-in-000218-l1", materialId: "mat-jer-ember", uom: "m", qty: 170, qc: "awaiting-inspection", rolls: [{ qty: 100, dyeLot: "DL-118", shade: "A" }, { qty: 70, dyeLot: "DL-121" }] },
        { poLineId: "po-in-000218-l1", materialId: "mat-twl-navy", uom: "m", qty: 60, qc: "awaiting-inspection", rolls: [{ qty: 60, dyeLot: "TW-1", shade: "B" }] },
      ],
      history: [],
    } as never);
    renderAs(<ReceiptDetail id={rc.id} />);
    const table = await screen.findByRole("table", { name: "Rolls on GRN-000091" });
    expect(Array.from(table.querySelectorAll("th")).map((h) => h.textContent)).toEqual(["Roll", "Material", "Quantity", "Dye lot", "Shade"]);
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent("GRN-000091-01");
    expect(rows[0]).toHaveTextContent("Single jersey 180 gsm in Ember");
    expect(rows[0]).toHaveTextContent("100 m");
    expect(rows[0]).toHaveTextContent("A");
    expect(rows[1]).toHaveTextContent("70 m");
    expect(rows[1]).toHaveTextContent("Not set");
    expect(rows[2]).toHaveTextContent("GRN-000091-03");
    expect(rows[2]).toHaveTextContent("Cotton twill 240 gsm in Navy");
    expect(within(rows[2]).getByRole("link", { name: "GRN-000091-03" })).toHaveAttribute("href", "/stock/rolls/view?id=GRN-000091-03");
  });

  it("a receipt without rolls shows no rolls table", async () => {
    const rc = await receiptRepo.create({
      number: "GRN-000092",
      status: "draft",
      poId: P218,
      locationId: "loc-bhiwandi",
      receivedOn: "2026-12-10",
      receivedBy: "x",
      notes: "",
      lines: [{ poLineId: "po-in-000218-l1", materialId: "mat-jer-ember", uom: "m", qty: 120, qc: "awaiting-inspection", rolls: [] }],
      history: [],
    } as never);
    renderAs(<ReceiptDetail id={rc.id} />);
    await screen.findByRole("table", { name: "Posting adds this delivery to what the order has received." });
    expect(screen.queryByRole("table", { name: /^Rolls on/ })).not.toBeInTheDocument();
  });
});

/* ---------------- AC6 / §4.3: the inspection queue ---------------- */

describe("AC6 / §4.3: the garment inspection queue leaves out fabric", () => {
  it("a receipt holding garments and waiting rolls shows only the garment row, with the page texts unchanged", async () => {
    const rc = await receiptRepo.create({
      number: "GRN-000093",
      status: "posted",
      poId: P218,
      locationId: "loc-bhiwandi",
      receivedOn: "2026-12-10",
      receivedBy: "x",
      notes: "",
      lines: [{ poLineId: "po-in-000218-l1", materialId: "mat-jer-ember", uom: "m", qty: 100, qc: "awaiting-inspection", rolls: [{ qty: 100, dyeLot: "DL-1" }] }],
      history: [],
    } as never);
    const base = { at: "2026-12-10T10:00:00.000Z", locationId: "loc-bhiwandi", state: "awaiting-inspection", ownerId: "co-in", kind: "receipt", refType: "receipt", refId: rc.id, by: "x" } as const;
    await ledgerRepo.append([
      { ...base, skuId: "mat-jer-ember", qty: 100, lotId: "GRN-000093-01" },
      { ...base, skuId: "sku-pace-tee-ember-m", qty: 5 },
    ] as never);
    renderAs(<InspectionQueue />);
    const table = await screen.findByRole("table", { name: "Stock waiting on GRN-000093" });
    expect(within(table).getAllByRole("row").slice(1)).toHaveLength(1);
    expect(table).not.toHaveTextContent(/jersey|mat-jer-ember/i);
    expect(screen.getByRole("heading", { name: "Inspection" })).toBeInTheDocument();
    expect(screen.getByText("Garments waiting for a quality check or on hold, and rejected goods still here. Passing moves garments to ready to sell.")).toBeInTheDocument();
  });

  it("a receipt holding only waiting rolls (posted through the form) has no group, while seeded garment groups stay", async () => {
    await shipped218();
    await open(P218);
    type("Quantity received, line 1", "300");
    addRolls([["100", "DL-118"], ["100", "DL-118"], ["100", "DL-121"]]);
    post();
    const r = await saved();
    cleanup();
    renderAs(<InspectionQueue />);
    expect((await screen.findAllByRole("heading", { name: /^GRN-/ })).length).toBeGreaterThan(0);
    expect(screen.queryByRole("link", { name: r.number })).not.toBeInTheDocument();
    expect(screen.queryByRole("table", { name: `Stock waiting on ${r.number}` })).not.toBeInTheDocument();
    expect(screen.queryByText(/mat-jer-ember/)).not.toBeInTheDocument();
  });
});
