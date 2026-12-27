// E40.2 edges: "Rejected, still here" totals each unit by itself, in the unit the goods went into stock in.
import type { NewMovement } from "@enzi/domain/stock/ledger";
import { screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { receiptRepo } from "@/src/modules/buying/receipts/data";
import { ledgerRepo } from "../ledger/data";
import { InspectionQueue } from "./inspection-queue";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

beforeEach(() => localStorage.clear());

const jersey = { poLineId: "po-in-000218-l1", materialId: "mat-jer-ember", uom: "m", qty: 300, qc: "rejected" };
const rolls = (stockQty?: number) => [1, 2, 3].map(() => ({ qty: 100, dyeLot: "DL-118", ...(stockQty ? { stockQty } : {}) }));

/** A posted receipt with these lines, and goods of it already rejected. */
async function plant(number: string, lines: object[], rejected: [skuId: string, qty: number, lotId?: string][]) {
  const r = await receiptRepo.create({
    number, status: "posted", poId: "po-in-000218", locationId: "loc-bhiwandi", receivedOn: "2026-12-18", receivedBy: "Test", notes: "", history: [], lines,
  } as never);
  await ledgerRepo.append(
    rejected.flatMap(([skuId, qty, lotId]): NewMovement[] => {
      const row = { at: "2026-12-20T09:00:00.000Z", by: "Test", skuId, locationId: "loc-bhiwandi", ownerId: "co-in", refType: "receipt", refId: r.id, ...(lotId ? { lotId } : {}) };
      return [
        { ...row, kind: "receipt", state: "awaiting-inspection", qty },
        { ...row, kind: "state-change", state: "awaiting-inspection", qty: -qty },
        { ...row, kind: "state-change", state: "rejected", qty },
      ];
    }),
  );
}

it("adds converted rolls in kilos, keeps metres and pieces apart, and leaves an old receipt in metres", async () => {
  const twill = { poLineId: "po-in-000218-l1", materialId: "mat-twl-sage", uom: "m", qty: 60, qc: "rejected" };
  const joggers = { poLineId: "po-in-000218-l1", materialId: "mat-gar-drift-jogger", uom: "pcs", qty: 3, qc: "rejected", sizes: [{ size: "M", qty: 3 }] };
  await plant("GRN-009001", [{ ...jersey, stock: { qty: 65.217, uom: "kg" }, rolls: rolls(21.739) }, twill, joggers], [
    ["mat-jer-ember", 21.739, "GRN-009001-01"],
    ["mat-jer-ember", 21.739, "GRN-009001-02"],
    ["mat-twl-sage", 60],
    ["sku-flex-jogger-charcoal-m", 3],
  ]);
  await plant("GRN-009002", [{ ...jersey, rolls: rolls() }], [["mat-jer-ember", 100, "GRN-009002-01"]]);
  // converted without rolls: the unit comes from the line
  await plant("GRN-009003", [{ ...jersey, stock: { qty: 65.217, uom: "kg" } }], [["mat-jer-ember", 65.217]]);

  renderAs(<InspectionQueue />, "usr-meera");
  const table = within(await screen.findByRole("table", { name: "Rejected, still here" }));
  const amounts = (number: string) => within(table.getByRole("rowheader", { name: number }).closest("tr")!).getAllByRole("cell")[0]!.textContent!.split(", ").sort();
  expect(amounts("GRN-009001")).toEqual(["3 pcs", "43.48 kg", "60 m"]); // 2 x 21.739 = 43.478
  expect(amounts("GRN-009002")).toEqual(["100 m"]);
  expect(amounts("GRN-009003")).toEqual(["65.22 kg"]);
});
