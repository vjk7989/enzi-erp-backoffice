// E21.3 edges: the transfer detail and batch screens with tax invoices (rulings b-e, R7, R8, §4.3, the cross-track conditions).
import type { Actor } from "@enzi/domain/procurement/requisition";
import { combinedPickRows } from "@enzi/domain/warehouse/transfer-batch";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "@enzi/ui";
import seedUsers from "@/src/data/seed/users.json";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { BatchDetail } from "../../warehouse/transfer-batches/batch-detail";
import { confirmBatchPicked, saveCartons, transferBatchRepo } from "../../warehouse/transfer-batches/data";
import { makeTransferDoc, saveEwb, transferDocRepo } from "../../warehouse/transfer-docs/data";
import { ledgerRepo } from "../ledger/data";
import { skuLabel, styleRepo } from "../styles/data";
import { transferRepo } from "./data";
import { TransferDetail } from "./transfer-detail";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams("") }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const WH: Actor = { id: "usr-rajesh", name: "Warehouse user", role: "warehouse" };
const WH_NAME = seedUsers.find((u) => u.id === "usr-rajesh")!.name; // the session user's name, as the screen sees it
const ALLM = { pageSize: Number.MAX_SAFE_INTEGER };
const EWB = { vehicleNo: "MH04AB1234", distanceKm: 100, ewbNo: "123456789012" };
const R7_NO_DOC = /^TR-000005 is worth ₹[\d,]+, over ₹50,000, so it needs an e-way bill\. Open its tax invoice, make it, and enter the e-way bill before dispatch\.$/;

async function pick(ids: string[]) {
  const b = await transferBatchRepo.create({ number: "TB-000001", transferIds: ids, dispatchDay: "Fri", status: "open" } as never);
  const ts = await Promise.all(ids.map(async (id) => (await transferRepo.get(id))!));
  const r = combinedPickRows(ts, (await ledgerRepo.list(ALLM)).items, "loc-bhiwandi", "co-in");
  const rows = r.rows.map((x) => ({ skuId: x.skuId, ...(x.binId ? { binId: x.binId } : {}), ...(x.lotId ? { lotId: x.lotId } : {}), needed: x.qty, picked: x.qty }));
  expect(await confirmBatchPicked({ batchId: b.id, rows, sales4w: [], user: WH })).toBeUndefined();
  for (const id of ids) {
    const t = (await transferRepo.get(id))!;
    expect(await saveCartons(id, [{ code: `${t.number}-C1`, lines: t.lines.filter((l) => (l.pickedQty ?? 0) > 0).map((l) => ({ skuId: l.skuId, qty: l.pickedQty! })) }])).toBeUndefined();
  }
  return b;
}
const docs = async () => (await transferDocRepo.list(ALLM)).items;
const dear = async () => {
  for (const s of (await styleRepo.list(ALLM)).items) await styleRepo.update(s.id, { cost: 10000 } as never);
};
const status = async (id: string) => (await transferRepo.get(id))!.status;
const toasted = (text: string) => vi.mocked(toast).mock.calls.filter((c) => c[0] === text).length;

beforeEach(() => {
  localStorage.clear();
  vi.mocked(toast).mockClear();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-12-20T10:00:00+05:30"));
});
afterEach(() => vi.useRealTimers());

describe("transfer detail: a refused dispatch changes nothing (main's condition)", () => {
  it("over ₹50,000 with no doc: the transfer record, its history and the ledger are deep-equal to before, and no doc exists", async () => {
    await pick(["tr-seed-5"]);
    await dear();
    const before = { transfer: await transferRepo.get("tr-seed-5"), ledger: (await ledgerRepo.list(ALLM)).items };
    renderAs(<TransferDetail id="tr-seed-5" />, "usr-rajesh");
    fireEvent.click(await screen.findByRole("button", { name: "Dispatch" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(R7_NO_DOC);
    expect(await transferRepo.get("tr-seed-5")).toEqual(before.transfer);
    expect((await transferRepo.get("tr-seed-5"))!.history).toEqual(before.transfer!.history);
    expect((await ledgerRepo.list(ALLM)).items).toEqual(before.ledger);
    expect(await docs()).toEqual([]);
    expect(screen.getByRole("button", { name: "Dispatch" })).toBeInTheDocument();
  });

  it("the error goes away once the e-way bill is saved and the next Dispatch succeeds", async () => {
    await pick(["tr-seed-5"]);
    await dear();
    renderAs(<TransferDetail id="tr-seed-5" />, "usr-rajesh");
    fireEvent.click(await screen.findByRole("button", { name: "Dispatch" }));
    await screen.findByRole("alert");
    expect((await makeTransferDoc("tr-seed-5", WH)).ok).toBe(true);
    expect((await saveEwb("tr-seed-5", EWB, WH)).ok).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Dispatch" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("TR-000005 is on its way."));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(await status("tr-seed-5")).toBe("dispatched");
    expect((await docs()).map((d) => d.number)).toEqual(["ST27-000001"]);
  });
});

describe("transfer detail: rule (d) and the maker", () => {
  it("the doc is made, then dispatch is refused for an unpacked piece: the doc stays on the picked transfer; the retry reuses it", async () => {
    await pick(["tr-seed-5"]);
    const t = (await transferRepo.get("tr-seed-5"))!;
    const [first, ...rest] = t.lines.filter((l) => (l.pickedQty ?? 0) > 0);
    const short = [{ code: `${t.number}-C1`, lines: [{ skuId: first!.skuId, qty: first!.pickedQty! - 1 }, ...rest.map((l) => ({ skuId: l.skuId, qty: l.pickedQty! }))] }];
    expect(await saveCartons("tr-seed-5", short)).toBeUndefined();

    renderAs(<TransferDetail id="tr-seed-5" />, "usr-rajesh");
    fireEvent.click(await screen.findByRole("button", { name: "Dispatch" }));
    expect((await screen.findByRole("alert")).textContent).toBe(`Put every picked piece of ${skuLabel(first!.skuId, (await styleRepo.list(ALLM)).items)} into a carton before dispatch.`);
    expect(await status("tr-seed-5")).toBe("picked");
    const kept = await docs();
    expect(kept.map((d) => [d.transferId, d.number])).toEqual([["tr-seed-5", "ST27-000001"]]);
    expect(kept[0]!.madeBy).toBe(WH_NAME);

    expect(await saveCartons("tr-seed-5", [{ code: `${t.number}-C1`, lines: t.lines.filter((l) => (l.pickedQty ?? 0) > 0).map((l) => ({ skuId: l.skuId, qty: l.pickedQty! })) }])).toBeUndefined();
    fireEvent.click(screen.getByRole("button", { name: "Dispatch" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("TR-000005 is on its way."));
    expect(await docs()).toEqual(kept);
    expect((await docs()).some((d) => d.number === "ST27-000002")).toBe(false);
  });

  it("a dispatched cross-GSTIN transfer has no Dispatch button, keeps its one doc, and still shows the Tax invoice link", async () => {
    await pick(["tr-seed-5"]);
    renderAs(<TransferDetail id="tr-seed-5" />, "usr-rajesh");
    fireEvent.click(await screen.findByRole("button", { name: "Dispatch" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("TR-000005 is on its way."));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Dispatch" })).toBeNull());
    expect(screen.getByRole("link", { name: "Tax invoice" })).toHaveAttribute("href", "/warehouse/transfer-docs/view?id=tr-seed-5");
    expect(await docs()).toHaveLength(1);
  });

  it("same GSTIN over ₹50,000: TR-000004 dispatches with no doc and no link", async () => {
    await pick(["tr-seed-4"]);
    await dear();
    renderAs(<TransferDetail id="tr-seed-4" />, "usr-rajesh");
    fireEvent.click(await screen.findByRole("button", { name: "Dispatch" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("TR-000004 is on its way."));
    expect(await docs()).toEqual([]);
    expect(screen.queryByRole("link", { name: "Tax invoice" })).toBeNull();
  });
});

describe("transfer detail: who sees the link and the button (ruling e)", () => {
  it("a store user who can open the transfer sees no Tax invoice link and no Dispatch", async () => {
    await pick(["tr-seed-5"]);
    renderAs(<TransferDetail id="tr-seed-5" />, "usr-priya");
    await screen.findByText("TR-000005");
    expect(screen.queryByRole("link", { name: "Tax invoice" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Dispatch" })).toBeNull();
  });

  it("a finance user (stock yes, warehouse no) sees no Tax invoice link", async () => {
    renderAs(<TransferDetail id="tr-seed-5" />, "usr-farah");
    await screen.findByText("TR-000005");
    expect(screen.queryByRole("link", { name: "Tax invoice" })).toBeNull();
  });

  it("an auditor (warehouse yes, transfer.dispatch no) sees the link but cannot dispatch, so no doc is made", async () => {
    await pick(["tr-seed-5"]);
    renderAs(<TransferDetail id="tr-seed-5" />, "usr-anil");
    expect(await screen.findByRole("link", { name: "Tax invoice" })).toHaveAttribute("href", "/warehouse/transfer-docs/view?id=tr-seed-5");
    expect(screen.queryByRole("button", { name: "Dispatch" })).toBeNull();
    expect(await docs()).toEqual([]);
  });
});

describe("batch screen", () => {
  it("a triple click on Dispatch all gives one dispatch and one doc per transfer", async () => {
    const b = await pick(["tr-seed-5", "tr-seed-6", "tr-seed-7"]);
    renderAs(<BatchDetail id={b.id} />, "usr-rajesh");
    const button = await screen.findByRole("button", { name: "Dispatch all" });
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(toast).toHaveBeenCalledWith("TB-000001 is on its way."));
    await waitFor(async () => expect((await transferBatchRepo.get(b.id))!.status).toBe("dispatched"));
    expect(toasted("TB-000001 is on its way.")).toBe(1);
    expect(vi.mocked(toast).mock.calls.filter((c) => c[0] !== "TB-000001 is on its way.")).toEqual([]);
    const made = await docs();
    expect(made.map((d) => d.transferId).sort()).toEqual(["tr-seed-5", "tr-seed-6", "tr-seed-7"]);
    expect(made.every((d) => d.madeBy === WH_NAME)).toBe(true);
  });

  it("a refused Dispatch all shows the R7 sentence, makes no doc, and leaves the batch picked with its links", async () => {
    const b = await pick(["tr-seed-5", "tr-seed-6"]);
    await dear();
    renderAs(<BatchDetail id={b.id} />, "usr-rajesh");
    fireEvent.click(await screen.findByRole("button", { name: "Dispatch all" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(R7_NO_DOC);
    expect(await docs()).toEqual([]);
    expect((await transferBatchRepo.get(b.id))!.status).toBe("picked");
    expect(screen.getAllByRole("link", { name: "Tax invoice" }).map((a) => a.getAttribute("href")).sort()).toEqual([
      "/warehouse/transfer-docs/view?id=tr-seed-5",
      "/warehouse/transfer-docs/view?id=tr-seed-6",
    ]);
  });
});
