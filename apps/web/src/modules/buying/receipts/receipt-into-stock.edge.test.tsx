// E40.2 edges: "Into stock" stands only on a line that was converted; everything else on the receipt stays in the order's unit.
import { screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { renderAs } from "../purchase-orders/test-utils";
import { receiptRepo } from "./data";
import { ReceiptDetail } from "./receipt-detail";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

beforeEach(() => localStorage.clear());

const line = (materialId: string, qty: number, o: object = {}) => ({ poLineId: "po-in-000218-l1", materialId, uom: "m", qty, qc: "awaiting-inspection", ...o });
const plant = (...lines: object[]) =>
  receiptRepo.create({
    number: "GRN-000020", status: "posted", poId: "po-in-000218", locationId: "loc-bhiwandi", receivedOn: "2026-12-18", receivedBy: "Test", notes: "", history: [], lines,
  } as never);
const rolls = [1, 2, 3].map(() => ({ qty: 100, dyeLot: "DL-118" }));

it("is shown with 3 decimals on the converted line alone, and the rolls stay in metres", async () => {
  const { id } = await plant(line("mat-jer-ember", 300, { stock: { qty: 65.217, uom: "kg" }, rolls: rolls.map((r) => ({ ...r, stockQty: 21.739 })) }), line("mat-twl-sage", 60));
  renderAs(<ReceiptDetail id={id} />, "usr-rajesh");
  const into = await screen.findAllByText(/^Into stock:/);
  expect(into.map((e) => e.textContent)).toEqual(["Into stock: 65.217 kg"]);
  expect(into[0]!.parentElement).toHaveTextContent(/^300 mInto stock/);
  expect(into[0]!.closest("tr")).toHaveTextContent(/jersey/i);
  const roll = screen.getByRole("link", { name: "GRN-000020-01" }).closest("tr")!;
  expect(within(roll).getByText("100 m")).toBeTruthy();
  expect(roll).not.toHaveTextContent("kg");
});

it("is absent on an old receipt of the same cloth", async () => {
  const { id } = await plant(line("mat-jer-ember", 300, { rolls }));
  renderAs(<ReceiptDetail id={id} />, "usr-rajesh");
  await screen.findByRole("link", { name: "GRN-000020-01" });
  expect(screen.queryByText(/Into stock/)).toBeNull();
});
