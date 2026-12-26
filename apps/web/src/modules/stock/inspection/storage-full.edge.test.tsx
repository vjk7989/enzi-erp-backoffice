// E37.2 edges: the screens that write stock say in plain words that the storage is full, and change nothing.
import { toast } from "@enzi/ui";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AUDIT_KEY } from "@/src/data/local-store";
import { poRepo } from "@/src/modules/buying/purchase-orders/data";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { receiptRepo } from "@/src/modules/buying/receipts/data";
import { ReceiptDetail } from "@/src/modules/buying/receipts/receipt-detail";
import { ledgerRepo } from "../ledger/data";
import { transferRepo } from "../transfers/data";
import { InspectionQueue } from "./inspection-queue";
import { giveReason } from "./test-utils";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: Object.assign(vi.fn(), { error: vi.fn() }) }));

const ALL = { pageSize: 100_000 };
const STORE = "enzi:v1:stock-movements";
const FULL = "This browser's storage is full. Export what you need, then reset the demo data.";
const real = Storage.prototype.setItem;
const fill = (key: string) =>
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, v: string) {
    if (k === key) throw new DOMException("full", "QuotaExceededError");
    real.call(this, k, v);
  });

// In a browser every DOMException is an Error. Vitest's jsdom takes it from another realm, where `instanceof Error` is false.
const jsdomParent = Object.getPrototypeOf(DOMException.prototype) as object;
beforeAll(() => void Object.setPrototypeOf(DOMException.prototype, Error.prototype));
afterAll(() => void Object.setPrototypeOf(DOMException.prototype, jsdomParent));
beforeEach(() => {
  localStorage.clear();
  vi.mocked(toast).mockClear();
});
afterEach(() => vi.restoreAllMocks());

describe("storage full on a stock screen", () => {
  it("posting a receipt shows the sentence; the receipt stays a draft and the order is unchanged", async () => {
    const po = (await poRepo.list(ALL)).items.find((p) => p.number === "PO-IN-000211")!;
    const draft = (await receiptRepo.list(ALL)).items.find((r) => r.poId === po.id && r.status === "draft")!;
    const stock = (await ledgerRepo.list(ALL)).items;
    renderAs(<ReceiptDetail id={draft.id} />);
    fireEvent.click(await screen.findByRole("button", { name: "Post this receipt" }));
    const dialog = await screen.findByRole("alertdialog");
    fill(AUDIT_KEY);
    fireEvent.click(within(dialog).getByRole("button", { name: "Post this receipt" }));
    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect(toast).toHaveBeenCalledWith(FULL);
    expect(await receiptRepo.get(draft.id)).toEqual(draft);
    expect(await poRepo.get(po.id)).toEqual(po);
    expect((await ledgerRepo.list(ALL)).items).toEqual(stock);
  });

  it("an inspection decision shows the sentence; the pieces still wait and the transfer has no note", async () => {
    const skuId = "sku-flex-jogger-charcoal-xs";
    const t = await transferRepo.create({
      number: "TR-009999", fromLocationId: "loc-kavya", toLocationId: "loc-test", ownerId: "co-in", lines: [{ skuId, qty: 3 }],
      status: "received", requestedBy: "x", requestedAt: "2026-12-01T00:00:00.000Z", receivedAt: "2026-12-02T00:00:00.000Z", history: [],
    });
    await ledgerRepo.append([
      { at: "2026-12-02T00:00:00.000Z", by: "x", skuId, locationId: "loc-test", ownerId: "co-in", state: "awaiting-inspection", qty: 3, kind: "opening", refType: "transfer", refId: t.id },
    ]);
    const stock = (await ledgerRepo.list(ALL)).items;
    renderAs(<InspectionQueue />, "usr-meera");
    const table = within(await screen.findByRole("table", { name: /TR-009999/ }));
    fill(STORE);
    fireEvent.click(table.getByRole("button", { name: /^Reject / }));
    await giveReason();
    expect(await within(screen.getByRole("dialog")).findByText(FULL)).toBeInTheDocument();
    expect((await ledgerRepo.list(ALL)).items).toEqual(stock);
    expect((await transferRepo.get(t.id))!.history).toEqual([]);
  });
});
