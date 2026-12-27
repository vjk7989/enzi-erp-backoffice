import { balances } from "@enzi/domain/stock/ledger";
import { rollDecision } from "@enzi/domain/stock/roll";
import { receiptMovements } from "@enzi/domain/stock/receipt-stock";
import { toast } from "@enzi/ui";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { materialRepo } from "@/src/modules/buying/materials/data";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { receiptRepo } from "@/src/modules/buying/receipts/data";
import { buildTasks } from "@/src/modules/warehouse/tasks/build";
import { ledgerRepo } from "../ledger/data";
import { RollDetail } from "./roll-detail";
import { RollsPage } from "./rolls-page";
import { poRepo } from "@/src/modules/buying/purchase-orders/data";
import { sourceHref } from "@/src/modules/making/actions/data";
import { newActionHref } from "@/src/shell/links";
import { giveReason } from "../inspection/test-utils";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const ALL = { pageSize: 100_000 };
const MAT = "mat-jer-ember";
const R1 = "GRN-000020-01";
const R2 = "GRN-000020-02";
const R3 = "GRN-000020-03";

/** A posted receipt of 300 m in 3 rolls at Bhiwandi, written through the repos like posting does. */
async function plant() {
  const receipt = await receiptRepo.create({
    number: "GRN-000020",
    status: "posted",
    poId: "po-in-000218",
    locationId: "loc-bhiwandi",
    receivedOn: "2026-12-18",
    receivedBy: "Test",
    notes: "",
    lines: [
      {
        poLineId: "po-in-000218-l1",
        materialId: MAT,
        uom: "m",
        qty: 300,
        qc: "awaiting-inspection",
        rolls: [
          { qty: 100, dyeLot: "DL-118", shade: "A" },
          { qty: 100, dyeLot: "DL-118", shade: "A" },
          { qty: 100, dyeLot: "DL-121", shade: "B" },
        ],
      },
    ],
    history: [],
  } as never);
  const materials = (await materialRepo.list({ pageSize: 10_000 })).items;
  await ledgerRepo.append(receiptMovements(receipt, "co-in", materials as never, "Test", "2026-12-18T09:00:00.000Z"));
  return receipt;
}

const rowOf = (code: string) => screen.getByRole("link", { name: code }).closest("tr")!;
const qcOf = async (id: string) => (await receiptRepo.get(id))!.lines[0].qc;

beforeEach(() => {
  localStorage.clear();
  vi.mocked(toast).mockClear();
});

describe("Fabric rolls list", () => {
  it("shows the three waiting rolls under In stock and filters by the chips", async () => {
    await plant();
    renderAs(<RollsPage />, "usr-meera");
    const table = within(await screen.findByRole("table", { name: "Fabric rolls" }));
    expect(table.getAllByText("Waiting for inspection")).toHaveLength(3);
    expect(screen.getByRole("checkbox", { name: `Select roll ${R1}` })).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "Rejected" }));
    await waitFor(() => expect(screen.queryByRole("link", { name: R1 })).toBeNull());
    fireEvent.click(screen.getByRole("radio", { name: "All" }));
    expect(await screen.findByRole("link", { name: R3 })).toBeTruthy();
  });

  it("passes two ticked rolls with the toast, and the rows read Ready", async () => {
    await plant();
    renderAs(<RollsPage />, "usr-meera");
    await screen.findByRole("table", { name: "Fabric rolls" });
    fireEvent.click(screen.getByRole("checkbox", { name: `Select roll ${R1}` }));
    fireEvent.click(screen.getByRole("checkbox", { name: `Select roll ${R3}` }));
    fireEvent.click(screen.getByRole("button", { name: "Pass 2 rolls" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("2 rolls passed."));
    await waitFor(() => expect(within(rowOf(R1)).getByText("Ready")).toBeTruthy());
    expect(within(rowOf(R3)).getByText("Ready")).toBeTruthy();
    expect(within(rowOf(R2)).getByText("Waiting for inspection")).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: `Select roll ${R1}` })).toHaveProperty("disabled", true);
  });

  it("refuses a stale tick with the domain sentence and writes nothing", async () => {
    await plant();
    renderAs(<RollsPage />, "usr-meera");
    await screen.findByRole("table", { name: "Fabric rolls" });
    fireEvent.click(screen.getByRole("checkbox", { name: `Select roll ${R1}` }));
    fireEvent.click(screen.getByRole("checkbox", { name: `Select roll ${R3}` }));
    // roll 01 is passed elsewhere while this screen still shows it waiting
    await ledgerRepo.append(rollDecision({ code: R1, materialId: MAT, receiptId: "x", locationId: "loc-bhiwandi" }, "ready", { role: "qc", name: "Test" }, "2026-12-18T10:00:00.000Z", (await ledgerRepo.list(ALL)).items));
    fireEvent.click(screen.getByRole("button", { name: "Hold 2 rolls" }));
    await giveReason();
    expect(await screen.findByText("Roll GRN-000020-01 is ready, so it cannot be put on hold.")).toBeTruthy();
    const rows = balances((await ledgerRepo.list(ALL)).items, { skuId: MAT, lotId: R3 });
    expect(rows.filter((r) => r.qty > 0).map((r) => r.state)).toEqual(["awaiting-inspection"]);
  });

  it("shows warehouse users the sentence, no ticks and no buttons", async () => {
    await plant();
    renderAs(<RollsPage />, "usr-rajesh");
    await screen.findByRole("table", { name: "Fabric rolls" });
    expect(screen.getByText("Only quality control or the founder can pass, hold or reject rolls.")).toBeTruthy();
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
    expect(screen.queryByRole("button", { name: /^(Pass|Hold|Reject) / })).toBeNull();
  });
});

describe("Roll detail", () => {
  it("shows the facts, not issued yet, and the history; holding then passing re-reads the receipt line", async () => {
    const receipt = await plant();
    const qc = { role: "qc" as const, name: "Test" };
    for (const code of [R1, R3]) await ledgerRepo.append(rollDecision({ code, materialId: MAT, receiptId: receipt.id, locationId: "loc-bhiwandi" }, "ready", qc, "2026-12-18T10:00:00.000Z", (await ledgerRepo.list(ALL)).items));
    renderAs(<RollDetail id={R2} />, "usr-meera");
    expect(await screen.findByRole("heading", { name: `Roll ${R2}` })).toBeTruthy();
    expect(screen.getByText("DL-118")).toBeTruthy();
    expect(screen.getByText("Not issued yet.")).toBeTruthy();
    const history = within(screen.getByRole("table", { name: "Roll history" }));
    expect(history.getAllByRole("row")).toHaveLength(2); // header + the receipt row
    fireEvent.click(screen.getByRole("button", { name: "Hold" }));
    await giveReason("Shade difference");
    expect(await screen.findByText(/^On hold: Shade difference, since /)).toBeTruthy();
    await waitFor(async () => expect(await qcOf(receipt.id)).toBe("held"));
    expect(toast).toHaveBeenCalledWith("1 roll put on hold.");
    expect((await receiptRepo.get(receipt.id))!.history[0].text).toBe("Inspection · 1 roll put on hold");
    await waitFor(() => expect(screen.getByRole("button", { name: "Pass" })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Pass" }));
    await waitFor(async () => expect(await qcOf(receipt.id)).toBe("passed"));
    cleanup();
  });

  it("says when the roll does not exist", async () => {
    renderAs(<RollDetail id="GRN-999999-01" />, "usr-meera");
    expect(await screen.findByText("That roll does not exist.")).toBeTruthy();
  });
});

describe("Warehouse task for rolls", () => {
  it("counts 3 rolls to inspect and leaves roll metres out of the garment task", async () => {
    await plant();
    const ledger = (await ledgerRepo.list(ALL)).items;
    const empty = { warehouseId: "loc-bhiwandi", arrivals: [], receipts: [], ledger, transfers: [], batches: [], shipments: [], manifests: [], returns: [], counts: [] };
    const tasks = buildTasks(empty, { role: "qc" });
    expect(tasks.find((t) => t.id === "rolls")).toMatchObject({ title: "Fabric rolls to inspect", count: 3, unit: "rolls", href: "/stock/rolls" });
    const garments = buildTasks({ ...empty, ledger: ledger.filter((m) => !m.lotId) }, { role: "qc" });
    expect(tasks.find((t) => t.id === "qc")?.count).toBe(garments.find((t) => t.id === "qc")?.count); // roll metres add nothing
  });
});

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe("Fabric score (E32.4)", () => {
  it("shows the advice while typing, saves the check once, and asks for a note to pass over the limit", async () => {
    const receipt = await plant();
    renderAs(<RollDetail id={R1} />, "usr-meera");
    await screen.findByRole("heading", { name: `Roll ${R1}` });
    expect(screen.getByLabelText("Length (m)")).toHaveProperty("value", "100");
    type("Points", "72");
    type("Width (cm)", "150");
    expect(screen.getByText("48.00 points per 100 m². Over the limit of 40: reject is suggested.")).toBeTruthy();
    const update = vi.spyOn(receiptRepo, "update");
    fireEvent.click(screen.getByRole("button", { name: "Save check" }));
    fireEvent.click(screen.getByRole("button", { name: "Save check" }));
    expect(await screen.findByText(/^48\.00 points per 100 m² \(72 points/)).toBeTruthy();
    expect(update).toHaveBeenCalledTimes(1);
    update.mockRestore();

    fireEvent.click(screen.getByRole("button", { name: "Pass" }));
    const dialog = within(await screen.findByRole("dialog"));
    fireEvent.click(dialog.getByRole("button", { name: "Pass" }));
    expect(await dialog.findByText(`Roll ${R1} scores 48.00, over the limit. Add a note to pass it.`)).toBeTruthy();
    fireEvent.change(dialog.getByLabelText("Note"), { target: { value: "Used for linings" } });
    fireEvent.click(dialog.getByRole("button", { name: "Pass" }));
    await waitFor(async () => expect(await qcOf(receipt.id)).toBe("awaiting-inspection"));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("1 roll passed."));
    const passed = (await ledgerRepo.list(ALL)).items.filter((x) => x.lotId === R1 && x.state === "ready");
    expect(passed.map((x) => x.reason)).toEqual(["Used for linings"]);
  });

  it("says which of several ticked rolls needs a note, and the list shows its score", async () => {
    const receipt = await plant();
    const [line] = receipt.lines;
    const check = { points: 72, lengthM: 100, widthCm: 150, score: 48, at: "2026-12-26T09:00:00.000Z", by: "Meera Iyer" };
    await receiptRepo.update(receipt.id, { lines: [{ ...line!, rolls: line!.rolls!.map((r, i) => (i === 0 ? { ...r, check } : r)) }] });
    renderAs(<RollsPage />, "usr-meera");
    await screen.findByRole("table", { name: "Fabric rolls" });
    expect(within(rowOf(R1)).getByText("48.00")).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: `Select roll ${R1}` }));
    fireEvent.click(screen.getByRole("checkbox", { name: `Select roll ${R2}` }));
    fireEvent.click(screen.getByRole("button", { name: "Pass 2 rolls" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain(`roll ${R1} (48.00)`);
    expect(dialog.textContent).not.toContain(R2);
  });
});

describe("Open corrective action on a roll (E32.8)", () => {
  it("is offered only once the roll is held or rejected, filled in, and the action leads back to it", async () => {
    const receipt = await plant();
    renderAs(<RollDetail id={R1} />, "usr-meera");
    await screen.findByRole("heading", { name: `Roll ${R1}` });
    expect(screen.queryByRole("link", { name: "Open corrective action" })).toBeNull();
    cleanup();
    await ledgerRepo.append(rollDecision({ code: R1, materialId: MAT, receiptId: receipt.id, locationId: "loc-bhiwandi" }, "rejected", { role: "qc", name: "Test" }, "2026-12-18T10:00:00.000Z", (await ledgerRepo.list(ALL)).items, { defectTypeId: "def-fabric-hole" }));
    renderAs(<RollDetail id={R1} />, "usr-meera");
    const link = await screen.findByRole("link", { name: "Open corrective action" });
    const supplier = (await poRepo.get("po-in-000218"))!.supplierId;
    await waitFor(() => expect(link.getAttribute("href")).toBe(newActionHref({ supplier, problem: `Roll ${R1}: Hole or tear`, type: "roll", source: R1 })));
    expect(sourceHref({ type: "roll", id: R1 })).toBe(`/stock/rolls/view?id=${R1}`);
  });
});

describe("A roll bought in metres and kept in kilos", () => {
  it("shows the kilos beside the metres and prefills the check with the metres", async () => {
    const { id, lines } = await plant();
    const rolls = lines[0]!.rolls!.map((r) => ({ ...r, stockQty: 21.739 }));
    await receiptRepo.update(id, { lines: [{ ...lines[0]!, stock: { qty: 65.217, uom: "kg" }, rolls }] });
    renderAs(<RollDetail id={R1} />, "usr-meera");
    expect(await screen.findByText("21.739 kg (100 m)")).toBeTruthy();
    expect(screen.getByLabelText("Length (m)")).toHaveProperty("value", "100");
  });
});
