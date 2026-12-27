// E40.2 edges on screen: the check length comes from the metres measured, and the roll page and list show the kilos kept.
import { receiptMovements } from "@enzi/domain/stock/receipt-stock";
import { fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { materialRepo } from "@/src/modules/buying/materials/data";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { receiptRepo } from "@/src/modules/buying/receipts/data";
import { ledgerRepo } from "../ledger/data";
import { RollDetail } from "./roll-detail";
import { RollsPage } from "./rolls-page";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const R1 = "GRN-000020-01";

type Kept = { stockQty: number; stockUom: "m" | "kg" };
/** A posted receipt of one roll waiting for inspection; `kept` is what it was converted to. */
async function plant(materialId: string, qty: number, uom: "m" | "kg", kept?: Kept) {
  const receipt = await receiptRepo.create({
    number: "GRN-000020", status: "posted", poId: "po-in-000218", locationId: "loc-bhiwandi", receivedOn: "2026-12-18", receivedBy: "Test", notes: "", history: [],
    lines: [
      {
        poLineId: "po-in-000218-l1", materialId, uom, qty, qc: "awaiting-inspection",
        ...(kept ? { stock: { qty: kept.stockQty, uom: kept.stockUom } } : {}),
        rolls: [{ qty, dyeLot: "DL-118", ...(kept ? { stockQty: kept.stockQty } : {}) }],
      },
    ],
  } as never);
  const materials = (await materialRepo.list({ pageSize: 10_000 })).items;
  await ledgerRepo.append(receiptMovements(receipt, "co-in", materials as never, "Test", "2026-12-18T09:00:00.000Z"));
}
const openRoll = async () => {
  renderAs(<RollDetail id={R1} />, "usr-meera");
  await screen.findByRole("heading", { name: `Roll ${R1}` });
};
const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
/** The value beside a label in the facts of the roll. */
const fact = (label: string) => screen.getByText(label, { selector: "dt" }).nextElementSibling!.textContent;

beforeEach(() => localStorage.clear());

describe("4-point check of a roll kept in another unit", () => {
  it("bought in metres, kept in kilos: 100 m is filled in, and 72 points at 150 cm score 48 as before", async () => {
    await plant("mat-jer-ember", 100, "m", { stockQty: 21.739, stockUom: "kg" });
    await openRoll();
    expect(field("Length (m)").value).toBe("100");
    fireEvent.change(field("Points"), { target: { value: "72" } });
    fireEvent.change(field("Width (cm)"), { target: { value: "150" } });
    expect(screen.getByText("48.00 points per 100 m². Over the limit of 40: reject is suggested.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save check" }));
    expect(await screen.findByText(/^48\.00 points per 100 m² \(72 points, 100 m × 150 cm\)/)).toBeTruthy();
    expect(fact("Received")).toBe("21.739 kg (100 m)");
  });

  it.each([
    ["kept in kilos", "mat-jer-ember", undefined],
    ["kept in metres", "mat-twl-sage", { stockQty: 100, stockUom: "m" }],
  ] as [string, string, Kept | undefined][])("bought in kilos, %s: nobody measured metres, so the length is empty", async (_, materialId, kept) => {
    await plant(materialId, 25, "kg", kept);
    await openRoll();
    expect(field("Length (m)").value).toBe("");
    expect(fact("Received")).toBe(kept ? "100 m (25 kg)" : "25 kg");
  });
});

describe("the rolls list", () => {
  it.each([
    ["converted", { stockQty: 21.739, stockUom: "kg" }, "21.74 kg"],
    ["old", undefined, "100 m"],
  ] as [string, Kept | undefined, string][])("%s roll: left and received are in one unit, to 2 decimals", async (_, kept, text) => {
    await plant("mat-jer-ember", 100, "m", kept);
    renderAs(<RollsPage />, "usr-meera");
    const row = (await screen.findByRole("link", { name: R1 })).closest("tr")!;
    expect(within(row).getAllByText(text)).toHaveLength(2);
  });
});
