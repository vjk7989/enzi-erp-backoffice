// E32.4 edges: the 4-point check on the roll page and the note rule on the roll page and the list.
import type { RollCheck } from "@enzi/domain/procurement/receipt";
import { fabricScore } from "@enzi/domain/stock/fabric-score";
import { receiptMovements } from "@enzi/domain/stock/receipt-stock";
import { rollDecision } from "@enzi/domain/stock/roll";
import { toast } from "@enzi/ui";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { savePolicy } from "@/src/data/policies";
import { materialRepo } from "@/src/modules/buying/materials/data";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { receiptRepo } from "@/src/modules/buying/receipts/data";
import { ledgerRepo } from "../ledger/data";
import { RollDetail } from "./roll-detail";
import { RollsPage } from "./rolls-page";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: Object.assign(vi.fn(), { error: vi.fn() }) }));

const ALL = { pageSize: 100_000 };
const MAT = "mat-jer-ember";
const R1 = "GRN-000020-01";
const R2 = "GRN-000020-02";
const R3 = "GRN-000020-03";
const QC = { role: "qc" as const, name: "Test" };
const ASK = `Roll ${R1} scores 48.00, over the limit. Add a note to pass it.`;
const FULL = "This browser's storage is full. Export what you need, then reset the demo data.";

/** A saved check on 100 m × 150 cm: 72 points score 48, 60 score 40. */
const checkOf = (points: number): RollCheck => ({ points, lengthM: 100, widthCm: 150, score: (fabricScore(points, 100, 150) as { score: number }).score, at: "2026-12-26T09:00:00.000Z", by: "Asha Rao" });

/** A posted receipt of 3 waiting rolls of 100 at Bhiwandi; `points` gives a roll its saved check. */
async function plant(points: (number | undefined)[] = [], uom: "m" | "kg" = "m") {
  const rolls = [0, 1, 2].map((i) => ({ qty: 100, dyeLot: "DL-118", ...(points[i] === undefined ? {} : { check: checkOf(points[i]) }) }));
  const receipt = await receiptRepo.create({
    number: "GRN-000020", status: "posted", poId: "po-in-000218", locationId: "loc-bhiwandi", receivedOn: "2026-12-18", receivedBy: "Test", notes: "", history: [],
    lines: [{ poLineId: "po-in-000218-l1", materialId: MAT, uom, qty: 300, qc: "awaiting-inspection", rolls }],
  } as never);
  const materials = (await materialRepo.list({ pageSize: 10_000 })).items;
  await ledgerRepo.append(receiptMovements(receipt, "co-in", materials as never, "Test", "2026-12-18T09:00:00.000Z"));
  return receipt.id;
}
const checks = async (id: string) => (await receiptRepo.get(id))!.lines[0]!.rolls!.map((r) => r.check);
/** Stores a check without telling the open screen, as another browser tab would. */
async function checkElsewhere(id: string, index: number, points: number) {
  const { lines } = (await receiptRepo.get(id))!;
  await receiptRepo.update(id, { lines: lines.map((l) => ({ ...l, rolls: l.rolls!.map((r, i) => (i === index ? { ...r, check: checkOf(points) } : r)) })) });
}
const passElsewhere = async (id: string, code: string) =>
  ledgerRepo.append(rollDecision({ code, materialId: MAT, receiptId: id, locationId: "loc-bhiwandi" }, "ready", QC, "2026-12-26T10:00:00.000Z", (await ledgerRepo.list(ALL)).items));
/** Rolls now ready, with the note of the pass. */
const passed = async () => Object.fromEntries((await ledgerRepo.list(ALL)).items.filter((m) => m.lotId?.startsWith("GRN-000020") && m.state === "ready").map((m) => [m.lotId, m.reason]));
const setLimit = (value: number) => act(async () => expect(await savePolicy("quality.fabricPointsLimit", value, { role: "founder" })).toBeUndefined());

const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const type = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });
const rowOf = (code: string) => screen.getByRole("link", { name: code }).closest("tr")!;
const dialogOf = async () => within(await screen.findByRole("dialog"));
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

async function openRoll(code = R1, user = "usr-meera") {
  const view = renderAs(<RollDetail id={code} />, user);
  await screen.findByRole("heading", { name: `Roll ${code}` });
  return view;
}
async function openList(...ticked: string[]) {
  renderAs(<RollsPage />, "usr-meera");
  await screen.findByRole("table", { name: "Fabric rolls" });
  for (const code of ticked) fireEvent.click(screen.getByRole("checkbox", { name: `Select roll ${code}` }));
}

beforeEach(() => {
  localStorage.clear();
  vi.mocked(toast).mockClear();
});
afterEach(() => vi.restoreAllMocks());

describe("the check on the roll page", () => {
  it("fills the length in only for a roll in metres, and a saved check opens with its own numbers, 0 points included", async () => {
    await plant([undefined, 0]);
    let view = await openRoll(R1); // no check yet, as on every old receipt
    expect([field("Points").value, field("Length (m)").value, field("Width (cm)").value]).toEqual(["", "100", ""]);
    expect(screen.queryByText("Fabric score")).toBeNull();
    view.unmount();
    view = await openRoll(R2);
    expect([field("Points").value, field("Length (m)").value, field("Width (cm)").value]).toEqual(["0", "100", "150"]);
    expect(screen.getByText("0.00 points per 100 m². Within the limit of 40: pass is suggested.")).toBeTruthy();
    view.unmount();
    localStorage.clear();
    await plant([], "kg");
    await openRoll(R1);
    expect(field("Length (m)").value).toBe("");
  });

  it("refuses missing, zero, negative and unreadable numbers with a sentence and stores nothing; a new check then replaces the old", async () => {
    const id = await plant([72]);
    await openRoll();
    const cases = [["Points", "", "Enter the points, 0 or more."], ["Points", "-1", "Enter the points, 0 or more."], ["Length (m)", "0", "Enter a length above 0."], ["Width (cm)", "abc", "Enter a width above 0."]] as const;
    for (const [label, value, sentence] of cases) {
      const good = field(label).value;
      type(label, value);
      press("Save check");
      expect(await screen.findByRole("alert"), `${label} "${value}"`).toHaveTextContent(sentence);
      type(label, good);
      expect(screen.queryByRole("alert")).toBeNull();
    }
    expect(await checks(id)).toEqual([checkOf(72), undefined, undefined]);
    expect(toast).not.toHaveBeenCalled();

    type("Points", "60");
    press("Save check");
    expect(await screen.findByText(/^40\.00 points per 100 m² \(60 points, 100 m × 150 cm\), Meera/)).toBeTruthy();
    expect((await checks(id)).map((c) => c && [c.points, c.score])).toEqual([[60, 40], undefined, undefined]);
  });

  it("is not offered to the warehouse or on a decided roll, but its score still shows", async () => {
    const id = await plant([60, 60]);
    await passElsewhere(id, R2);
    for (const [code, user] of [[R1, "usr-rajesh"], [R2, "usr-meera"]] as const) {
      const view = await openRoll(code, user);
      expect(screen.getByText(/^40\.00 points per 100 m² \(60 points/)).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Save check" }), code).toBeNull();
      view.unmount();
    }
  });

  it("a failed save shows its sentence and keeps the numbers: storage full, then the roll decided elsewhere", async () => {
    const id = await plant();
    await openRoll();
    type("Points", "72");
    type("Width (cm)", "150");
    const update = vi.spyOn(receiptRepo, "update").mockRejectedValueOnce(new DOMException(FULL, "QuotaExceededError"));
    press("Save check");
    expect(await screen.findByRole("alert")).toHaveTextContent(FULL);
    update.mockRestore();
    await passElsewhere(id, R1);
    press("Save check"); // the first failure does not block the next try
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(`Roll ${R1} is already decided.`));
    expect([field("Points").value, field("Width (cm)").value]).toEqual(["72", "150"]);
    expect(await checks(id)).toEqual([undefined, undefined, undefined]);
    expect(toast).not.toHaveBeenCalled();
  });
});

describe("passing over the limit", () => {
  it("the open roll page follows the policy both ways and leaves the saved score alone; within the new limit it passes without a note", async () => {
    const id = await plant([72]);
    await openRoll();
    expect(screen.getByText("48.00 points per 100 m². Over the limit of 40: reject is suggested.")).toBeTruthy();
    await setLimit(48);
    expect(screen.getByText("48.00 points per 100 m². Within the limit of 48: pass is suggested.")).toBeTruthy();
    await setLimit(47);
    expect(screen.getByText("48.00 points per 100 m². Over the limit of 47: reject is suggested.")).toBeTruthy();
    press("Pass");
    (await dialogOf()).getByLabelText("Note");
    press("Cancel");
    await closed();
    expect(await passed()).toEqual({});
    await setLimit(48);
    press("Pass");
    await waitFor(() => expect(toast).toHaveBeenCalledWith("1 roll passed."));
    expect(await passed()).toEqual({ [R1]: undefined });
    expect((await checks(id))[0]).toEqual(checkOf(72));
  });

  it("a check stored elsewhere after the page loaded still asks for the note, which then shows in Roll history", async () => {
    const id = await plant();
    await openRoll();
    await checkElsewhere(id, 0, 72);
    press("Pass"); // the page still shows no check, so it tries the one-click pass
    await waitFor(() => expect(toast).toHaveBeenCalledWith(ASK));
    expect(await passed()).toEqual({});
    await screen.findByText(/^48\.00 points per 100 m² \(72 points/); // read again after the refusal
    press("Pass");
    const dialog = await dialogOf();
    fireEvent.change(dialog.getByLabelText("Note"), { target: { value: " Linings only " } });
    fireEvent.click(dialog.getByRole("button", { name: "Pass" }));
    await closed();
    expect(await passed()).toEqual({ [R1]: "Linings only" });
    const history = within(screen.getByRole("table", { name: "Roll history" }));
    await waitFor(() => expect(history.getAllByText("Linings only")).toHaveLength(2));
  });

  it("the list shows each score; several pass together, all or none, and only the rolls over the limit keep the note", async () => {
    const id = await plant([72, 60]);
    await openList(R1, R2, R3);
    expect(within(rowOf(R1)).getByText("48.00")).toBeTruthy();
    expect(within(rowOf(R2)).getByText("40.00")).toBeTruthy();
    expect(within(rowOf(R3)).getByText("—")).toBeTruthy();
    press("Pass 3 rolls");
    const dialog = await dialogOf();
    fireEvent.change(dialog.getByLabelText("Note"), { target: { value: "   " } });
    fireEvent.click(dialog.getByRole("button", { name: "Pass" }));
    expect(await dialog.findByText(ASK)).toBeTruthy();
    expect(await passed()).toEqual({});
    expect((await receiptRepo.get(id))!.history).toEqual([]);
    fireEvent.change(dialog.getByLabelText("Note"), { target: { value: "Linings only" } });
    fireEvent.click(dialog.getByRole("button", { name: "Pass" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("3 rolls passed."));
    expect(await passed()).toEqual({ [R1]: "Linings only", [R2]: undefined, [R3]: undefined });
  });

  it("on the list, a check stored elsewhere refuses the whole pass; the next try asks for the note", async () => {
    const id = await plant();
    await openList(R1, R2);
    await checkElsewhere(id, 0, 72);
    press("Pass 2 rolls");
    expect(await screen.findByText(ASK)).toBeTruthy();
    expect(await passed()).toEqual({});
    await waitFor(() => expect(within(rowOf(R1)).getByText("48.00")).toBeTruthy());
    press("Pass 2 rolls");
    expect((await screen.findByRole("dialog")).textContent).toContain(`roll ${R1} (48.00)`);
  });
});
