import { screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { transferRepo } from "../../stock/transfers/data";
import { transferDocRepo } from "./data";
import { TransferDocList } from "./transfer-doc-list";

const party = (gstin: string, stateCode: string, state: string, locationId: string) => ({ gstin, state, stateCode, legalName: "Demo Apparel Pvt Ltd", address: "1 Demo Road", locationId });
const doc = (transferId: string, transferNumber: string, number: string, over: Record<string, unknown> = {}) => ({
  transferId,
  transferNumber,
  number,
  kind: "tax-invoice" as const,
  date: "2026-12-18",
  from: party("27AAEZD1234A1Z5", "27", "Maharashtra", "loc-wh"),
  to: party("07AAEZD1234A1Z6", "07", "Delhi", "loc-store"),
  lines: [{ skuId: "sku-flex-jogger-charcoal-m", hsn: "6109", qty: 10, rate: 1120, gstPct: 5, taxable: 11200, igst: 560 }],
  taxable: 11200,
  igst: 560,
  total: 11760,
  ewb: {},
  madeBy: "usr-rajesh",
  ...over,
});
const seed = (d: ReturnType<typeof doc>) => transferDocRepo.createWithId(d.transferId, d as never);

beforeEach(() => localStorage.clear());

describe("Transfer tax invoice list", () => {
  it("an empty store shows the empty state", async () => {
    renderAs(<TransferDocList />, "usr-rajesh");
    expect(await screen.findByText("No tax invoices for transfers yet.")).toBeInTheDocument();
    expect(screen.getByText("They are made when a transfer to another GSTIN is dispatched.")).toBeInTheDocument();
  });

  it("lists newest first with totals, the e-way bill number, the link, and Void for a cancelled transfer", async () => {
    await seed(doc("tr-seed-5", "TR-000005", "ST27-000001", { taxable: 22680, igst: 1134, total: 23814, ewb: { ewbNo: "123456789012" } }));
    await seed(doc("tr-seed-6", "TR-000006", "ST27-000002", { taxable: 28200, igst: 1410, total: 29610 }));
    await transferRepo.update("tr-seed-6", { status: "cancelled" } as never);
    renderAs(<TransferDocList />, "usr-rajesh");
    const table = await screen.findByRole("table", { name: "2 tax invoices" });
    const rows = within(table).getAllByRole("row").filter((r) => r.querySelector("td"));
    expect(rows.map((r) => r.querySelector("td")!.textContent)).toEqual(["ST27-000002", "ST27-000001"]);
    expect(within(rows[0]!).getByText("Void")).toBeInTheDocument();
    expect(within(rows[0]!).getByText("₹29,610.00")).toBeInTheDocument();
    expect(within(rows[1]!).getByText("₹23,814.00")).toBeInTheDocument();
    expect(within(rows[1]!).getByText("₹1,134.00")).toBeInTheDocument();
    expect(within(rows[1]!).getByText("123456789012")).toBeInTheDocument();
    expect(within(rows[1]!).queryByText("Void")).toBeNull();
    expect(within(rows[1]!).getByRole("link", { name: "ST27-000001" })).toHaveAttribute("href", "/warehouse/transfer-docs/view?id=tr-seed-5");
  });

  it("a store user gets AccessDenied", async () => {
    await seed(doc("tr-seed-5", "TR-000005", "ST27-000001"));
    renderAs(<TransferDocList />, "usr-priya");
    expect(await screen.findByText(/Warehouse/)).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByText("ST27-000001")).toBeNull();
  });
});
