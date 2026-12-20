// E21.3: the transfer detail makes the tax invoice at Dispatch, refuses when an e-way bill is missing, and links the invoice.
import { combinedPickRows } from "@enzi/domain/warehouse/transfer-batch";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "@enzi/ui";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { BatchDetail } from "../../warehouse/transfer-batches/batch-detail";
import { confirmBatchPicked, saveCartons, transferBatchRepo } from "../../warehouse/transfer-batches/data";
import { makeTransferDoc, saveEwb, transferDocRepo } from "../../warehouse/transfer-docs/data";
import { ledgerRepo } from "../ledger/data";
import { styleRepo } from "../styles/data";
import { transferRepo } from "./data";
import { TransferDetail } from "./transfer-detail";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams("") }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const WH = { id: "usr-rajesh", name: "Rajesh Patil", role: "warehouse" as const };
const ALLM = { pageSize: Number.MAX_SAFE_INTEGER };

async function pick(ids: string[]) {
  const b = await transferBatchRepo.create({ number: "TB-000001", transferIds: ids, dispatchDay: "Fri", status: "open" } as never);
  const ts = await Promise.all(ids.map(async (id) => (await transferRepo.get(id))!));
  const r = combinedPickRows(ts, (await ledgerRepo.list(ALLM)).items, "loc-bhiwandi", "co-in");
  const rows = r.rows.map((x) => ({ skuId: x.skuId, ...(x.binId ? { binId: x.binId } : {}), ...(x.lotId ? { lotId: x.lotId } : {}), needed: x.qty, picked: x.qty }));
  expect(await confirmBatchPicked({ batchId: b.id, rows, sales4w: [], user: WH })).toBeUndefined();
  for (const id of ids) {
    const t = (await transferRepo.get(id))!;
    await saveCartons(id, [{ code: `${t.number}-C1`, lines: t.lines.filter((l) => (l.pickedQty ?? 0) > 0).map((l) => ({ skuId: l.skuId, qty: l.pickedQty! })) }]);
  }
  return b;
}
const docs = async () => (await transferDocRepo.list(ALLM)).items;
const dear = async () => {
  for (const s of (await styleRepo.list(ALLM)).items) await styleRepo.update(s.id, { cost: 10000 } as never);
};

beforeEach(() => {
  localStorage.clear();
  vi.mocked(toast).mockClear();
});

describe("transfer detail dispatch", () => {
  it("TR-000005 is dispatched and ST27-000001 exists", async () => {
    await pick(["tr-seed-5"]);
    renderAs(<TransferDetail id="tr-seed-5" />, "usr-rajesh");
    fireEvent.click(await screen.findByRole("button", { name: "Dispatch" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("TR-000005 is on its way."));
    expect((await docs()).map((d) => d.number)).toEqual(["ST27-000001"]);
  });

  it("a triple click makes one invoice and one dispatch", async () => {
    await pick(["tr-seed-5"]);
    renderAs(<TransferDetail id="tr-seed-5" />, "usr-rajesh");
    const button = await screen.findByRole("button", { name: "Dispatch" });
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(toast).toHaveBeenCalledWith("TR-000005 is on its way."));
    expect(await docs()).toHaveLength(1);
    expect(vi.mocked(toast).mock.calls.filter((c) => c[0] === "TR-000005 is on its way.")).toHaveLength(1);
    expect((await transferRepo.get("tr-seed-5"))!.status).toBe("dispatched");
  });

  it("over ₹50,000 with no e-way bill is refused with an alert and a toast, and the transfer stays picked; after the invoice is complete it dispatches", async () => {
    await pick(["tr-seed-5"]);
    await dear();
    renderAs(<TransferDetail id="tr-seed-5" />, "usr-rajesh");
    fireEvent.click(await screen.findByRole("button", { name: "Dispatch" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/^TR-000005 is worth ₹[\d,]+, over ₹50,000, so it needs an e-way bill\./);
    expect(toast).toHaveBeenCalledWith(alert.textContent);
    expect((await transferRepo.get("tr-seed-5"))!.status).toBe("picked");
    expect(await docs()).toEqual([]);

    const made = await makeTransferDoc("tr-seed-5", WH);
    expect(made.ok).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Dispatch" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Enter the vehicle number, distance and e-way bill number on ST27-000001 before dispatch. It is over ₹50,000, so it needs an e-way bill.");
    expect((await transferRepo.get("tr-seed-5"))!.status).toBe("picked");

    expect((await saveEwb("tr-seed-5", { vehicleNo: "MH04AB1234", distanceKm: 100, ewbNo: "123456789012" }, WH)).ok).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Dispatch" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("TR-000005 is on its way."));
    expect((await transferRepo.get("tr-seed-5"))!.status).toBe("dispatched");
    expect(await docs()).toHaveLength(1);
  });

  it("TR-000004 (same GSTIN) dispatches with no invoice", async () => {
    await pick(["tr-seed-4"]);
    renderAs(<TransferDetail id="tr-seed-4" />, "usr-rajesh");
    fireEvent.click(await screen.findByRole("button", { name: "Dispatch" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("TR-000004 is on its way."));
    expect(await docs()).toEqual([]);
  });
});

describe("Tax invoice links", () => {
  it("shows on TR-000005, not on TR-000004", async () => {
    const a = renderAs(<TransferDetail id="tr-seed-5" />, "usr-rajesh");
    expect(await screen.findByRole("link", { name: "Tax invoice" })).toHaveAttribute("href", "/warehouse/transfer-docs/view?id=tr-seed-5");
    a.unmount();
    renderAs(<TransferDetail id="tr-seed-4" />, "usr-rajesh");
    await screen.findByText("TR-000004");
    expect(screen.queryByRole("link", { name: "Tax invoice" })).toBeNull();
  });

  it("shows on the batch screen for each transfer that crosses GSTINs", async () => {
    const b = await pick(["tr-seed-4", "tr-seed-5", "tr-seed-6", "tr-seed-7"]);
    renderAs(<BatchDetail id={b.id} />, "usr-rajesh");
    await screen.findAllByRole("link", { name: "Tax invoice" });
    expect(screen.getAllByRole("link", { name: "Tax invoice" }).map((a) => a.getAttribute("href")).sort()).toEqual([
      "/warehouse/transfer-docs/view?id=tr-seed-5",
      "/warehouse/transfer-docs/view?id=tr-seed-6",
      "/warehouse/transfer-docs/view?id=tr-seed-7",
    ]);
  });
});
