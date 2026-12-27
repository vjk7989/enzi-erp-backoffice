// E40.1 edges: a receipt posts in the material's own unit (docs/bmad/epics/e40-stock-units.md, R1-R5).
import type { ReceiptLine } from "@enzi/domain/procurement/receipt";
import { toast } from "@enzi/ui";
import { cleanup, configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ReceiveGoods } from "../../handheld/receive-goods/receive-goods";
import { allocation, costEvents, landedCostRepo, landedLines, loadValuationInputs } from "../../money/landed-costs/data";
import { ledgerRepo } from "../../stock/ledger/data";
import { materialRepo } from "../materials/data";
import { poRepo } from "../purchase-orders/data";
import { renderAs } from "../purchase-orders/test-utils";
import { receiptRepo } from "./data";
import { ReceiptDetail } from "./receipt-detail";
import { ReceiptForm } from "./receipt-form";

const push = vi.fn();
let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
  usePathname: () => "/buying/receipts",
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
// Seed: PO-IN-000218 line 1 is 800 m of Ember jersey at 340, none received; the jersey is kept in kg at 4.6 m per kg.
const PO = "po-in-000218";
const EMBER = "mat-jer-ember";
const NO_KILO = "Single jersey 180 gsm is kept in kg. Add its metres in one kilo on the material before you receive it in m.";

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const open = async (qty: string, line: Record<string, unknown> = {}) => {
  const po = (await poRepo.get(PO))!;
  await poRepo.update(PO, { status: "shipped", lines: [{ ...po.lines[0]!, ...line }] } as never);
  search = `po=${PO}`;
  renderAs(<ReceiptForm />);
  await screen.findByLabelText("Quantity received, line 1");
  await screen.findByRole("heading", { name: /^Record what arrived from (?!the supplier)/ });
  type("Quantity received, line 1", qty);
};
const addRolls = (qtys: string[]) =>
  qtys.forEach((q, i) => {
    click("Add a roll, line 1");
    type(`Roll ${i + 1} quantity, line 1`, q);
    type(`Roll ${i + 1} dye lot, line 1`, "DL-1");
  });
const saved = async () => {
  await waitFor(() => expect(push).toHaveBeenCalled());
  return (await receiptRepo.get(new URL(String(push.mock.calls[0]![0]), "http://x").searchParams.get("id")!))!;
};
const movesOf = async (id: string) => (await ledgerRepo.list(ALL)).items.filter((m) => m.refId === id);
/** Everything a refused post must leave alone. */
const written = async (poId = PO) => ({
  receipts: (await receiptRepo.list(ALL)).items,
  moves: (await ledgerRepo.list(ALL)).items.length,
  po: await poRepo.get(poId),
});
/** The receipt cost events of one receipt: the ones that go away without it. */
const costOf = async (receiptId: string) => {
  const i = await loadValuationInputs();
  return costEvents({ ...i, receipts: i.receipts.filter((r) => r.id === receiptId), landedCosts: [], conversions: [], movements: [] }).events.map((e) => [e.kind, e.skuId, "qty" in e ? e.qty : null, "valueMinor" in e ? e.valueMinor : null]);
};

describe("posting converts once (R1, R2, R4)", () => {
  it("line, ledger and cost all say the sum of the rolls, 28.262 kg; order and value stay in metres", async () => {
    // 8.696 + 8.696 + 10.870 = 28.262; the line converted alone would be 130 / 4.6 = 28.261
    await open("130");
    addRolls(["40", "40", "50"]);
    click("Post this receipt");
    const r = await saved();
    expect(r.status).toBe("posted");
    expect(r.lines[0]).toMatchObject({ qty: 130, uom: "m", stock: { qty: 28.262, uom: "kg" } });
    expect((await movesOf(r.id)).map((m) => m.qty).sort((a, b) => a - b)).toEqual([8.696, 8.696, 10.87]);
    expect((await poRepo.get(PO))!.lines[0]!.receivedQty).toBe(130);
    expect(await costOf(r.id)).toEqual([["receipt", EMBER, 28.262, 4420000]]); // 130 m x 340 = 44,200.00
  });

  it("changing the metres in one kilo afterwards, or taking them away, changes neither stock nor cost", async () => {
    await open("300");
    click("Post this receipt");
    const r = await saved();
    const cost = [["receipt", EMBER, 65.217, 10200000]]; // 300 x 340 = 102,000.00
    const moves = await movesOf(r.id);
    expect(moves.map((m) => m.qty)).toEqual([65.217]);
    expect(await costOf(r.id)).toEqual(cost);
    for (const mPerKg of [5, undefined]) {
      await materialRepo.update(EMBER, { mPerKg });
      expect((await materialRepo.get(EMBER))!.mPerKg).toBe(mPerKg);
      expect(await movesOf(r.id)).toEqual(moves);
      expect(await costOf(r.id)).toEqual(cost);
      expect((await receiptRepo.get(r.id))!.lines).toEqual(r.lines);
    }
  });

  it("an order in the material's own unit posts as before, with no stock figure", async () => {
    await open("300", { uom: "kg" });
    click("Post this receipt");
    const r = await saved();
    expect(r.lines[0]).not.toHaveProperty("stock");
    expect((await movesOf(r.id)).map((m) => m.qty)).toEqual([300]);
    expect(await costOf(r.id)).toEqual([["receipt", EMBER, 300, 10200000]]);
  });
});

describe("refusals write nothing (R3)", () => {
  it.each([
    ["no metres in one kilo", "300", {}, { mPerKg: undefined }, NO_KILO],
    ["no metres in one roll", "3", { uom: "roll" }, {}, "Single jersey 180 gsm is kept in kg. Add its metres in one roll on the material before you receive it in roll."],
    ["pieces", "3", { uom: "pcs" }, {}, "Single jersey 180 gsm is kept in kg and cannot be received in pcs."],
    ["too little", "0.002", {}, {}, "0.002 m of Single jersey 180 gsm is too little to count in kg."],
  ])("the form: %s", async (_, qty, line, material, sentence) => {
    await materialRepo.update(EMBER, material);
    await open(qty, line);
    const before = await written();
    click("Post this receipt");
    expect(await screen.findByText(sentence)).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
    expect(await written()).toEqual(before);
  });

  it("a draft can still be saved; posting it is refused and it stays a draft; once the material is completed it posts", async () => {
    await materialRepo.update(EMBER, { mPerKg: undefined });
    await open("300");
    click("Save as draft");
    const draft = await saved();
    expect(draft.status).toBe("draft");
    expect(draft.lines[0]).not.toHaveProperty("stock");

    cleanup();
    renderAs(<ReceiptDetail id={draft.id} />);
    const before = await written();
    const postIt = async () => {
      fireEvent.click(await screen.findByRole("button", { name: "Post this receipt" }));
      fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Post this receipt" }));
    };
    await postIt();
    await waitFor(() => expect(toast).toHaveBeenCalledWith(NO_KILO));
    expect(await written()).toEqual(before);

    await materialRepo.update(EMBER, { mPerKg: 4.6 });
    cleanup();
    renderAs(<ReceiptDetail id={draft.id} />);
    await postIt();
    await waitFor(async () => expect((await receiptRepo.get(draft.id))!.status).toBe("posted"));
    expect((await receiptRepo.get(draft.id))!.lines[0]!.stock).toEqual({ qty: 65.217, uom: "kg" });
    expect((await movesOf(draft.id)).map((m) => m.qty)).toEqual([65.217]);
  });
});

describe("the handheld finish", () => {
  const PO_212 = "po-in-000212"; // Ember jersey in m, 1,080 of 1,200 in
  const finishOne = async () => {
    const po = (await poRepo.get(PO_212))!;
    await poRepo.update(PO_212, { lines: [{ ...po.lines[0]!, qty: 1081 }] });
    renderAs(<ReceiveGoods />, "usr-rajesh");
    fireEvent.click(await screen.findByRole("button", { name: /^PO-IN-000212/ }));
    const scan = await screen.findByRole("textbox", { name: /^Scan/ });
    fireEvent.change(scan, { target: { value: "FAB-JER-EMB" } });
    fireEvent.keyDown(scan, { key: "Enter" });
    const before = await written(PO_212);
    click("Finish");
    return before;
  };

  it("one metre goes in as 0.217 kg", async () => {
    const before = await finishOne();
    expect(await screen.findByRole("status")).toHaveTextContent(/^Received$/);
    const seen = new Set(before.receipts.map((r) => r.id));
    const r = (await receiptRepo.list(ALL)).items.find((x) => !seen.has(x.id))!;
    expect(r.lines[0]).toMatchObject({ qty: 1, uom: "m", stock: { qty: 0.217, uom: "kg" } });
    expect((await movesOf(r.id)).map((m) => m.qty)).toEqual([0.217]);
  });

  it("a material without metres in one kilo is refused, with no draft left behind", async () => {
    await materialRepo.update(EMBER, { mPerKg: undefined });
    const before = await finishOne();
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(NO_KILO));
    expect(await written(PO_212)).toEqual(before);
  });
});

describe("cost of seeded and old receipts (R4, R5)", () => {
  it("every posted seed receipt in another unit carries its kilos; drafts carry none", async () => {
    const materials = (await materialRepo.list(ALL)).items;
    const other = (await receiptRepo.list(ALL)).items.flatMap((r) =>
      r.lines.filter((l) => materials.find((m) => m.id === l.materialId)!.uom !== l.uom).map((l) => [r.number, r.status, l.qty, l.stock?.qty]),
    );
    expect(other.sort()).toEqual([
      ["GRN-000001", "posted", 1080, 234.783],
      ["GRN-000002", "posted", 900, 195.652],
      ["GRN-000005", "posted", 1500, 326.087],
      ["GRN-000009", "posted", 400, 86.957],
      ["GRN-000016", "draft", 800, undefined],
    ]);
  });

  it("without its stock figure a receipt keeps counting its own quantity, at the same value", async () => {
    const rc = (await receiptRepo.list(ALL)).items.find((r) => r.number === "GRN-000001")!;
    expect(await costOf(rc.id)).toEqual([["receipt", EMBER, 234.783, 33696000]]); // 1,080 x 312
    await receiptRepo.update(rc.id, { lines: rc.lines.map(({ stock: _, ...l }): ReceiptLine => l) });
    expect(await costOf(rc.id)).toEqual([["receipt", EMBER, 1080, 33696000]]);
  });

  it("a landed cost on a converted line is accepted and lands whole", async () => {
    const i = await loadValuationInputs();
    const rc = i.receipts.find((r) => r.number === "GRN-000009")!;
    const po = i.pos.find((p) => p.id === rc.poId)!;
    const poLineId = rc.lines[0]!.poLineId;
    const charges = [
      { kind: "freight", amount: 10001, currency: "INR", payerCompanyId: "co-in" },
      { kind: "duty", amount: 7, currency: "INR", payerCompanyId: "co-in" },
    ] as const;
    expect(landedLines(rc, po, i.materials, {})).toEqual([{ lineId: poLineId, valueMinor: 12400000, skus: [{ skuId: "mat-jer-sage", qty: 86.957 }] }]); // 400 x 310
    const out = allocation(rc, po, (await materialRepo.list(ALL)).items, charges, { [poLineId]: 87 });
    if (!out.ok) throw new Error(out.error);
    expect(out.patch.lines[0]!.skus[0]!.shares.map((s) => [s.kind, s.amount])).toEqual([["freight", 10001], ["duty", 7]]);

    const lc = await landedCostRepo.create({ number: "LC-000099", receiptId: rc.id, charges: [...charges], lineWeights: { [poLineId]: 87 }, status: "posted", history: [{ at: "2026-12-14T10:00:00.000Z", by: "x", text: "Posted" }] });
    const { events, problems } = costEvents({ ...i, landedCosts: [lc] });
    expect(problems.filter((p) => p.startsWith("LC-000099"))).toEqual([]);
    expect(events.filter((e) => e.kind === "landed").map((e) => [e.skuId, e.valueMinor])).toEqual([["mat-jer-sage", 10001], ["mat-jer-sage", 7]]);
  });
});
