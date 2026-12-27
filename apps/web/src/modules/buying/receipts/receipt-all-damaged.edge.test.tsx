// Edges of a delivery that arrived wholly damaged, at the desk. Ember jersey: ordered in metres at 312, kept in kilos, 4.6 m each.
import { matchInvoice } from "@enzi/domain/procurement/supplier-invoice";
import { incomingState, notArrived } from "@enzi/domain/warehouse/incoming";
import { cleanup, configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadPostingData, pendingPostings } from "../../money/posting";
import { ledgerRepo } from "../../stock/ledger/data";
import { arrivalRepo } from "../../warehouse/arrivals/data";
import { poRepo } from "../purchase-orders/data";
import { renderAs } from "../purchase-orders/test-utils";
import { incomingRepo } from "../shipments/data";
import { receiptRepo } from "./data";
import { ReceiptDetail } from "./receipt-detail";
import { ReceiptForm } from "./receipt-form";

const nav = vi.hoisted(() => ({ search: "", push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: nav.push, replace: vi.fn() }), useSearchParams: () => new URLSearchParams(nav.search) }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30_000 });

const ALL = { pageSize: 100_000 };
beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  localStorage.clear();
});
afterEach(cleanup);

/** An order of the jersey; its lines are po-x-l1, po-x-l2. */
async function order(lines: object[], status = "shipped") {
  const base = (await poRepo.get("po-in-000212"))!;
  await poRepo.createWithId("po-x", {
    ...base,
    number: "PO-IN-900001",
    status: status as never,
    lines: lines.map((l, i) => ({ ...base.lines[0]!, id: `po-x-l${i + 1}`, receivedQty: 0, invoicedQty: 0, ...l })),
  });
}
const theOrder = async () => (await poRepo.get("po-x"))!;
const receipts = async () => (await receiptRepo.list(ALL)).items;
const stockOf = async (id: string) => (await ledgerRepo.list(ALL)).items.filter((m) => m.refId === id).reduce((t, m) => t + m.qty, 0);
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
/** Types good and damaged of one line; the dispatch note says their sum. */
const count = (line: number, good: number, damaged: number) => {
  type(`Quantity received, line ${line}`, String(good));
  type(`Shipped per dispatch note, line ${line}`, String(good + damaged));
  type(`Damaged, line ${line}`, String(damaged));
};
async function open(search = "") {
  cleanup();
  nav.push.mockClear();
  nav.search = `po=po-x${search}`;
  renderAs(<ReceiptForm />);
  await screen.findByRole("heading", { name: /^Record what arrived from (?!the supplier)/ });
}
async function post() {
  fireEvent.click(screen.getByRole("button", { name: "Post this receipt" }));
  await waitFor(() => expect(nav.push).toHaveBeenCalled());
  const rc = (await receiptRepo.get(new URL(String(nav.push.mock.calls[0]![0]), "http://x").searchParams.get("id")!))!;
  expect(rc.status).toBe("posted");
  return rc;
}

describe("a delivery that arrived wholly damaged", () => {
  it("counted in kilos on a part-received order: 10 kg are 46 m, claimed at 14,352; no stock, nothing to post, order as it was, shipment Received", async () => {
    await order([{ qty: 1200, receivedQty: 1080 }], "partly-received");
    const ship = (await incomingRepo.get("ish-seed-1"))!;
    await incomingRepo.createWithId("ish-x", { ...ship, number: "ISH-900001", lines: [{ poId: "po-x", poLineId: "po-x-l1", qty: 46 }] });
    await arrivalRepo.createWithId("arr-x", { ...(await arrivalRepo.get("arr-seed-2"))!, number: "ARR-900001", poId: "po-x", shipmentId: "ish-x" });
    const before = await theOrder();
    await open("&arrival=arr-x");
    fireEvent.click(await screen.findByLabelText("Counted in, line 1"));
    fireEvent.click(await screen.findByRole("option", { name: "kg" }));
    type("Quantity received, line 1", "0");
    type("Damaged, line 1", "10");
    const rc = await post();

    expect(rc.lines).toMatchObject([{ uom: "m", qty: 0, shippedQty: 46, damagedQty: 46 }]);
    expect(rc.lines[0]!.stock).toBeUndefined();
    expect((await ledgerRepo.list(ALL)).items.some((m) => m.refId === rc.id)).toBe(false);
    expect(JSON.stringify(pendingPostings(await loadPostingData()))).not.toContain(rc.id);
    const after = await theOrder();
    expect([after.status, after.lines]).toEqual([before.status, before.lines]);
    const arrivals = (await arrivalRepo.list(ALL)).items;
    const s = (await incomingRepo.get("ish-x"))!;
    expect(incomingState(s, arrivals, await receipts())).toBe("received");
    expect(notArrived(s, "po-x-l1", arrivals, await receipts())).toBe(0);

    cleanup();
    renderAs(<ReceiptDetail id={rc.id} />, "usr-farah");
    fireEvent.click(await screen.findByRole("button", { name: "Raise a claim" }));
    expect(within(screen.getByRole("dialog")).getByLabelText("Value claimed (INR)")).toHaveValue(14352);
  });

  it("one line good, one wholly damaged; the bill for both differs by the damaged 50 m until a good delivery completes the order", async () => {
    await order([{ qty: 100 }, { qty: 50 }]);
    const bill = {
      id: "inv-x",
      lines: [["po-x-l1", 100], ["po-x-l2", 50]].map(([poLineId, qty]) => ({ poLineId: poLineId as string, qty: qty as number, materialId: "mat-jer-ember", uom: "m" as const, rate: 312 })),
    };
    await open();
    count(1, 100, 0);
    count(2, 0, 50);
    const first = await post();
    expect(await stockOf(first.id)).toBeCloseTo(21.739, 6); // 100 / 4.6
    let po = await theOrder();
    expect([po.status, po.lines.map((l) => l.receivedQty)]).toEqual(["partly-received", [100, 0]]);
    // 50 x 312, and 5% tax on it
    expect(matchInvoice(po, bill)).toMatchObject({ status: "difference", difference: 15600, differenceInclTax: 16380, lines: [{ difference: 0 }, { payableQty: 0, difference: 15600 }] });
    const draft = pendingPostings(await loadPostingData()).drafts.find((d) => JSON.stringify(d).includes(first.id))!;
    expect(draft.lines.map((l) => l.memo)).toEqual(["po-x-l1", "po-x-l1"]);

    await open();
    // only the damaged line is still owed
    expect(screen.queryByLabelText("Quantity received, line 2")).toBeNull();
    expect(screen.getByLabelText("Quantity received, line 1")).toHaveValue("50");
    const second = await post();
    expect(await stockOf(second.id)).toBeCloseTo(10.87, 6); // 50 / 4.6
    po = await theOrder();
    expect([po.status, po.lines.map((l) => l.receivedQty)]).toEqual(["received", [100, 50]]);
    expect(matchInvoice(po, bill)).toMatchObject({ status: "matched", difference: 0 });
  });

  it("garments need no sizes when none are good, but still do when one is", async () => {
    await order([{ materialId: "mat-gar-pace-tee", uom: "pcs", qty: 10 }]);
    await open();
    await screen.findByLabelText("Size M, line 1");
    const before = (await receipts()).length;
    count(1, 1, 9);
    fireEvent.click(screen.getByRole("button", { name: "Post this receipt" }));
    expect(await screen.findByText("The sizes add up to 0, not the 1 received.")).toBeInTheDocument();
    expect(await receipts()).toHaveLength(before);
    count(1, 0, 10);
    const rc = await post();
    expect(rc.lines).toMatchObject([{ qty: 0, damagedQty: 10 }]);
    expect(await stockOf(rc.id)).toBe(0);
  });

  it("all zeros writes nothing at the desk", async () => {
    await order([{ qty: 100 }]);
    await open();
    const before = (await receipts()).length;
    count(1, 0, 0);
    fireEvent.click(screen.getByRole("button", { name: "Post this receipt" }));
    expect(await screen.findByText("Enter a quantity on at least one line.")).toBeInTheDocument();
    expect(await receipts()).toHaveLength(before);
    expect(nav.push).not.toHaveBeenCalled();
  });
});
