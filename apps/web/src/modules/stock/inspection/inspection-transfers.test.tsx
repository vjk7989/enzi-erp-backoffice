import { balances } from "@enzi/domain/stock/ledger";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { receiptRepo } from "@/src/modules/buying/receipts/data";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { ledgerRepo } from "../ledger/data";
import { transferRepo } from "../transfers/data";
import { InspectionQueue } from "./inspection-queue";
import { giveReason } from "./test-utils";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

beforeEach(() => localStorage.clear());

const ALL = { pageSize: 100_000 };
const sku = "sku-flex-jogger-charcoal-xs";

describe("inspection of transferred pieces", () => {
  it("rejects pieces that were put away in a bin, and notes it on the transfer only", async () => {
    const t = await transferRepo.create({
      number: "TR-009999", fromLocationId: "loc-kavya", toLocationId: "loc-test", ownerId: "co-in", lines: [{ skuId: sku, qty: 3 }],
      status: "received", requestedBy: "x", requestedAt: "2026-12-01T00:00:00.000Z", receivedAt: "2026-12-02T00:00:00.000Z", history: [],
    });
    const at = "2026-12-02T00:00:00.000Z";
    const base = { at, by: "x", skuId: sku, locationId: "loc-test", ownerId: "co-in", state: "awaiting-inspection" as const };
    await ledgerRepo.append([
      { ...base, qty: 3, kind: "opening", refType: "transfer", refId: t.id },
      { ...base, qty: -3, kind: "bin-move", refType: "bin-move", refId: "p" },
      { ...base, qty: 3, kind: "bin-move", refType: "bin-move", refId: "p", binId: "B1" },
    ]);
    const receipts = await receiptRepo.list(ALL);

    renderAs(<InspectionQueue />, "usr-meera");
    const table = within(await screen.findByRole("table", { name: /TR-009999/ }));
    fireEvent.click(table.getByRole("button", { name: /^Reject / }));
    await giveReason();

    await waitFor(async () => expect((await transferRepo.get(t.id))!.history.at(-1)?.text).toBe("Inspection · 3 to rejected"));
    const rows = balances((await ledgerRepo.list(ALL)).items, { skuId: sku, locationId: "loc-test" });
    expect(rows).toEqual([expect.objectContaining({ state: "rejected", qty: 3 })]);
    expect((await receiptRepo.list(ALL)).items).toEqual(receipts.items);
  });
});
