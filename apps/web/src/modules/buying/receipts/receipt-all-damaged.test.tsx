import { fireEvent, screen, waitFor } from "@testing-library/react";
import { postReceipt as journalFor } from "@enzi/domain/finance/post-buying";
import { receiptProblems } from "@enzi/domain/procurement/receipt";
import { incomingState, notArrived } from "@enzi/domain/warehouse/incoming";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ledgerRepo } from "../../stock/ledger/data";
import { ReceiveGoods } from "../../handheld/receive-goods/receive-goods";
import { poRepo } from "../purchase-orders/data";
import { renderAs } from "../purchase-orders/test-utils";
import { incomingRepo } from "../shipments/data";
import { receiptRepo } from "./data";
import { ReceiptDetail } from "./receipt-detail";
import { ReceiptForm } from "./receipt-form";

let search = "";
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams(search) }));

const ALL = { pageSize: 10_000 };

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  localStorage.clear();
  search = "";
});

/** 1,000 m ordered at the seed rate, nothing received, not yet at the gate. */
async function order() {
  const base = (await poRepo.get("po-in-000212"))!;
  const line = { ...base.lines[0]!, id: "po-x-l1", uom: "m" as const, qty: 1000, receivedQty: 0 };
  return poRepo.createWithId("po-x", { ...base, number: "PO-IN-900001", status: "shipped", lines: [line] });
}
const posted = async () => (await receiptRepo.list(ALL)).items.find((r) => r.poId === "po-x" && r.status === "posted");

/** Nothing good, stock and order untouched. */
async function nothingMoved(damaged: number) {
  const rc = (await posted())!;
  expect(rc.lines[0]).toMatchObject({ qty: 0, damagedQty: damaged });
  expect((await ledgerRepo.list(ALL)).items.filter((m) => m.refId === rc.id)).toHaveLength(0);
  const po = (await poRepo.get("po-x"))!;
  expect(po.status).toBe("shipped");
  expect(po.lines[0]!.receivedQty).toBe(0);
  return { rc, po };
}

describe("a delivery that arrived wholly broken", () => {
  it("posts at the desk: no stock, no journal, the order unchanged, and the claim proposes damaged x rate", async () => {
    await order();
    search = "po=po-x";
    renderAs(<ReceiptForm />);
    fireEvent.change(await screen.findByLabelText("Quantity received, line 1"), { target: { value: "0" } });
    fireEvent.change(screen.getByLabelText("Shipped per dispatch note, line 1"), { target: { value: "40" } });
    fireEvent.change(screen.getByLabelText("Damaged, line 1"), { target: { value: "40" } });
    fireEvent.click(screen.getByRole("button", { name: "Post this receipt" }));
    await waitFor(async () => expect(await posted()).toBeDefined(), { timeout: 5000 });
    const { rc, po } = await nothingMoved(40);

    const book = { companyId: po.companyId, currency: po.currency };
    expect(journalFor({ receipt: rc, po, garmentIds: new Set(), books: [book], rates: [] } as never)).toEqual({ drafts: [] });

    renderAs(<ReceiptDetail id={rc.id} />);
    fireEvent.click(await screen.findByRole("button", { name: /claim/i }));
    const value = Math.round(40 * po.lines[0]!.rate * (1 - (po.lines[0]!.discountPct ?? 0) / 100) * 100) / 100;
    expect(await screen.findByDisplayValue(String(value))).toBeInTheDocument();
  }, 20_000);

  it("posts on the handheld, and its shipment reads Received with nothing on the way", async () => {
    await order();
    const seed = (await incomingRepo.get("ish-seed-1"))!;
    await incomingRepo.createWithId("ish-x", { ...seed, number: "ISH-900001", lines: [{ poId: "po-x", poLineId: "po-x-l1", qty: 2 }] });
    const { arrivalRepo } = await import("../../warehouse/arrivals/data");
    const arrival = (await arrivalRepo.get("arr-seed-2"))!;
    await arrivalRepo.createWithId("arr-x", { ...arrival, number: "ARR-900001", poId: "po-x", shipmentId: "ish-x" });

    renderAs(<ReceiveGoods />, "usr-rajesh");
    fireEvent.click(await screen.findByRole("button", { name: /ARR-900001/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Damaged" }));
    const plus = screen.getByRole("button", { name: /^One more .* damaged$/ });
    fireEvent.click(plus);
    fireEvent.click(plus);
    fireEvent.click(screen.getByRole("button", { name: "Finish" }));
    await waitFor(async () => expect(await posted()).toBeDefined(), { timeout: 5000 });
    await nothingMoved(2);

    const s = (await incomingRepo.get("ish-x"))!;
    const arrivals = (await arrivalRepo.list(ALL)).items;
    const receipts = (await receiptRepo.list(ALL)).items;
    expect(incomingState(s, arrivals, receipts)).toBe("received");
    expect(notArrived(s, "po-x-l1", arrivals, receipts)).toBe(0);
  }, 20_000);

  it("still refuses a receipt with nothing good and nothing damaged; a garment with nothing good needs no sizes", async () => {
    const po = await order();
    const line = { poLineId: "po-x-l1", materialId: po.lines[0]!.materialId, uom: "m" as const, qty: 0, damagedQty: 0, qc: "awaiting-inspection" as const };
    const user = { role: "founder" } as never;
    expect(receiptProblems({ status: "draft", lines: [line] }, po, user)).toEqual(["Enter a quantity on at least one line."]);
    expect(receiptProblems({ status: "draft", lines: [{ ...line, damagedQty: 3, sizes: [] }] }, po, user, new Set([line.materialId]))).toEqual([]);
  });
});
