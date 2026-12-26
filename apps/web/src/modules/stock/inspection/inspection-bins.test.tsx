import { balances } from "@enzi/domain/stock/ledger";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { receiptRepo } from "@/src/modules/buying/receipts/data";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { ledgerRepo } from "../ledger/data";
import { InspectionQueue } from "./inspection-queue";
import { giveReason } from "./test-utils";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

beforeEach(() => localStorage.clear());

const XL = "sku-flex-jogger-charcoal-xl"; // GRN-000018: 40 held
const ALL = { pageSize: 100_000 };

describe("QC release of stock that sits in a bin", () => {
  it("rejects held stock that putaway put in a bin: it returns to receiving, is rejected, and nothing stays held", async () => {
    // the putaway seed already holds these 40 in returns bin R-01-01
    renderAs(<InspectionQueue />, "usr-meera");
    const table = within(await screen.findByRole("table", { name: /GRN-000018/ }));
    fireEvent.click(within(table.getByRole("rowheader", { name: /Charcoal · XL$/ }).closest("tr")!).getByRole("button", { name: /^Reject / }));
    await giveReason();
    await waitFor(async () => {
      const rows = balances((await ledgerRepo.list(ALL)).items, { skuId: XL, locationId: "loc-bhiwandi" });
      expect(rows.find((r) => r.state === "rejected")).toMatchObject({ qty: 40 });
    });
    const rows = balances((await ledgerRepo.list(ALL)).items, { skuId: XL, locationId: "loc-bhiwandi" });
    expect(rows.filter((r) => r.state === "held" && r.qty !== 0)).toEqual([]);
    expect(rows.find((r) => r.binId === "R-01-01" && r.qty !== 0)).toBeUndefined();
    expect((await receiptRepo.get("rcp-000018"))!.history[0].text).toBe("Inspection · 40 to rejected");
  });
});
