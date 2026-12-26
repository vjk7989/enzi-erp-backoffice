import { balances, stateChange, transferOut, type NewMovement } from "@enzi/domain/stock/ledger";
import { receiptMovements } from "@enzi/domain/stock/receipt-stock";
import { rollDecision } from "@enzi/domain/stock/roll";
import { configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ledgerRepo } from "../../stock/ledger/data";
import { materialRepo } from "../materials/data";
import { receiptRepo } from "../receipts/data";
import { issueToFactory, poRepo } from "./data";
import { PurchaseOrderDetail } from "./po-detail";
import { renderAs } from "./test-utils";

/* Edge cases for E4.4 (spec §2.1 R4, R7, §4.6): issuing fabric to work order PO-IN-000222 by roll. */

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

const WO = "po-in-000222"; // needs 264 of jersey (1,200 × 0.22), at most 277.2
const MAT = "mat-jer-ember";
const BHI = "loc-bhiwandi";
const GROUP = "Rolls of FAB-JER-EMB · Single jersey 180 gsm · Ember";
const OVER = "Single jersey 180 gsm in Ember: that is more than the 5% allowed over what the work order needs";
const [R1, R2, R3] = ["GRN-000020-01", "GRN-000020-02", "GRN-000020-03"];
const ALL = { pageSize: 100_000 };
const qc = { role: "qc" as const, name: "Test" };
const T = "2026-12-18T10:00:00.000Z";

type Roll = { qty: number; dyeLot: string; shade?: string };
type To = "ready" | "held" | "rejected" | "waiting";

/** Posts a receipt with rolls (codes <number>-01..) and decides each roll as asked. */
async function receive(number: string, locationId: string, materialId: string, rolls: Roll[], decide: To[]) {
  const receipt = await receiptRepo.create({
    number, status: "posted", poId: "po-in-000218", locationId, receivedOn: "2026-12-18", receivedBy: "Test", notes: "",
    lines: [{ poLineId: "po-in-000218-l1", materialId, uom: "m", qty: rolls.reduce((n, r) => n + r.qty, 0), qc: "awaiting-inspection", rolls }],
    history: [],
  } as never);
  const materials = (await materialRepo.list({ pageSize: 10_000 })).items;
  await ledgerRepo.append(receiptMovements(receipt, "co-in", materials as never, "Test", "2026-12-18T09:00:00.000Z"));
  for (const [i, to] of decide.entries()) {
    if (to === "waiting") continue;
    const code = `${number}-0${i + 1}`;
    await ledgerRepo.append(rollDecision({ code, materialId, receiptId: receipt.id, locationId }, to, qc, T, (await ledgerRepo.list(ALL)).items, { defectTypeId: "def-shade-difference" }));
  }
  return receipt;
}

/** The R4 worked example: 01 (DL-118 A) and 03 (DL-121 B) ready, 02 (DL-118 A) on hold, 100 m each at Bhiwandi. */
const plant = () =>
  receive("GRN-000020", BHI, MAT, [{ qty: 100, dyeLot: "DL-118", shade: "A" }, { qty: 100, dyeLot: "DL-118", shade: "A" }, { qty: 100, dyeLot: "DL-121", shade: "B" }], ["ready", "held", "ready"]);

const loose = (qty: number, locationId = BHI): NewMovement => ({ at: "2026-12-01T09:00:00.000Z", skuId: MAT, locationId, state: "ready", ownerId: "co-in", qty, kind: "opening", by: "test", refId: "test" }) as NewMovement;
const ledger = async () => (await ledgerRepo.list(ALL)).items;
const left = async (code: string) => (balances(await ledger(), { skuId: MAT, lotId: code, locationId: BHI }).filter((b) => b.qty > 0 && b.state === "ready").reduce((n, b) => n + b.qty, 0));

async function openDialog(from = BHI, user = "usr-rajesh") {
  renderAs(<PurchaseOrderDetail id={WO} />, user);
  fireEvent.click(await screen.findByRole("button", { name: "Issue materials" }));
  const dialog = await screen.findByRole("dialog");
  const select = within(dialog).getByLabelText("From");
  await waitFor(() => expect(within(select).queryByText("No place has these materials in stock")).not.toBeInTheDocument());
  fireEvent.change(select, { target: { value: from } });
  return dialog;
}
const tick = async (dialog: HTMLElement, code: string, qty?: string) => {
  fireEvent.click(await within(dialog).findByLabelText(`Issue roll ${code}`));
  if (qty !== undefined) fireEvent.change(within(dialog).getByLabelText(`Quantity from roll ${code}`), { target: { value: qty } });
};
const setLoose = (dialog: HTMLElement, qty: string) => fireEvent.change(within(dialog).getByLabelText(/^Single jersey 180 gsm in Ember \(to issue /), { target: { value: qty } });
const press = (dialog: HTMLElement) => fireEvent.click(within(dialog).getByRole("button", { name: /^Issue$/ }));

/** Nothing was written: no issue on the order and no work-order movement in the ledger. */
async function nothingWritten() {
  expect((await poRepo.get(WO))?.issues ?? []).toHaveLength(0);
  expect((await ledger()).filter((x) => x.refId === WO)).toHaveLength(0);
}

beforeEach(() => localStorage.clear());

describe("edge: which rolls are offered (R4, §4.6)", () => {
  it("offers only ready rolls of this order's materials at the From place: not waiting, held, rejected, nor another material", async () => {
    await plant();
    await receive("GRN-000030", BHI, MAT, [{ qty: 50, dyeLot: "DL-130" }, { qty: 50, dyeLot: "DL-131" }], ["waiting", "rejected"]);
    await receive("GRN-000031", BHI, "mat-jer-bone", [{ qty: 60, dyeLot: "DL-140" }], ["ready"]); // not on this work order
    const dialog = await openDialog();
    const group = await within(dialog).findByRole("group", { name: GROUP });
    expect(within(group).getAllByRole("checkbox").map((c) => c.getAttribute("aria-label"))).toEqual([`Issue roll ${R1}`, `Issue roll ${R3}`]);
    for (const code of [R2, "GRN-000030-01", "GRN-000030-02", "GRN-000031-01"]) expect(within(dialog).queryByLabelText(`Issue roll ${code}`)).not.toBeInTheDocument();
  });

  it("changing From shows the rolls of the new place only; the shade-blank roll reads without a shade", async () => {
    await plant();
    await receive("GRN-000021", "loc-store-bandra", MAT, [{ qty: 50, dyeLot: "DL-200" }], ["ready"]);
    const dialog = await openDialog();
    expect(await within(dialog).findByLabelText(`Issue roll ${R1}`)).toBeInTheDocument();
    expect(within(dialog).queryByLabelText("Issue roll GRN-000021-01")).not.toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText("From"), { target: { value: "loc-store-bandra" } });
    const group = await within(dialog).findByRole("group", { name: GROUP });
    expect(within(group).getByLabelText("Issue roll GRN-000021-01")).toBeInTheDocument();
    expect(within(group).getByText("50 m left · lot DL-200")).toBeInTheDocument();
    expect(within(group).queryByText(/shade/)).not.toBeInTheDocument();
    expect(within(dialog).queryByLabelText(`Issue roll ${R1}`)).not.toBeInTheDocument();
  });

  it("shows no rolls group when the place has no ready rolls (loose stock only, or every roll on hold)", async () => {
    await receive("GRN-000020", BHI, MAT, [{ qty: 100, dyeLot: "DL-118", shade: "A" }], ["held"]);
    await ledgerRepo.append([loose(100)]);
    const dialog = await openDialog();
    expect(within(dialog).getByLabelText(/^Single jersey 180 gsm in Ember \(to issue /)).toBeInTheDocument();
    expect(within(dialog).queryByRole("group", { name: GROUP })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole("checkbox")).not.toBeInTheDocument();
  });

  it("prefills each roll with what is left: a partial roll offers its rest, a used-up roll is gone", async () => {
    await plant();
    const first = await openDialog();
    expect(await within(first).findByLabelText(`Quantity from roll ${R1}`)).toHaveValue("100");
    expect(within(first).getByLabelText(`Quantity from roll ${R3}`)).toHaveValue("100");
    await tick(first, R1);
    await tick(first, R3, "70");
    press(first);
    await waitFor(async () => expect((await poRepo.get(WO))?.issues).toHaveLength(1));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Issue materials" }));
    const again = await screen.findByRole("dialog");
    fireEvent.change(within(again).getByLabelText("From"), { target: { value: BHI } });
    expect(await within(again).findByLabelText(`Quantity from roll ${R3}`)).toHaveValue("30");
    expect(within(again).getByText("30 m left · lot DL-121 · shade B")).toBeInTheDocument();
    expect(within(again).queryByLabelText(`Issue roll ${R1}`)).not.toBeInTheDocument();
  });
});

describe("edge: the shade note (R4, FQ6: a note, not a refusal)", () => {
  it("lists 2 keys in sorted order whatever the roll order, and uses the dye lot when the shade is blank", async () => {
    await receive("GRN-000040", BHI, MAT, [{ qty: 40, dyeLot: "DL-900", shade: "B" }, { qty: 40, dyeLot: "DL-050" }], ["ready", "ready"]);
    const dialog = await openDialog();
    await tick(dialog, "GRN-000040-01");
    expect(within(dialog).queryByText(/^Rolls of \d+ shades/)).not.toBeInTheDocument();
    await tick(dialog, "GRN-000040-02");
    expect(within(dialog).getByText("Rolls of 2 shades: B, DL-050. Ask the factory to cut each shade separately.")).toBeInTheDocument();
  });

  it("shows no note for 2 rolls of one shade (1 key), even with different dye lots", async () => {
    await receive("GRN-000041", BHI, MAT, [{ qty: 40, dyeLot: "DL-118", shade: "A" }, { qty: 40, dyeLot: "DL-121", shade: "A" }], ["ready", "ready"]);
    const dialog = await openDialog();
    await tick(dialog, "GRN-000041-01");
    await tick(dialog, "GRN-000041-02");
    expect(within(dialog).queryByText(/^Rolls of \d+ shades/)).not.toBeInTheDocument();
  });

  it("the note does not stop the issue: 01 + 03 + loose 70 = 240 m is accepted", async () => {
    await plant();
    await ledgerRepo.append([loose(100)]);
    const dialog = await openDialog();
    await tick(dialog, R1);
    await tick(dialog, R3, "70");
    setLoose(dialog, "70");
    expect(within(dialog).getByText("Rolls of 2 shades: A, B. Ask the factory to cut each shade separately.")).toBeInTheDocument();
    press(dialog);
    await waitFor(async () => expect((await poRepo.get(WO))?.issues).toHaveLength(1));
  });
});

describe("edge: refusals are all-or-none, nothing is written (R4, R7)", () => {
  it("more than the roll has left: one good roll and one over-asked roll write nothing", async () => {
    await plant();
    const dialog = await openDialog();
    await tick(dialog, R1);
    await tick(dialog, R3, "100.001");
    press(dialog);
    expect(await within(dialog).findByText(`Roll ${R3} has 100 m left; issue at most that.`)).toBeInTheDocument();
    await nothingWritten();
    expect(await left(R1)).toBe(100);
    expect(await left(R3)).toBe(100);
  });

  it("a ticked roll put on hold after the dialog opened is refused with the on-hold sentence", async () => {
    await plant();
    const dialog = await openDialog();
    await tick(dialog, R1);
    await tick(dialog, R3);
    await ledgerRepo.append(stateChange({ skuId: MAT, locationId: BHI, lotId: R3, ownerId: "co-in", from: "ready", to: "held", qty: 100, at: T, by: "Test", refType: "receipt", refId: "test" }));
    press(dialog);
    expect(await within(dialog).findByText(`Roll ${R3} is on hold, so it cannot be issued.`)).toBeInTheDocument();
    await nothingWritten();
    expect(await left(R1)).toBe(100);
  });

  it("a ticked roll used up after the dialog opened is refused with the no-stock-left sentence", async () => {
    await plant();
    const dialog = await openDialog();
    await tick(dialog, R1);
    await tick(dialog, R3);
    await ledgerRepo.append([transferOut({ skuId: MAT, locationId: BHI, lotId: R3, ownerId: "co-in", qty: 100, at: T, by: "Test", refType: "test", refId: "test" })]);
    press(dialog);
    expect(await within(dialog).findByText(`Roll ${R3} has no stock left.`)).toBeInTheDocument();
    await nothingWritten();
    expect(await left(R1)).toBe(100);
  });

  it("the 5% rule counts rolls and loose together: 100 + 100 + 77.3 = 277.3 m is refused with the existing sentence", async () => {
    await plant();
    await ledgerRepo.append([loose(100)]);
    const dialog = await openDialog();
    await tick(dialog, R1);
    await tick(dialog, R3);
    setLoose(dialog, "77.3");
    press(dialog);
    expect(await within(dialog).findByText(OVER)).toBeInTheDocument();
    await nothingWritten();
  });

  it("the 5% boundary: 100 + 100 + 77.2 = 277.2 m is accepted", async () => {
    await plant();
    await ledgerRepo.append([loose(100)]);
    const dialog = await openDialog();
    await tick(dialog, R1);
    await tick(dialog, R3);
    setLoose(dialog, "77.2");
    press(dialog);
    await waitFor(async () => expect((await poRepo.get(WO))?.issues).toHaveLength(1));
    expect(within(dialog).queryByText(OVER)).not.toBeInTheDocument();
    const lines = (await poRepo.get(WO))!.issues![0].lines;
    expect(lines.reduce((n, l) => n + l.qty, 0)).toBeCloseTo(277.2, 6);
  });
});

describe("edge: what an issue by roll writes (R4)", () => {
  it("each roll line: transfer-out at From with lotId; transfer-in at the factory, ready, without lotId; the record keeps lotId", async () => {
    await plant();
    const dialog = await openDialog();
    await tick(dialog, R3, "70");
    press(dialog);
    await waitFor(async () => expect((await poRepo.get(WO))?.issues).toHaveLength(1));
    const moves = (await ledger()).filter((x) => x.refId === WO && x.refType === "work-order");
    const outs = moves.filter((x) => x.kind === "transfer-out");
    const ins = moves.filter((x) => x.kind === "transfer-in");
    expect(outs).toHaveLength(1);
    expect(outs[0]).toMatchObject({ skuId: MAT, locationId: BHI, state: "ready", qty: -70, lotId: R3 });
    expect(ins).toHaveLength(1);
    expect(ins[0]).toMatchObject({ skuId: MAT, state: "ready", qty: 70 });
    expect(ins[0].locationId).not.toBe(BHI);
    expect(ins[0]).not.toHaveProperty("lotId");
    expect((await poRepo.get(WO))!.issues![0].lines).toEqual([{ materialId: MAT, qty: 70, lotId: R3 }]);
    expect(await left(R3)).toBe(30); // the rest stays at Bhiwandi as roll 03, still ready
  });

  it("a ticked roll with a blank quantity is ignored, like a blank loose line", async () => {
    await plant();
    await ledgerRepo.append([loose(100)]);
    const dialog = await openDialog();
    await tick(dialog, R1, "");
    setLoose(dialog, "10");
    press(dialog);
    await waitFor(async () => expect((await poRepo.get(WO))?.issues).toHaveLength(1));
    expect((await poRepo.get(WO))!.issues![0].lines).toEqual([{ materialId: MAT, qty: 10 }]);
    expect(await left(R1)).toBe(100);
  });

  it("loose-only issues are unchanged: no lotId on the movements or the record, and no roll text in the list", async () => {
    await plant();
    await ledgerRepo.append([loose(100)]);
    const dialog = await openDialog();
    setLoose(dialog, "70");
    press(dialog);
    await waitFor(async () => expect((await poRepo.get(WO))?.issues).toHaveLength(1));
    const line = (await poRepo.get(WO))!.issues![0].lines[0];
    expect(line).toEqual({ materialId: MAT, qty: 70 });
    expect((await ledger()).filter((x) => x.refId === WO).every((x) => !x.lotId)).toBe(true);
    expect(await left(R1)).toBe(100);
    expect(await left(R3)).toBe(100);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.queryByText(/· roll GRN-/)).not.toBeInTheDocument();
  });
});

describe("edge: permission (R6: issuing follows canIssueMaterials)", () => {
  it("a QC user sees no Issue materials button, and a direct issue by roll is refused with nothing written", async () => {
    await plant();
    renderAs(<PurchaseOrderDetail id={WO} />, "usr-meera");
    expect(await screen.findByLabelText("Materials supplied by ENZI")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Issue materials" })).not.toBeInTheDocument());
    await expect(
      issueToFactory({ poId: WO, lines: [{ materialId: MAT, qty: 50, lotId: R1 }], fromLocationId: BHI, factoryLocationId: "loc-kavya", user: { id: "usr-meera", role: "qc", name: "Meera Iyer" } as never, at: T, note: "" }),
    ).rejects.toThrow("Cannot issue materials for PO-IN-000222");
    await nothingWritten();
    expect(await left(R1)).toBe(100);
  });
});
