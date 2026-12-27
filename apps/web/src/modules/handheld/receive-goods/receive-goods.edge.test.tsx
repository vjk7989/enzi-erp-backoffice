// S4.6.1 edges: handheld goods receipt against an arrival or a purchase order.
import { arrivalStatus } from "@enzi/domain/warehouse/arrival";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";

import { poRepo } from "@/src/modules/buying/purchase-orders/data";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { receiptRepo } from "@/src/modules/buying/receipts/data";
import { ReceiptDetail } from "@/src/modules/buying/receipts/receipt-detail";
import { ReceiptList } from "@/src/modules/buying/receipts/receipt-list";

import { ReceiveGoods } from "./receive-goods";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/buying/receipts",
}));

const ALL = { pageSize: 100_000 };
const WAREHOUSE = "usr-rajesh";
const ARRIVAL = "arr-seed-2"; // ARR-000002 → PO-IN-000213, FAB-TWL-SAG in m
const PO_212 = "po-in-000212"; // FAB-JER-EMB in m, no arrival
const GARMENT = { materialId: "mat-gar-pace-tee", uom: "pcs" }; // pace-tee in ember

const scanField = () => screen.getByRole("textbox", { name: /^Scan/ });
const scan = (code: string) => {
  fireEvent.change(scanField(), { target: { value: code } });
  fireEvent.keyDown(scanField(), { key: "Enter" });
};
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const alertText = () => screen.queryByRole("alert")?.textContent ?? "";
const line = () => screen.getByText(/^expected /).textContent ?? "";
const receipts = async () => (await receiptRepo.list(ALL)).items;

beforeEach(() => localStorage.clear());

/** Leaves the first line of the order with only `left` still to come. */
async function onlyLeft(poId: string, left: number, patch: Record<string, unknown> = {}) {
  const po = (await poRepo.get(poId))!;
  const [l, ...rest] = po.lines;
  await poRepo.update(poId, { lines: [{ ...l!, qty: l!.receivedQty + left, ...patch }, ...rest] } as never);
}
async function openPo(number: RegExp, user = WAREHOUSE) {
  const view = renderAs(<ReceiveGoods />, user);
  fireEvent.click(await screen.findByRole("button", { name: number }));
  await screen.findByRole("textbox", { name: /^Scan/ });
  return view;
}
const openArrival = () => openPo(/ARR-000002/);
const finished = () => screen.findByRole("status", {}, { timeout: 5000 });

describe("Receive goods: who", () => {
  it.each([
    ["store", "usr-priya"],
    ["auditor", "usr-anil"],
    ["qc", "usr-meera"],
    ["designer", "usr-kabir"],
  ])("%s is refused and sees no order", async (_, id) => {
    renderAs(<ReceiveGoods />, id);
    expect(await screen.findByText("You can't receive goods.")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("sourcing is allowed: sees the list and can post a receipt", async () => {
    await onlyLeft(PO_212, 1);
    await openPo(/^PO-IN-000212/, "usr-aditi");
    scan("FAB-JER-EMB");
    click("Finish");
    expect(await finished()).toHaveTextContent(/^Received$/);
  });
});

describe("Receive goods: scanning", () => {
  it.each([
    ["surrounding whitespace", "   FAB-JER-EMB\t"],
    ["lower case", "fab-jer-emb"],
    ["mixed case", "Fab-Jer-Emb"],
  ])("a material code with %s counts", async (_, code) => {
    await onlyLeft(PO_212, 3);
    await openPo(/^PO-IN-000212/);
    scan(code);
    expect(line()).toMatch(/^expected 3 · good 1 · damaged 0/);
    expect(alertText()).toBe("");
  });

  it.each([
    ["the SKU id in upper case", "SKU-PACE-TEE-EMBER-M"],
    ["the SKU code in lower case with spaces", "  enz-ss27-pace-tee-ember-m "],
  ])("a garment piece scanned by %s counts into its size", async (_, code) => {
    await onlyLeft(PO_212, 3, GARMENT);
    await openPo(/^PO-IN-000212/);
    scan(code);
    expect(line()).toMatch(/^expected 3 · good 1 · damaged 0/);
    expect(screen.getByText("M: 1")).toBeInTheDocument();
  });

  it("a SKU on a fabric order is not on this order", async () => {
    await onlyLeft(PO_212, 3);
    await openPo(/^PO-IN-000212/);
    scan("sku-pace-tee-ember-m");
    expect(alertText()).toBe("Not on this order");
    expect(line()).toMatch(/good 0 · damaged 0/);
  });

  it("a SKU of another colour or another style, or another order's material, is not on this order", async () => {
    await onlyLeft(PO_212, 3, GARMENT);
    await openPo(/^PO-IN-000212/);
    for (const code of ["sku-pace-tee-bone-m", "sku-flex-jogger-charcoal-m", "GAR-DRIFT-JOG", "FAB-TWL-SAG"]) {
      scan(code);
      expect(alertText(), code).toBe("Not on this order");
    }
    expect(line()).toMatch(/good 0 · damaged 0/);
  });

  it("the garment's material code is refused for a good piece: scan the piece itself", async () => {
    await onlyLeft(PO_212, 3, GARMENT);
    await openPo(/^PO-IN-000212/);
    scan("GAR-PACE-TEE");
    expect(alertText()).toBe("Scan the piece itself, not the material");
    expect(line()).toMatch(/good 0 · damaged 0/);
  });

  it("a good scan after a banner clears the banner", async () => {
    await onlyLeft(PO_212, 3);
    await openPo(/^PO-IN-000212/);
    scan("NOPE");
    expect(alertText()).toBe("Not on this order");
    scan("FAB-JER-EMB");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("over-scan of a material line: refused with the expected quantity, count unchanged", async () => {
    await onlyLeft(PO_212, 1);
    await openPo(/^PO-IN-000212/);
    scan("FAB-JER-EMB");
    scan("FAB-JER-EMB");
    expect(alertText()).toMatch(/^Too many — only 1 m expected$/);
    expect(line()).toMatch(/^expected 1 · good 1 · damaged 0/);
  });

  it("over-scan of a garment line counts good and damaged together", async () => {
    await onlyLeft(PO_212, 2, GARMENT);
    await openPo(/^PO-IN-000212/);
    scan("sku-pace-tee-ember-m");
    click("Damaged");
    scan("sku-pace-tee-ember-l");
    scan("sku-pace-tee-ember-l");
    expect(alertText()).toMatch(/^Too many — only 2\b.*expected$/);
    expect(line()).toMatch(/^expected 2 · good 1 · damaged 1/);
  });

  it("Damaged toggled mid-count: only the scans while it is on count damaged; toggling off goes back to good", async () => {
    await onlyLeft(PO_212, 5, GARMENT);
    await openPo(/^PO-IN-000212/);
    const toggle = screen.getByRole("button", { name: "Damaged" });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    scan("sku-pace-tee-ember-m");
    click("Damaged");
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    scan("sku-pace-tee-ember-m");
    click("Damaged");
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    scan("sku-pace-tee-ember-l");
    expect(line()).toMatch(/^expected 5 · good 2 · damaged 1 · 2 short$/);
    expect(screen.getByText("M: 1")).toBeInTheDocument();
    expect(screen.getByText("L: 1")).toBeInTheDocument();
    expect(screen.getByText("Damaged: 1")).toBeInTheDocument();
  });

  it("minus at zero stays at zero, and plus stops at the expected quantity", async () => {
    await onlyLeft(PO_212, 1);
    await openPo(/^PO-IN-000212/);
    click(/One fewer .* good/);
    click(/One fewer .* damaged/);
    expect(line()).toMatch(/^expected 1 · good 0 · damaged 0 · 1 short$/);
    click(/One more .* good/);
    click(/One more .* damaged/);
    expect(alertText()).toMatch(/^Too many/);
    expect(line()).toMatch(/^expected 1 · good 1 · damaged 0$/);
  });

  it("a short line is shown in red; a complete line is not", async () => {
    await onlyLeft(PO_212, 1);
    await openPo(/^PO-IN-000212/);
    expect(screen.getByText(/1 short/)).toHaveClass("text-destructive");
    scan("FAB-JER-EMB");
    expect(screen.queryByText(/short/)).toBeNull();
  });
});

describe("Receive goods: finish", () => {
  // Spec update: a delivery that arrived wholly damaged can be posted; before, it was refused.
  it("only damaged pieces (nothing good) posts one receipt that can be claimed and leaves the order as it was", async () => {
    await onlyLeft(PO_212, 2);
    const po = (await poRepo.get(PO_212))!;
    await openPo(/^PO-IN-000212/);
    const before = (await receipts()).length;
    click("Damaged");
    scan("FAB-JER-EMB");
    click("Finish");
    expect(await finished()).toHaveTextContent("Received short: finance can raise a claim");
    expect((await receipts()).length).toBe(before + 1);
    const number = screen.getByRole("heading", { level: 1 }).textContent!;
    expect((await receipts()).find((r) => r.number === number)!).toMatchObject({ status: "posted", lines: [{ qty: 0, damagedQty: 1 }] });
    const after = (await poRepo.get(PO_212))!;
    expect([after.status, after.lines]).toEqual([po.status, po.lines]);
  });

  it("nothing good and nothing damaged is refused and writes nothing", async () => {
    await onlyLeft(PO_212, 2);
    await openPo(/^PO-IN-000212/);
    const before = (await receipts()).length;
    click("Finish");
    expect(await screen.findByRole("alert")).toHaveTextContent("Enter a quantity on at least one line.");
    expect((await receipts()).length).toBe(before);
  });

  it("damaged garments need no sizes", async () => {
    await onlyLeft(PO_212, 2, GARMENT);
    await openPo(/^PO-IN-000212/);
    click("Damaged");
    scan("sku-pace-tee-ember-m");
    scan("sku-pace-tee-ember-l");
    click("Finish");
    await finished();
    const number = screen.getByRole("heading", { level: 1 }).textContent!;
    expect((await receipts()).find((r) => r.number === number)!.lines[0]).toMatchObject({ qty: 0, damagedQty: 2 });
  });

  it("a triple click on Finish posts one receipt", async () => {
    await onlyLeft(PO_212, 1);
    await openPo(/^PO-IN-000212/);
    const before = (await receipts()).length;
    scan("FAB-JER-EMB");
    const finish = screen.getByRole("button", { name: "Finish" });
    fireEvent.click(finish);
    fireEvent.click(finish);
    fireEvent.click(finish);
    await finished();
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect((await receipts()).length).toBe(before + 1);
  });

  // Spec update (S5.11): the seed now ends at GRN-000019 (Lanka PO-SG-000011), so numbering goes 20 then 21.
  it("GRN numbering continues after the seed (GRN-000019 → 20, then 21)", async () => {
    await onlyLeft(PO_212, 2);
    await openPo(/^PO-IN-000212/);
    scan("FAB-JER-EMB");
    click("Finish");
    await finished();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("GRN-000020");
    click("Back to the list");
    fireEvent.click(await screen.findByRole("button", { name: /^PO-IN-000212/ }));
    await screen.findByRole("textbox", { name: /^Scan/ });
    scan("FAB-JER-EMB");
    click("Finish");
    await finished();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("GRN-000021");
  });

  it("the arrival is received elsewhere while counting: Finish is refused and nothing is written", async () => {
    await onlyLeft("po-in-000213", 4);
    await openArrival();
    scan("FAB-TWL-SAG");
    // someone posts a receipt for the same arrival on another device
    const seedOther = (await receipts()).find((r) => r.status === "posted")!;
    await receiptRepo.create({ ...seedOther, number: "GRN-900001", poId: "po-in-000213", arrivalId: ARRIVAL } as never);
    const before = (await receipts()).length;
    click("Finish");
    // wait until Finish settles one way or the other, then check it was refused
    await waitFor(() => expect(screen.queryByRole("alert") ?? screen.queryByRole("status")).not.toBeNull(), { timeout: 3000 });
    expect(screen.queryByRole("status"), "it posted anyway").toBeNull();
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect((await receipts()).length).toBe(before);
  });

  it("the order is fully received elsewhere while counting: Finish is refused and nothing is written", async () => {
    await onlyLeft(PO_212, 2);
    await openPo(/^PO-IN-000212/);
    scan("FAB-JER-EMB");
    const po = (await poRepo.get(PO_212))!;
    await poRepo.update(PO_212, { status: "received", lines: po.lines.map((l) => ({ ...l, receivedQty: l.qty })) } as never);
    const before = await receipts();
    click("Finish");
    // wait until Finish settles one way or the other, then check it was refused
    await waitFor(() => expect(screen.queryByRole("alert") ?? screen.queryByRole("status")).not.toBeNull(), { timeout: 3000 });
    expect(screen.queryByRole("status"), "it posted anyway").toBeNull();
    expect(screen.getByRole("alert")).toBeInTheDocument();
    const after = await receipts();
    expect(after.filter((r) => r.status === "draft").length, "no stray draft").toBe(before.filter((r) => r.status === "draft").length);
    expect(after.length).toBe(before.length);
  });

  it("from an arrival: the posted receipt marks the arrival received, drops it from the list, and shows in Buying with the claim", async () => {
    await onlyLeft("po-in-000213", 4);
    await openArrival();
    scan("FAB-TWL-SAG");
    click("Damaged");
    scan("FAB-TWL-SAG");
    click("Finish");
    expect(await finished()).toHaveTextContent("Received short: finance can raise a claim");
    const number = screen.getByRole("heading", { level: 1 }).textContent!;
    const rc = (await receipts()).find((r) => r.number === number)!;
    expect(rc).toMatchObject({ status: "posted", arrivalId: ARRIVAL, poId: "po-in-000213" });
    expect(rc.lines[0]).toMatchObject({ qty: 1, shippedQty: 500, damagedQty: 1 }); // ARR-000002 belongs to ISH-000001, which has 500 m on the way (E33.4)
    expect(arrivalStatus({ id: ARRIVAL }, await receipts())).toBe("received");
    click("Back to the list");
    await screen.findByRole("heading", { name: "Receive goods" });
    expect(screen.queryByRole("button", { name: /ARR-000002/ })).toBeNull();

    cleanup();
    renderAs(<ReceiptList />, "usr-sujith");
    expect(await screen.findByText(number)).toBeInTheDocument();
    cleanup();
    renderAs(<ReceiptDetail id={rc.id} />, "usr-sujith");
    expect(await screen.findByRole("heading", { name: "Claim" })).toBeInTheDocument();
    expect(screen.getAllByText(/498 m short · 1 m damaged/).length).toBeGreaterThan(0);
  });

  it("a garment receipt carries its sizes and good + damaged on the line", async () => {
    await onlyLeft(PO_212, 4, GARMENT);
    await openPo(/^PO-IN-000212/);
    scan("sku-pace-tee-ember-s");
    scan("sku-pace-tee-ember-xl");
    scan("sku-pace-tee-ember-s");
    click("Damaged");
    scan("sku-pace-tee-ember-m");
    click("Finish");
    expect(await finished()).toHaveTextContent("Received short: finance can raise a claim");
    const number = screen.getByRole("heading", { level: 1 }).textContent!;
    const rc = (await receipts()).find((r) => r.number === number)!;
    expect(rc.lines[0]).toMatchObject({ qty: 3, shippedQty: 4, damagedQty: 1, sizes: [{ size: "S", qty: 2 }, { size: "XL", qty: 1 }] });
  });
});

describe("Receive goods: no undefined or NaN anywhere", () => {
  it("list, counting and result text", async () => {
    await onlyLeft(PO_212, 2, GARMENT);
    const { container } = renderAs(<ReceiveGoods />, WAREHOUSE);
    await screen.findByRole("heading", { name: "Receive goods" });
    expect(container.textContent).not.toMatch(/undefined|NaN|null/);
    fireEvent.click(screen.getByRole("button", { name: /^PO-IN-000212/ }));
    await screen.findByRole("textbox", { name: /^Scan/ });
    click(/One more .* damaged/);
    scan("sku-pace-tee-ember-m");
    expect(container.textContent).not.toMatch(/undefined|NaN|null/);
    click("Finish");
    await finished();
    expect(container.textContent).not.toMatch(/undefined|NaN|null/);
    within(container).getByRole("button", { name: "Back to the list" });
  });
});
