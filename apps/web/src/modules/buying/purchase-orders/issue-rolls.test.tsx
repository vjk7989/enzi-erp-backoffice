import { balances } from "@enzi/domain/stock/ledger";
import { receiptMovements } from "@enzi/domain/stock/receipt-stock";
import { rollDecision } from "@enzi/domain/stock/roll";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ledgerRepo } from "../../stock/ledger/data";
import { materialRepo } from "../materials/data";
import { receiptRepo } from "../receipts/data";
import { poRepo } from "./data";
import { PurchaseOrderDetail } from "./po-detail";
import { renderAs } from "./test-utils";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

const WO = "po-in-000222";
const MAT = "mat-jer-ember";
const [R1, R2, R3] = ["GRN-000020-01", "GRN-000020-02", "GRN-000020-03"];
const ALL = { pageSize: 100_000 };
const qc = { role: "qc" as const, name: "Test" };

/** Three rolls at Bhiwandi: 01 and 03 passed (shades A and B), 02 on hold. */
async function plant() {
  const receipt = await receiptRepo.create({
    number: "GRN-000020", status: "posted", poId: "po-in-000218", locationId: "loc-bhiwandi", receivedOn: "2026-12-18", receivedBy: "Test", notes: "",
    lines: [{ poLineId: "po-in-000218-l1", materialId: MAT, uom: "m", qty: 300, qc: "awaiting-inspection", rolls: [{ qty: 100, dyeLot: "DL-118", shade: "A" }, { qty: 100, dyeLot: "DL-118", shade: "A" }, { qty: 100, dyeLot: "DL-121", shade: "B" }] }],
    history: [],
  } as never);
  const materials = (await materialRepo.list({ pageSize: 10_000 })).items;
  await ledgerRepo.append(receiptMovements(receipt, "co-in", materials as never, "Test", "2026-12-18T09:00:00.000Z"));
  for (const [code, to] of [[R1, "ready"], [R3, "ready"], [R2, "held"]] as const) {
    await ledgerRepo.append(rollDecision({ code, materialId: MAT, receiptId: receipt.id, locationId: "loc-bhiwandi" }, to, qc, "2026-12-18T10:00:00.000Z", (await ledgerRepo.list(ALL)).items, { defectTypeId: "def-shade-difference" }));
  }
}

async function openDialog() {
  renderAs(<PurchaseOrderDetail id={WO} />, "usr-rajesh");
  fireEvent.click(await screen.findByRole("button", { name: "Issue materials" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(within(dialog).getByLabelText("From"), { target: { value: "loc-bhiwandi" } });
  return dialog;
}
const press = (dialog: HTMLElement) => fireEvent.click(within(dialog).getByRole("button", { name: /^Issue$/ }));

beforeEach(() => localStorage.clear());

describe("issue by roll", () => {
  it("offers the ready rolls with what is left and a shade note, and leaves out the roll on hold", async () => {
    await plant();
    const dialog = await openDialog();
    const group = await within(dialog).findByRole("group", { name: "Rolls of FAB-JER-EMB · Single jersey 180 gsm · Ember" });
    expect(within(group).getByText("100 m left · lot DL-118 · shade A")).toBeInTheDocument();
    expect(within(group).getByText("100 m left · lot DL-121 · shade B")).toBeInTheDocument();
    expect(within(dialog).queryByLabelText(`Issue roll ${R2}`)).not.toBeInTheDocument();
    expect(within(dialog).getByLabelText(`Quantity from roll ${R1}`)).toHaveValue("100");
    fireEvent.click(within(dialog).getByLabelText(`Issue roll ${R1}`));
    fireEvent.click(within(dialog).getByLabelText(`Issue roll ${R3}`));
    expect(within(dialog).getByText("Rolls of 2 shades: A, B. Ask the factory to cut each shade separately.")).toBeInTheDocument();
  });

  it("issues a whole roll and part of another: the roll is used up, the other keeps what is left, and the list names the rolls", async () => {
    await plant();
    const dialog = await openDialog();
    await within(dialog).findByLabelText(`Issue roll ${R1}`);
    fireEvent.click(within(dialog).getByLabelText(`Issue roll ${R1}`));
    fireEvent.click(within(dialog).getByLabelText(`Issue roll ${R3}`));
    fireEvent.change(within(dialog).getByLabelText(`Quantity from roll ${R3}`), { target: { value: "70" } });
    press(dialog);
    await waitFor(async () => expect((await poRepo.get(WO))?.issues).toHaveLength(1));
    const issue = (await poRepo.get(WO))!.issues![0];
    expect(issue.lines).toEqual([{ materialId: MAT, qty: 100, lotId: R1 }, { materialId: MAT, qty: 70, lotId: R3 }]);
    const ledger = (await ledgerRepo.list(ALL)).items;
    expect(balances(ledger, { skuId: MAT, lotId: R1, locationId: "loc-bhiwandi" }).filter((b) => b.qty > 0)).toEqual([]);
    expect(balances(ledger, { skuId: MAT, lotId: R3, locationId: "loc-bhiwandi" }).find((b) => b.qty > 0)).toMatchObject({ state: "ready", qty: 30 });
    expect(ledger.filter((x) => x.kind === "transfer-in" && x.refId === WO).map((x) => x.lotId).sort()).toEqual([R1, R3]); // ADR-252
    expect(await screen.findByText(new RegExp(`roll ${R1}`))).toBeInTheDocument();
  });

  it("refuses more than a roll has left with its sentence and writes nothing", async () => {
    await plant();
    const dialog = await openDialog();
    fireEvent.click(await within(dialog).findByLabelText(`Issue roll ${R3}`));
    fireEvent.change(within(dialog).getByLabelText(`Quantity from roll ${R3}`), { target: { value: "100.5" } });
    press(dialog);
    expect(await within(dialog).findByText(`Roll ${R3} has 100 m left; issue at most that.`)).toBeInTheDocument();
    expect((await poRepo.get(WO))?.issues).toBeUndefined();
    expect(balances((await ledgerRepo.list(ALL)).items, { skuId: MAT, lotId: R3, locationId: "loc-bhiwandi" }).find((b) => b.qty > 0)).toMatchObject({ qty: 100 });
  });
});
