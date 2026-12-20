// E13.7 edges on the arrival page (epic E13 R9, ruling (h) "packing list: receipt.post", §4 Screens, ADR-182).
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { localToday } from "@enzi/domain/dates";
import { toast } from "@enzi/ui";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { poRepo } from "@/src/modules/buying/purchase-orders/data";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { receiptRepo } from "@/src/modules/buying/receipts/data";
import { ArrivalDetail } from "./arrival-detail";
import { arrivalRepo } from "./data";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams("") }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const WAREHOUSE = "usr-rajesh";
const ARR = "arr-seed-2";
const PO = "po-in-000213";
const id = (i: number) => `R-${String(i).padStart(2, "0")}`;
const rows = (n: number, qty = 50, code = "FAB-TWL-SAG") => Array.from({ length: n }, (_, i) => `${id(i + 1)}, ${code}, ${qty}`).join("\n");
const savedList = Array.from({ length: 10 }, (_, i) => ({ carton: id(i + 1), poLineId: `${PO}-l1`, qty: 50 }));

beforeEach(() => {
  localStorage.clear();
  vi.mocked(toast).mockClear();
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});

const paste = async (text: string) => {
  fireEvent.change(await screen.findByLabelText(/Cartons: carton/), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Save the packing list" }));
};
const scan = (code: string) => {
  const input = screen.getByLabelText("Scan a carton");
  fireEvent.change(input, { target: { value: code } });
  fireEvent.keyDown(input, { key: "Enter" });
};
const grnsFor = async (arrivalId: string) => (await receiptRepo.list({ pageSize: 10_000 })).items.filter((r) => r.arrivalId === arrivalId);
/** A posted receipt pointing at the arrival makes it "Received" (arrivalStatus). */
const markReceived = async (arrivalId: string) => {
  await receiptRepo.create({
    number: "GRN-009901",
    status: "posted",
    poId: PO,
    arrivalId,
    locationId: "loc-kavya",
    receivedOn: localToday(),
    receivedBy: "Warehouse desk",
    notes: "",
    lines: [{ poLineId: `${PO}-l1`, materialId: "mat-twl-sage", uom: "m", qty: 1, qc: "passed" }],
    history: [{ at: new Date().toISOString(), by: "Warehouse desk", text: `Posted against PO-IN-000213` }],
  } as never);
};

describe("who sees the packing list card", () => {
  it.each([
    ["sourcing", "usr-aditi"],
    ["founder", "usr-sujith"],
  ])("%s (receipt.post) gets the paste box on a waiting arrival", async (_role, user) => {
    renderAs(<ArrivalDetail id={ARR} />, user);
    const card = within(await screen.findByLabelText("Packing list"));
    expect(card.getByLabelText(/Cartons: carton/)).toBeInTheDocument();
    expect(card.getByRole("button", { name: "Save the packing list" })).toBeInTheDocument();
  });

  it.each([
    ["finance", "usr-farah"],
    ["auditor", "usr-anil"],
  ])("%s (no receipt.post) sees no card without a list and no actions with one", async (_role, user) => {
    const first = renderAs(<ArrivalDetail id={ARR} />, user);
    await screen.findByText("ARR-000002");
    expect(screen.queryByLabelText("Packing list")).not.toBeInTheDocument();
    first.unmount();
    await arrivalRepo.update(ARR, { packingList: savedList });
    renderAs(<ArrivalDetail id={ARR} />, user);
    const card = within(await screen.findByLabelText("Packing list"));
    expect(card.getByText("R-10")).toBeInTheDocument();
    expect(card.queryByLabelText("Scan a carton")).not.toBeInTheDocument();
    expect(card.queryByRole("button", { name: /Receive the scanned cartons|Save the packing list/ })).not.toBeInTheDocument();
  });
});

describe("an arrival that is not waiting", () => {
  it("a received arrival offers no paste box, even to the warehouse", async () => {
    await markReceived(ARR);
    renderAs(<ArrivalDetail id={ARR} />, WAREHOUSE);
    await screen.findByText("ARR-000002");
    await waitFor(() => expect(screen.getAllByText("Received").length).toBeGreaterThan(0));
    expect(screen.queryByLabelText("Packing list")).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Cartons: carton/)).not.toBeInTheDocument();
  });

  it("a list kept on a received arrival is read-only: the carton count, no scan, no receive", async () => {
    await arrivalRepo.update(ARR, { packingList: savedList });
    await markReceived(ARR);
    renderAs(<ArrivalDetail id={ARR} />, WAREHOUSE);
    const card = within(await screen.findByLabelText("Packing list"));
    expect(await card.findByText("10 cartons on the list")).toBeInTheDocument();
    expect(card.queryByLabelText("Scan a carton")).not.toBeInTheDocument();
    expect(card.queryByRole("button", { name: /Receive the scanned cartons|Save the packing list/ })).not.toBeInTheDocument();
  });
});

describe("saving the list", () => {
  it.each([
    ["a foreign code", "R-01, FAB-JER-SAG, 50", "Line 1: FAB-JER-SAG is not on PO-IN-000213."],
    ["an over-quantity", rows(10, 51), "FAB-TWL-SAG: the packing list has 510 m, but only 500 are still to come on PO-IN-000213."],
    ["a duplicate carton", `${rows(9)}\nr-01, FAB-TWL-SAG, 50`, "Line 10: carton r-01 is listed twice."],
  ])("%s is refused and nothing is saved", async (_case, text, sentence) => {
    renderAs(<ArrivalDetail id={ARR} />, WAREHOUSE);
    await paste(text);
    expect(await screen.findByText(sentence)).toBeInTheDocument();
    expect((await arrivalRepo.get(ARR))!.packingList).toBeUndefined();
    expect(screen.queryByLabelText("Scan a carton")).not.toBeInTheDocument();
  });

  it("empty text is refused; typing again clears the sentence", async () => {
    renderAs(<ArrivalDetail id={ARR} />, WAREHOUSE);
    await paste("   ");
    expect(await screen.findByText("Paste at least one carton: carton, item code, quantity.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Cartons: carton/), { target: { value: "R-01" } });
    expect(screen.queryByText("Paste at least one carton: carton, item code, quantity.")).not.toBeInTheDocument();
  });
});

describe("receiving the scanned cartons", () => {
  it("nothing scanned posts nothing; a scan then clears the sentence", async () => {
    await arrivalRepo.update(ARR, { packingList: savedList });
    renderAs(<ArrivalDetail id={ARR} />, WAREHOUSE);
    fireEvent.click(await screen.findByRole("button", { name: "Receive the scanned cartons" }));
    expect(await screen.findByText("Scan at least one carton.")).toBeInTheDocument();
    expect(await grnsFor(ARR)).toHaveLength(0);
    expect(toast).not.toHaveBeenCalled();
    scan(" r-05 ");
    expect(await screen.findByText("1 of 10 cartons")).toBeInTheDocument();
    expect(screen.queryByText("Scan at least one carton.")).not.toBeInTheDocument();
  });

  it("the toast lists every carton not scanned, in list order, and the PO moves by the scanned total only", async () => {
    await arrivalRepo.update(ARR, { packingList: savedList });
    renderAs(<ArrivalDetail id={ARR} />, WAREHOUSE);
    await screen.findByText("0 of 10 cartons");
    for (const i of [10, 9, 8, 7, 6, 4, 3, 2]) scan(id(i).toLowerCase());
    expect(await screen.findByText("8 of 10 cartons")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Receive the scanned cartons" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringMatching(/^GRN-\d+ posted: 8 of 10 cartons\. Not scanned: R-01, R-05\.$/)));
    const grns = await grnsFor(ARR);
    expect(grns).toHaveLength(1);
    expect(grns[0]!.status).toBe("posted");
    expect(grns[0]!.receivedOn).toBe(localToday());
    expect(grns[0]!.lines.map((l) => [l.poLineId, l.qty, l.damagedQty ?? 0])).toEqual([[`${PO}-l1`, 400, 0]]);
    const po = (await poRepo.get(PO))!;
    expect(po.lines[0]!.receivedQty).toBe(400);
    expect(po.status).toBe("partly-received");
  });

  it("a double click on Receive posts one GRN; all 10 scanned gives no 'Not scanned' part", async () => {
    await arrivalRepo.update(ARR, { packingList: savedList });
    renderAs(<ArrivalDetail id={ARR} />, WAREHOUSE);
    await screen.findByText("0 of 10 cartons");
    for (let i = 1; i <= 10; i++) scan(id(i));
    expect(await screen.findByText("10 of 10 cartons")).toBeInTheDocument();
    const button = screen.getByRole("button", { name: "Receive the scanned cartons" });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringMatching(/^GRN-\d+ posted: 10 of 10 cartons\.$/)));
    await waitFor(() => expect(screen.queryByLabelText("Scan a carton")).not.toBeInTheDocument());
    expect(toast).toHaveBeenCalledTimes(1);
    expect(await grnsFor(ARR)).toHaveLength(1);
    const po = (await poRepo.get(PO))!;
    expect(po.lines[0]!.receivedQty).toBe(500);
    expect(po.status).toBe("received");
  });
});
