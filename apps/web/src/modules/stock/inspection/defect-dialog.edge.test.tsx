// E32.2 edge cases: the one reason dialog behind Hold and Reject in the queue, on the receipt, on the roll and in the roll list.
import type { Movement } from "@enzi/domain/stock/ledger";
import { receiptMovements, releaseStock } from "@enzi/domain/stock/receipt-stock";
import { formatDate, toast } from "@enzi/ui";
import { configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { materialRepo } from "@/src/modules/buying/materials/data";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { receiptRepo } from "@/src/modules/buying/receipts/data";
import { ReceiptDetail } from "@/src/modules/buying/receipts/receipt-detail";
import { defectTypeRepo } from "@/src/modules/making/defects/data";
import { ledgerRepo } from "../ledger/data";
import { RollDetail } from "../rolls/roll-detail";
import { RollsPage } from "../rolls/rolls-page";
import { transferRepo } from "../transfers/data";
import { InspectionQueue } from "./inspection-queue";
import { giveReason } from "./test-utils";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30000 });

const QC = "usr-meera";
const ASK = "Choose what is wrong before you hold or reject.";
const GRN18 = "rcp-000018"; // seeded: XS, M and L wait, XL is held from before E32
const MAT = "mat-jer-ember";
const [R1, R2, R3] = ["GRN-000020-01", "GRN-000020-02", "GRN-000020-03"];
const T = "2026-12-02T09:00:00.000Z";

beforeEach(() => {
  localStorage.clear();
  vi.mocked(toast).mockClear();
});

const ledger = async () => (await ledgerRepo.list({ pageSize: 100_000 })).items;
/** The rows written since `before`. */
const added = async (before: Movement[]) => {
  const ids = new Set(before.map((m) => m.id));
  return (await ledger()).filter((m) => !ids.has(m.id));
};
const press = async (name: string | RegExp) => fireEvent.click(await screen.findByRole("button", { name }));
const dialog = async () => within(await screen.findByRole("dialog"));
const save = async () => fireEvent.click((await dialog()).getByRole("button", { name: "Save" }));
const note = async (text: string) => fireEvent.change((await dialog()).getByLabelText("Note (optional)"), { target: { value: text } });
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

/** Three rolls of 100 m on one receipt, waiting for inspection. */
async function rolls() {
  const receipt = await receiptRepo.create({
    number: "GRN-000020", status: "posted", poId: "po-in-000218", locationId: "loc-bhiwandi", receivedOn: "2026-12-02", receivedBy: "x", notes: "",
    lines: [{ poLineId: "po-in-000218-l1", materialId: MAT, uom: "m", qty: 300, qc: "awaiting-inspection", rolls: [1, 2, 3].map(() => ({ qty: 100, dyeLot: "DL-1" })) }],
    history: [],
  } as never);
  await ledgerRepo.append(receiptMovements(receipt, "co-in", (await materialRepo.list({ pageSize: 10_000 })).items as never, "x", T));
  return receipt;
}
/** Five pieces of one SKU that came back on a transfer. */
async function transfer() {
  const skuId = "sku-flex-jogger-sage-m";
  const t = await transferRepo.create({
    number: "TR-009001", fromLocationId: "loc-store-bandra", toLocationId: "loc-bhiwandi", ownerId: "co-in", lines: [{ skuId, qty: 5 }],
    status: "received", requestedBy: "x", requestedAt: T, receivedAt: T, history: [],
  });
  await ledgerRepo.append([{ at: T, by: "x", skuId, locationId: "loc-bhiwandi", ownerId: "co-in", state: "awaiting-inspection", kind: "opening", qty: 5, refType: "transfer", refId: t.id }]);
  return t;
}
const card = async (number: string) => within(await screen.findByRole("table", { name: `Stock waiting on ${number}` }));
const tick = async (...codes: string[]) => {
  for (const code of codes) fireEvent.click(await screen.findByRole("checkbox", { name: `Select roll ${code}` }));
};
const rowOf = (code: string) => within(screen.getByRole("link", { name: code }).closest("tr")!);

describe("edge: Save without a type", () => {
  it.each<[string, () => ReactElement, string | RegExp, string[]]>([
    ["the inspection queue", () => <InspectionQueue />, /^Hold .* · M Awaiting inspection$/, []],
    ["the receipt page", () => <ReceiptDetail id={GRN18} />, /^Reject /, []],
    ["the roll page", () => <RollDetail id={R1} />, "Hold", []],
    ["the roll list", () => <RollsPage />, "Reject 2 rolls", [R1, R2]],
  ])("%s says what is missing in the dialog and writes nothing; picking one then saves", async (_, page, button, ticks) => {
    const receipt = await rolls();
    const before = await ledger();
    const receipts = [await receiptRepo.get(GRN18), await receiptRepo.get(receipt.id)];
    renderAs(page(), QC);
    await tick(...ticks);
    await press(button);
    await note("only a note");
    await save();
    expect(await (await dialog()).findByText(ASK)).toBeInTheDocument();
    expect(await ledger()).toEqual(before);
    expect([await receiptRepo.get(GRN18), await receiptRepo.get(receipt.id)]).toEqual(receipts);

    await giveReason("Stain or dirt mark");
    await closed();
    const rows = await added(before);
    expect(rows.length).toBeGreaterThan(0);
    for (const m of rows.filter((x) => x.kind === "state-change")) expect(m).toMatchObject({ defectTypeId: "def-stain", reason: "only a note" });
  });
});

describe("edge: the dialog", () => {
  it.each(["Cancel", "Escape"])("%s changes nothing, and the next opening starts empty", async (way) => {
    await transfer();
    const before = await ledger();
    renderAs(<InspectionQueue />, QC);
    await card("TR-009001");
    await press(/^Hold .*Sage · M/);
    await note("oil");
    if (way === "Cancel") fireEvent.click((await dialog()).getByRole("button", { name: "Cancel" }));
    else fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await closed();
    expect(await ledger()).toEqual(before);
    expect(toast).not.toHaveBeenCalled();
    await press(/^Reject .*Sage · M/);
    expect((await dialog()).getByLabelText("Note (optional)")).toHaveValue("");
  });

  it("offers only types that are on; one switched off later still names the old hold", async () => {
    await rolls();
    await defectTypeRepo.update("def-open-seam", { active: false });
    const view = renderAs(<RollDetail id={R1} />, QC);
    await press("Hold");
    await giveReason("Stain or dirt mark");
    await screen.findByText(/^On hold: Stain or dirt mark, since /);
    view.unmount();

    await defectTypeRepo.update("def-stain", { active: false });
    renderAs(<RollDetail id={R1} />, QC);
    expect(await screen.findByText(/^On hold: Stain or dirt mark, since /)).toBeInTheDocument();
    await press("Reject");
    fireEvent.pointerDown((await dialog()).getByRole("combobox", { name: "Defect type" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
    const offered = (await screen.findAllByRole("option")).map((o) => o.textContent);
    expect(offered).toContain("Uneven hem");
    expect(offered).toHaveLength(12);
    expect(offered).not.toContain("Stain or dirt mark");
    expect(offered).not.toContain("Open seam");
  });
});

describe("edge: the reason on the screens", () => {
  it("part of a transfer held in the queue: only that part shows the reason, a hold from before E32 shows none", async () => {
    const t = await transfer();
    const before = await ledger();
    renderAs(<InspectionQueue />, QC);
    fireEvent.change(await (await card("TR-009001")).findByRole("textbox"), { target: { value: "2" } });
    await press(/^Hold .*Sage · M/);
    await note("  oil ");
    await giveReason("Stain or dirt mark");
    await closed();
    const rows = await added(before);
    expect(rows.map((m) => [m.refType, m.refId, m.state, m.qty, m.defectTypeId, m.reason]).sort((a, b) => Number(a[3]) - Number(b[3]))).toEqual([
      ["transfer", t.id, "awaiting-inspection", -2, "def-stain", "oil"],
      ["transfer", t.id, "held", 2, "def-stain", "oil"],
    ]);
    const line = await (await card("TR-009001")).findByText(`On hold: Stain or dirt mark, since ${formatDate(rows[0]!.at)}, Meera · oil`);
    expect(line.closest("tr")).toHaveTextContent("Held");
    expect((await card("TR-009001")).getAllByText(/^On hold: /)).toHaveLength(1);
    expect((await card("GRN-000018")).getByText("No reason recorded").closest("tr")).toHaveTextContent("XL");
  });

  /** Holds pieces of the transfer on a day in December. */
  const hold = (id: string, defectTypeId: string, qty: number, day: number, note?: string) =>
    ledgerRepo.append(
      releaseStock({ source: { type: "transfer", id }, skuId: "sku-flex-jogger-sage-m", locationId: "loc-bhiwandi", ownerId: "co-in", from: "awaiting-inspection", to: "held", qty, at: `2026-12-${day}T09:00:00.000Z`, by: { id: QC, name: "Meera Iyer", role: "qc" }, defectTypeId, note }),
    );
  const heldLines = async () => {
    const cell = (await (await card("TR-009001")).findByText("Held", { exact: false, selector: "td" })) as HTMLElement;
    await within(cell).findAllByText(/^On hold: |^No reason recorded/);
    return [...cell.querySelectorAll("span")].map((s) => s.textContent);
  };

  it("E38.11: two holds read as two lines with their pieces, newest first; passing 2 leaves one line without a number", async () => {
    const t = await transfer();
    await hold(t.id, "def-shade-difference", 2, 12, "lot B");
    await hold(t.id, "def-skipped-stitch", 1, 13);
    renderAs(<InspectionQueue />, QC);
    const stitch = `since ${formatDate("2026-12-13")}, Meera`;
    expect(await heldLines()).toEqual([`On hold: Skipped stitch (1), ${stitch}`, `On hold: Shade difference (2), since ${formatDate("2026-12-12")}, Meera · lot B`]);

    fireEvent.change((await card("TR-009001")).getByRole("textbox", { name: /Held$/ }), { target: { value: "2" } });
    await press(/^Pass .*Sage · M Held$/);
    await waitFor(async () => expect(await heldLines()).toEqual([`On hold: Skipped stitch, ${stitch}`]));
  });

  it("E38.11: the same defect held twice is one line without a number", async () => {
    const t = await transfer();
    await hold(t.id, "def-shade-difference", 2, 12);
    await hold(t.id, "def-shade-difference", 1, 13);
    renderAs(<InspectionQueue />, QC);
    expect(await heldLines()).toEqual([`On hold: Shade difference, since ${formatDate("2026-12-13")}, Meera`]);
  });

  it("E38.11: a hold from before E32 next to a typed one keeps its own line with its pieces", async () => {
    const t = await transfer();
    const common = { at: "2026-12-11T09:00:00.000Z", by: "x", skuId: "sku-flex-jogger-sage-m", locationId: "loc-bhiwandi", ownerId: "co-in", kind: "state-change", refType: "transfer", refId: t.id } as const;
    await ledgerRepo.append([{ ...common, state: "awaiting-inspection", qty: -2 }, { ...common, state: "held", qty: 2 }]);
    await hold(t.id, "def-stain", 1, 12);
    renderAs(<InspectionQueue />, QC);
    expect(await heldLines()).toEqual([`On hold: Stain or dirt mark (1), since ${formatDate("2026-12-12")}, Meera`, "No reason recorded (2)"]);
  });

  it("a held roll rejected for another reason shows the new one", async () => {
    await rolls();
    renderAs(<RollDetail id={R1} />, QC);
    await press("Hold");
    await giveReason("Shade difference");
    await screen.findByText(/^On hold: Shade difference, since /);
    await press("Reject");
    await giveReason("Hole or tear");
    expect(await screen.findByText(/^Rejected: Hole or tear, since .*, Meera$/)).toBeInTheDocument();
    expect(screen.queryByText(/Shade difference/)).toBeNull();
  });

  it("two rolls held at once share the reason; the third has none", async () => {
    await rolls();
    const before = await ledger();
    renderAs(<RollsPage />, QC);
    await tick(R1, R3);
    await press("Hold 2 rolls");
    await giveReason("Shade difference");
    await closed();
    expect((await added(before)).map((m) => [m.lotId, m.defectTypeId]).sort()).toEqual([R1, R1, R3, R3].map((c) => [c, "def-shade-difference"]));
    await waitFor(() => expect(screen.getAllByText(/^On hold: Shade difference, since /)).toHaveLength(2));
    expect(rowOf(R2).queryByText(/On hold|No reason recorded/)).toBeNull();
  });

  it("two rolls, one already decided elsewhere: the dialog says so, neither is rejected and the ticks stay", async () => {
    const receipt = await rolls();
    renderAs(<RollsPage />, QC);
    await tick(R1, R2);
    await press("Reject 2 rolls");
    const common = { at: T, by: "x", skuId: MAT, locationId: "loc-bhiwandi", ownerId: "co-in", lotId: R2, kind: "state-change", refType: "receipt", refId: receipt.id } as const;
    await ledgerRepo.append([{ ...common, state: "awaiting-inspection", qty: -100 }, { ...common, state: "ready", qty: 100 }]);
    const before = await ledger();
    await giveReason();
    expect(await (await dialog()).findByText(`Roll ${R2} is ready, so it cannot be rejected.`)).toBeInTheDocument();
    expect(await ledger()).toEqual(before);
    fireEvent.click((await dialog()).getByRole("button", { name: "Cancel" }));
    await closed();
    expect(screen.getByRole("checkbox", { name: `Select roll ${R1}` })).toBeChecked();
  });

  it("Pass on the receipt stays one click and keeps no reason", async () => {
    const before = await ledger();
    renderAs(<ReceiptDetail id={GRN18} />, QC);
    await press(/^Pass /);
    await waitFor(async () => expect((await receiptRepo.get(GRN18))!.lines[0]!.qc).toBe("passed"));
    expect(screen.queryByRole("dialog")).toBeNull();
    for (const m of await added(before)) expect(m).not.toHaveProperty("defectTypeId");
  });
});
