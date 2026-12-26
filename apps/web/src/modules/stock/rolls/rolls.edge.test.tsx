import type { Movement, NewMovement } from "@enzi/domain/stock/ledger";
import { rollDecision } from "@enzi/domain/stock/roll";
import { receiptMovements } from "@enzi/domain/stock/receipt-stock";
import { toast } from "@enzi/ui";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { materialRepo } from "@/src/modules/buying/materials/data";
import { poRepo } from "@/src/modules/buying/purchase-orders/data";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { receiptRepo } from "@/src/modules/buying/receipts/data";
import { buildTasks, type TaskData } from "@/src/modules/warehouse/tasks/build";
import { giveReason } from "../inspection/test-utils";
import { ledgerRepo } from "../ledger/data";
import { RollDetail } from "./roll-detail";
import { RollsPage } from "./rolls-page";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const ALL = { pageSize: 100_000 };
const MAT = "mat-jer-ember";
const AT = "loc-bhiwandi";
const R1 = "GRN-000020-01";
const R2 = "GRN-000020-02";
const R3 = "GRN-000020-03";
const R6 = "Only quality control or the founder can pass, hold or reject rolls.";
const QC = { role: "qc" as const, name: "Test" };

/** A posted receipt of 300 m in 3 rolls at Bhiwandi (R2 worked example), written through the repos like posting does. */
async function plant() {
  const receipt = await receiptRepo.create({
    number: "GRN-000020",
    status: "posted",
    poId: "po-in-000218",
    locationId: AT,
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
          { qty: 100, dyeLot: "DL-118" },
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

/** Decides a roll straight through the domain (as another screen would). */
async function decideNow(receiptId: string, code: string, to: "ready" | "held" | "rejected") {
  const ledger = (await ledgerRepo.list(ALL)).items;
  await ledgerRepo.append(rollDecision({ code, materialId: MAT, receiptId, locationId: AT }, to, QC, "2026-12-18T10:00:00.000Z", ledger, { defectTypeId: "def-stain" }));
}

/** Takes a ready roll's whole length out of the warehouse, so it reads "Used up". */
async function useUp(code: string) {
  const out: NewMovement = { at: "2026-12-18T11:00:00.000Z", skuId: MAT, locationId: AT, lotId: code, state: "ready", ownerId: "co-in", qty: -100, kind: "transfer-out", refType: "purchase-order", refId: "po-in-000218", by: "Test" };
  await ledgerRepo.append([out]);
}

const box = (code: string) => screen.getByRole("checkbox", { name: `Select roll ${code}` }) as HTMLInputElement;
const rowOf = (code: string) => screen.getByRole("link", { name: code }).closest("tr")!;
const codesShown = () => screen.queryAllByRole("link", { name: /^GRN-000020-\d\d$/ }).map((a) => a.textContent);
const chip = (name: string) => fireEvent.click(screen.getByRole("radio", { name }));
const line = async (id: string) => (await receiptRepo.get(id))!.lines[0];

async function openList(user = "usr-meera") {
  renderAs(<RollsPage />, user);
  return within(await screen.findByRole("table", { name: "Fabric rolls" }));
}

beforeEach(() => {
  localStorage.clear();
  vi.mocked(toast).mockClear();
});

describe("Fabric rolls list (§4.4)", () => {
  it("shows the header, the empty text with no rolls, and no table", async () => {
    renderAs(<RollsPage />, "usr-meera");
    expect(await screen.findByText("No fabric rolls yet. Record rolls on a fabric receipt line.")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Fabric rolls" })).toBeTruthy();
    expect(screen.getByText("Every fabric roll received, with its dye lot, shade and quality check. Only passed rolls can be issued to a factory.")).toBeTruthy();
    expect(screen.queryByRole("table", { name: "Fabric rolls" })).toBeNull();
  });

  it("each chip filters to its state; In stock is waiting + ready + on hold; Used up and All", async () => {
    const r = await plant();
    await decideNow(r.id, R1, "ready");
    await decideNow(r.id, R2, "rejected");
    await decideNow(r.id, R3, "ready");
    await useUp(R3);
    await openList();
    expect(screen.getByRole("radio", { name: "In stock" }).getAttribute("aria-checked")).toBe("true");
    expect(codesShown()).toEqual([R1]);
    chip("Waiting for inspection");
    await waitFor(() => expect(codesShown()).toEqual([]));
    expect(screen.getByText("No roll matches this filter.")).toBeTruthy();
    chip("Rejected");
    await waitFor(() => expect(codesShown()).toEqual([R2]));
    chip("Used up");
    await waitFor(() => expect(codesShown()).toEqual([R3]));
    expect(within(rowOf(R3)).getByText("Used up")).toBeTruthy();
    chip("On hold");
    await waitFor(() => expect(codesShown()).toEqual([]));
    chip("All");
    await waitFor(() => expect(codesShown()).toEqual([R1, R2, R3]));
    expect(box(R2).disabled).toBe(true); // rejected cannot be ticked
    expect(box(R3).disabled).toBe(true); // used up cannot be ticked
  });

  it("shows the row facts: material code + label, shade or Not set, place, receipt link, roll link", async () => {
    const r = await plant();
    await openList();
    const row = within(rowOf(R2));
    expect(row.getByText("FAB-JER-EMB · Single jersey 180 gsm · Ember")).toBeTruthy();
    expect(row.getByText("DL-118")).toBeTruthy();
    expect(row.getByText("Not set")).toBeTruthy();
    expect(row.getByText("Bhiwandi warehouse")).toBeTruthy();
    expect(row.getByRole("link", { name: R2 }).getAttribute("href")).toBe(`/stock/rolls/view?id=${R2}`);
    expect(row.getByRole("link", { name: "GRN-000020" }).getAttribute("href")).toContain(`receipts/view?id=${encodeURIComponent(r.id)}`);
    expect(within(rowOf(R1)).getByText("A")).toBeTruthy();
  });

  it("ticks only waiting or held rows; a ready row cannot be ticked", async () => {
    const r = await plant();
    await decideNow(r.id, R1, "held");
    await decideNow(r.id, R2, "ready");
    await openList();
    chip("All");
    await waitFor(() => expect(codesShown()).toHaveLength(3));
    expect(box(R1).disabled).toBe(false); // on hold
    expect(box(R2).disabled).toBe(true); // ready
    expect(box(R3).disabled).toBe(false); // waiting
  });

  it("buttons appear only with a tick and read singular for 1 and plural for N", async () => {
    await plant();
    await openList();
    expect(screen.queryByText(R6)).toBeNull(); // QC does not get the R6 sentence
    expect(screen.queryByRole("button", { name: /^(Pass|Hold|Reject) \d/ })).toBeNull();
    fireEvent.click(box(R1));
    expect(screen.getByRole("button", { name: "Pass 1 roll" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Hold 1 roll" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reject 1 roll" })).toBeTruthy();
    fireEvent.click(box(R2));
    fireEvent.click(box(R3));
    expect(screen.getByRole("button", { name: "Pass 3 rolls" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Hold 3 rolls" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reject 3 rolls" })).toBeTruthy();
    fireEvent.click(box(R1));
    fireEvent.click(box(R2));
    fireEvent.click(box(R3));
    expect(screen.queryByRole("button", { name: /^(Pass|Hold|Reject) \d/ })).toBeNull();
  });

  it("holding 1 roll toasts '1 roll put on hold.', the line reads held, one history line", async () => {
    const r = await plant();
    await decideNow(r.id, R1, "ready");
    await decideNow(r.id, R3, "ready");
    await openList();
    fireEvent.click(box(R2));
    fireEvent.click(screen.getByRole("button", { name: "Hold 1 roll" }));
    await giveReason();
    await waitFor(() => expect(toast).toHaveBeenCalledWith("1 roll put on hold."));
    await waitFor(() => expect(within(rowOf(R2)).getByText("On hold")).toBeTruthy());
    expect((await line(r.id)).qc).toBe("held");
    const history = (await receiptRepo.get(r.id))!.history;
    expect(history.map((h) => h.text)).toEqual(["Inspection · 1 roll put on hold"]);
    expect(screen.queryByRole("button", { name: /^Hold \d/ })).toBeNull(); // ticks cleared
  });

  it("rejecting 3 rolls toasts '3 rolls rejected.', the line reads rejected, exactly one history line", async () => {
    const r = await plant();
    await openList();
    for (const c of [R1, R2, R3]) fireEvent.click(box(c));
    fireEvent.click(screen.getByRole("button", { name: "Reject 3 rolls" }));
    await giveReason();
    await waitFor(() => expect(toast).toHaveBeenCalledWith("3 rolls rejected."));
    expect((await line(r.id)).qc).toBe("rejected");
    expect((await receiptRepo.get(r.id))!.history.map((h) => h.text)).toEqual(["Inspection · 3 rolls rejected"]);
  });

  it("passing 1 of 3 toasts '1 roll passed.'; the line stays waiting while others wait (mixed)", async () => {
    const r = await plant();
    await openList();
    fireEvent.click(box(R1));
    fireEvent.click(screen.getByRole("button", { name: "Pass 1 roll" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("1 roll passed."));
    expect((await line(r.id)).qc).toBe("awaiting-inspection");
    expect((await receiptRepo.get(r.id))!.history[0].text).toBe("Inspection · 1 roll passed");
  });

  it("held rolls go to ready and to rejected from the list; the line then reads passed", async () => {
    const r = await plant();
    for (const c of [R1, R2, R3]) await decideNow(r.id, c, "held");
    await openList();
    fireEvent.click(box(R1));
    fireEvent.click(box(R2));
    fireEvent.click(screen.getByRole("button", { name: "Pass 2 rolls" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("2 rolls passed."));
    await waitFor(() => expect(within(rowOf(R1)).getByText("Ready")).toBeTruthy());
    expect((await line(r.id)).qc).toBe("held"); // R3 still held
    fireEvent.click(box(R3));
    fireEvent.click(screen.getByRole("button", { name: "Reject 1 roll" }));
    await giveReason();
    await waitFor(() => expect(toast).toHaveBeenCalledWith("1 roll rejected."));
    await waitFor(async () => expect((await line(r.id)).qc).toBe("passed"));
    expect((await receiptRepo.get(r.id))!.history.map((h) => h.text)).toEqual(["Inspection · 1 roll rejected", "Inspection · 2 rolls passed"]);
  });

  it("all-or-none: a stale tick (roll used up meanwhile) shows the R3 sentence, writes nothing, keeps the ticks", async () => {
    const r = await plant();
    await decideNow(r.id, R3, "held");
    await openList();
    fireEvent.click(box(R1));
    fireEvent.click(box(R3));
    // roll 03 is passed and used up elsewhere while this screen still shows it on hold
    await decideNow(r.id, R3, "ready");
    await useUp(R3);
    const before = (await ledgerRepo.list(ALL)).items.length;
    fireEvent.click(screen.getByRole("button", { name: "Pass 2 rolls" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(`Roll ${R3} has no stock left.`));
    expect(screen.getByText(`Roll ${R3} has no stock left.`)).toBeTruthy();
    expect((await ledgerRepo.list(ALL)).items.length).toBe(before);
    const rec = (await receiptRepo.get(r.id))!;
    expect(rec.history).toEqual([]);
    expect(rec.lines[0].qc).toBe("awaiting-inspection");
    expect(toast).not.toHaveBeenCalledWith("2 rolls passed.");
  });

  it("R6: warehouse and store users see the rolls with the sentence, no ticks and no buttons", async () => {
    await plant();
    for (const user of ["usr-rajesh", "usr-priya"]) {
      const table = await openList(user);
      expect(table.getAllByText("Waiting for inspection")).toHaveLength(3);
      expect(screen.getByText(R6)).toBeTruthy();
      expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
      expect(screen.queryByRole("button", { name: /^(Pass|Hold|Reject)/ })).toBeNull();
      cleanup();
    }
  });
});

describe("Roll detail (§4.5)", () => {
  it("shows the header, the facts, the links, Not issued yet and Pass/Hold/Reject on a waiting roll", async () => {
    const r = await plant();
    renderAs(<RollDetail id={R2} />, "usr-meera");
    expect(await screen.findByRole("heading", { name: `Roll ${R2}` })).toBeTruthy();
    expect(screen.getByText("FAB-JER-EMB · Single jersey 180 gsm · Ember")).toBeTruthy();
    for (const label of ["State", "Left", "Received", "Dye lot", "Shade", "Place", "Receipt", "Purchase order", "Received on"]) expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    expect(screen.getByText("Not set")).toBeTruthy();
    expect(screen.getByText("Bhiwandi warehouse")).toBeTruthy();
    expect(screen.getByRole("link", { name: "GRN-000020" }).getAttribute("href")).toContain(`receipts/view?id=${encodeURIComponent(r.id)}`);
    expect(screen.getByRole("link", { name: "PO-IN-000218" }).getAttribute("href")).toContain("purchase-orders/view?id=po-in-000218");
    expect(screen.getByText("Not issued yet.")).toBeTruthy();
    // a waiting roll offers all three decisions
    expect(screen.getAllByRole("button", { name: /^(Pass|Hold|Reject)$/ }).map((b) => b.textContent)).toEqual(["Pass", "Hold", "Reject"]);
  });

  it("a held roll offers Pass and Reject only; rejecting it toasts and re-reads the line", async () => {
    const r = await plant();
    for (const c of [R1, R2, R3]) await decideNow(r.id, c, c === R1 ? "held" : "ready");
    renderAs(<RollDetail id={R1} />, "usr-meera");
    await screen.findByRole("heading", { name: `Roll ${R1}` });
    expect(screen.getAllByRole("button", { name: /^(Pass|Hold|Reject)$/ }).map((b) => b.textContent)).toEqual(["Pass", "Reject"]);
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    await giveReason();
    await waitFor(() => expect(toast).toHaveBeenCalledWith("1 roll rejected."));
    await waitFor(async () => expect((await line(r.id)).qc).toBe("passed"));
    expect((await receiptRepo.get(r.id))!.history.map((h) => h.text)).toEqual(["Inspection · 1 roll rejected"]);
  });

  it("ready, rejected and used-up rolls offer no decision", async () => {
    const r = await plant();
    await decideNow(r.id, R1, "ready");
    await decideNow(r.id, R2, "rejected");
    await decideNow(r.id, R3, "ready");
    await useUp(R3);
    for (const code of [R1, R2, R3]) {
      const view = renderAs(<RollDetail id={code} />, "usr-sujith");
      await screen.findByRole("heading", { name: `Roll ${code}` });
      expect(screen.queryByRole("button", { name: /^(Pass|Hold|Reject)$/ })).toBeNull();
      view.unmount();
    }
  });

  it("Roll history lists the receipt row and each state-change row of this roll only", async () => {
    const r = await plant();
    await decideNow(r.id, R1, "held");
    await decideNow(r.id, R2, "ready");
    renderAs(<RollDetail id={R1} />, "usr-meera");
    const history = within(await screen.findByRole("table", { name: "Roll history" }));
    expect(history.getAllByRole("row")).toHaveLength(4); // header + receipt + state-change pair
    expect(history.getByText("Receipt")).toBeTruthy();
    expect(history.getAllByText("State change")).toHaveLength(2);
  });

  it("Issued to work orders lists a PO issue line with this roll's lot, linked", async () => {
    await plant();
    const po = (await poRepo.get("po-in-000218"))!;
    await poRepo.update(po.id, { issues: [{ id: "iss-t1", lines: [{ materialId: MAT, qty: 40, lotId: R3 }, { materialId: MAT, qty: 5 }], by: "Rajesh", at: "2026-12-18T12:00:00.000Z" }] } as never);
    renderAs(<RollDetail id={R3} />, "usr-meera");
    const issued = within(await screen.findByRole("table", { name: "Issued to work orders" }));
    expect(issued.getAllByRole("row")).toHaveLength(2); // header + the one roll line (loose line left out)
    expect(issued.getByRole("link", { name: "PO-IN-000218" }).getAttribute("href")).toContain("purchase-orders/view?id=po-in-000218");
    expect(issued.getByText("Rajesh")).toBeTruthy();
    expect(screen.queryByText("Not issued yet.")).toBeNull();
  });

  it("R6: a warehouse user sees no Pass, Hold or Reject on a waiting roll", async () => {
    await plant();
    renderAs(<RollDetail id={R1} />, "usr-rajesh");
    await screen.findByRole("heading", { name: `Roll ${R1}` });
    expect(screen.queryByRole("button", { name: /^(Pass|Hold|Reject)$/ })).toBeNull();
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
  });

  it("R6: a warehouse user sees the R6 sentence on the detail too", async () => {
    await plant();
    renderAs(<RollDetail id={R1} />, "usr-rajesh");
    await screen.findByRole("heading", { name: `Roll ${R1}` });
    expect(screen.getByText(R6)).toBeTruthy();
  });

  it("an unknown id (and an empty id) shows 'That roll does not exist.' with a way back", async () => {
    await plant();
    const view = renderAs(<RollDetail id="GRN-000020-04" />, "usr-meera");
    expect(await screen.findByText("That roll does not exist.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Back to fabric rolls" }).getAttribute("href")).toBe("/stock/rolls");
    view.unmount();
    renderAs(<RollDetail id="" />, "usr-meera");
    expect(await screen.findByText("That roll does not exist.")).toBeTruthy();
  });
});

describe("Warehouse tasks (§4.7)", () => {
  let n = 0;
  const mv = (skuId: string, locationId: string, qty: number, extra: Partial<Movement> = {}): Movement => ({
    id: `m${++n}`,
    at: "2026-12-18T09:00:00.000Z",
    skuId,
    locationId,
    state: "awaiting-inspection",
    ownerId: "co-in",
    qty,
    kind: "receipt",
    by: "Test",
    createdAt: "",
    updatedAt: "",
    ...extra,
  });
  const data = (ledger: Movement[]): TaskData => ({ warehouseId: AT, arrivals: [], receipts: [], ledger, transfers: [], batches: [], shipments: [], manifests: [], returns: [], counts: [] });
  const task = (ledger: Movement[], user: Parameters<typeof buildTasks>[1], id: string) => buildTasks(data(ledger), user).find((t) => t.id === id);

  it("counts distinct waiting roll lots (not metres or owner rows) at the user's place only", () => {
    const ledger = [
      mv(MAT, AT, 100, { lotId: R1 }),
      mv(MAT, AT, 60, { lotId: R2 }),
      mv(MAT, AT, 40, { lotId: R2, ownerId: "co-sg" }), // same roll, second balance row
      mv(MAT, AT, 100, { lotId: R3, state: "held" }), // on hold: not waiting
    ];
    expect(task(ledger, { role: "qc" }, "rolls")).toMatchObject({ title: "Fabric rolls to inspect", count: 2, unit: "rolls", href: "/stock/rolls", group: "Receiving" });

    // only the user's place
    const two = [mv(MAT, AT, 100, { lotId: R1 }), mv(MAT, "loc-store-bandra", 100, { lotId: "GRN-000021-01" })];
    expect(task(two, { role: "qc", locationId: AT }, "rolls")?.count).toBe(1);
    expect(task(two, { role: "qc", locationId: "loc-store-bandra" }, "rolls")?.count).toBe(1);
    expect(task(two, { role: "qc", locationId: "loc-elsewhere" }, "rolls")).toBeUndefined();
    expect(task(two, { role: "founder" }, "rolls")?.count).toBe(2);
  });

  it("is absent at 0, for material without a lot, and without stock.release", () => {
    const ledger = [mv(MAT, AT, 100, { lotId: R1 })];
    expect(task([], { role: "qc" }, "rolls")).toBeUndefined();
    expect(task([mv(MAT, AT, 100)], { role: "qc" }, "rolls")).toBeUndefined(); // loose fabric, no roll
    expect(task([mv(MAT, AT, 100, { lotId: R1 }), mv(MAT, AT, -100, { lotId: R1 })], { role: "qc" }, "rolls")).toBeUndefined();
    expect(task(ledger, { role: "warehouse" }, "rolls")).toBeUndefined();
    expect(task(ledger, { role: "store", locationId: AT }, "rolls")).toBeUndefined();
  });

  it("'Stock awaiting inspection' counts garment pieces only, absent when only material waits; AC 7 via the repos", async () => {
    const garments = [mv("sku-ember-tee-m", AT, 12), mv("sku-ember-tee-l", AT, 8, { lotId: "LOT-1" })];
    const material = [mv(MAT, AT, 100, { lotId: R1 }), mv("mat-trim-label", AT, 500)];
    expect(task([...garments, ...material], { role: "qc" }, "qc")).toMatchObject({ title: "Stock awaiting inspection", count: 20, unit: "pieces" });
    expect(task(material, { role: "qc" }, "qc")).toBeUndefined();

    // AC 7 through the repos: 3 rolls for QC at Bhiwandi, roll metres add nothing to the garment task
    await plant();
    const ledger = (await ledgerRepo.list(ALL)).items;
    expect(task(ledger, { role: "qc", locationId: AT }, "rolls")?.count).toBe(3);
    const withRolls = task(ledger, { role: "qc" }, "qc")?.count;
    const without = task(ledger.filter((m) => m.skuId !== MAT), { role: "qc" }, "qc")?.count;
    expect(withRolls).toBe(without);
  });
});

describe("bulk pass after a row went away (E38.3)", () => {
  it("the next rolls move up unticked, and the next pass takes only the roll ticked then", async () => {
    const r = await plant();
    await openList();
    chip("Waiting for inspection");
    fireEvent.click(box(R1));
    fireEvent.click(screen.getByRole("button", { name: "Pass 1 roll" }));
    await waitFor(() => expect(codesShown()).toEqual([R2, R3]));
    expect([box(R2).checked, box(R3).checked]).toEqual([false, false]);

    fireEvent.click(box(R3));
    expect([box(R2).checked, box(R3).checked]).toEqual([false, true]);
    fireEvent.click(await screen.findByRole("button", { name: "Pass 1 roll" }));
    await waitFor(() => expect(codesShown()).toEqual([R2]));
    const ready = (await ledgerRepo.list(ALL)).items.filter((m) => m.refId === r.id && m.state === "ready" && m.qty > 0).map((m) => m.lotId);
    expect(ready.sort()).toEqual([R1, R3]);
  });
});
