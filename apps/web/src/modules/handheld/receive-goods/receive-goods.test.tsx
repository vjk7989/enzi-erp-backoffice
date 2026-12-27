import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { poRepo } from "@/src/modules/buying/purchase-orders/data";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { receiptRepo } from "@/src/modules/buying/receipts/data";
import { ReceiveGoods } from "./receive-goods";

const ALL = { pageSize: 100_000 };
const WAREHOUSE = "usr-rajesh";
const scan = (code: string) => {
  const input = screen.getByRole("textbox", { name: /^Scan/ });
  fireEvent.change(input, { target: { value: code } });
  fireEvent.keyDown(input, { key: "Enter" });
};
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const alertText = () => screen.queryByRole("alert")?.textContent ?? "";

beforeEach(() => localStorage.clear());

async function openArrival(label: RegExp) {
  renderAs(<ReceiveGoods />, WAREHOUSE);
  fireEvent.click(await screen.findByRole("button", { name: label }));
  await screen.findByRole("textbox", { name: /^Scan/ });
}
/** Leaves the first line of the order with only `left` pieces still to come. */
async function onlyLeft(poId: string, left: number, patch: Record<string, unknown> = {}) {
  const po = (await poRepo.get(poId))!;
  const [l, ...rest] = po.lines;
  await poRepo.update(poId, { lines: [{ ...l!, qty: l!.receivedQty + left, ...patch }, ...rest] } as never);
}

describe("Receive goods: who and what", () => {
  it("refuses a user who cannot post receipts", async () => {
    renderAs(<ReceiveGoods />, "usr-priya");
    expect(await screen.findByText("You can't receive goods.")).toBeInTheDocument();
  });
  it("lists arrivals not yet received, then receivable orders without an arrival", async () => {
    renderAs(<ReceiveGoods />, WAREHOUSE);
    expect(await screen.findByRole("button", { name: /ARR-000002 · PO-IN-000213/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^PO-IN-000212/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^PO-IN-000213/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^PO-IN-000219/ })).toBeNull();
  });
});

describe("Receive goods: counting", () => {
  it("scans add good pieces, Damaged counts the next scans as damaged, unknown and over-expected show a banner", async () => {
    await onlyLeft("po-in-000212", 3);
    renderAs(<ReceiveGoods />, WAREHOUSE);
    fireEvent.click(await screen.findByRole("button", { name: /^PO-IN-000212/ }));
    await screen.findByRole("textbox", { name: /^Scan/ });
    scan("NOPE");
    expect(await screen.findByRole("alert")).toHaveTextContent("Not on this order");
    scan("FAB-JER-EMB");
    scan("FAB-JER-EMB");
    click("Damaged");
    scan("FAB-JER-EMB");
    expect(screen.getByText(/expected 3 · good 2 · damaged 1/)).toBeInTheDocument();
    scan("FAB-JER-EMB");
    expect(alertText()).toMatch(/Too many — only 3 m expected/);
    expect(screen.getByText(/expected 3 · good 2 · damaged 1/)).toBeInTheDocument();
  });
  it("manual plus and minus change the count and a short line is highlighted", async () => {
    await onlyLeft("po-in-000212", 5);
    renderAs(<ReceiveGoods />, WAREHOUSE);
    fireEvent.click(await screen.findByRole("button", { name: /^PO-IN-000212/ }));
    await screen.findByRole("textbox", { name: /^Scan/ });
    const more = screen.getByRole("button", { name: /One more .* good/ });
    fireEvent.click(more);
    fireEvent.click(more);
    fireEvent.click(screen.getByRole("button", { name: /One fewer .* good/ }));
    expect(screen.getByText(/expected 5 · good 1 · damaged 0/)).toBeInTheDocument();
    expect(screen.getByText(/4 short/)).toBeInTheDocument();
  });
});

describe("Receive goods: finish", () => {
  it("from an arrival: creates and posts the receipt with the arrival, short and damaged on the line, and says a claim is raised", async () => {
    await onlyLeft("po-in-000213", 4);
    await openArrival(/ARR-000002/);
    scan("FAB-TWL-SAG");
    scan("FAB-TWL-SAG");
    click("Damaged");
    scan("FAB-TWL-SAG");
    click("Finish");
    expect(await screen.findByRole("status")).toHaveTextContent("Received short: finance can raise a claim");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/^GRN-\d+/);
    const rc = (await receiptRepo.list(ALL)).items.find((r) => r.arrivalId === "arr-seed-2")!;
    expect(rc.status).toBe("posted");
    expect(rc.lines[0]).toMatchObject({ qty: 2, shippedQty: 500, damagedQty: 1 }); // ARR-000002 is on ISH-000001, which carries 500
    expect((await poRepo.get("po-in-000213"))!.lines[0]!.receivedQty).toBeGreaterThanOrEqual(2);
  });
  it("a complete count says Received, and a double click on Finish posts once", async () => {
    await onlyLeft("po-in-000212", 2);
    renderAs(<ReceiveGoods />, WAREHOUSE);
    fireEvent.click(await screen.findByRole("button", { name: /^PO-IN-000212/ }));
    await screen.findByRole("textbox", { name: /^Scan/ });
    scan("FAB-JER-EMB");
    scan("FAB-JER-EMB");
    const finish = screen.getByRole("button", { name: "Finish" });
    fireEvent.click(finish);
    fireEvent.click(finish);
    expect(await screen.findByRole("status")).toHaveTextContent(/^Received$/);
    const mine = (await receiptRepo.list(ALL)).items.filter((r) => r.poId === "po-in-000212" && r.status === "posted" && r.arrivalId === undefined && r.lines[0]!.qty === 2);
    expect(mine).toHaveLength(1);
  });
  it("nothing counted is refused with a sentence and writes nothing", async () => {
    renderAs(<ReceiveGoods />, WAREHOUSE);
    const before = (await receiptRepo.list(ALL)).total;
    fireEvent.click(await screen.findByRole("button", { name: /^PO-IN-000212/ }));
    await screen.findByRole("textbox", { name: /^Scan/ });
    click("Finish");
    expect(await screen.findByRole("alert")).toHaveTextContent("Enter a quantity on at least one line.");
    expect((await receiptRepo.list(ALL)).total).toBe(before);
  });
  it("a garment line counts by SKU into sizes", async () => {
    await onlyLeft("po-in-000212", 5, { materialId: "mat-gar-pace-tee", uom: "pcs" });
    renderAs(<ReceiveGoods />, WAREHOUSE);
    fireEvent.click(await screen.findByRole("button", { name: /^PO-IN-000212/ }));
    await screen.findByRole("textbox", { name: /^Scan/ });
    scan("sku-pace-tee-ember-m");
    scan("sku-pace-tee-ember-m");
    expect(await screen.findByText(/expected 5 · good 2/)).toBeInTheDocument();
    click("Finish");
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Received short"));
    const rc = (await receiptRepo.list(ALL)).items.find((r) => r.poId === "po-in-000212" && r.lines[0]!.sizes)!;
    expect(rc.lines[0]!.sizes).toEqual([{ size: "M", qty: 2 }]);
  });
});
