// E6.5 edges: the five handheld screens accept a SKU's GTIN where they accept its code (R4, §4.6); pick row picture.
import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetAll } from "@/src/data/local-store";
import { poRepo } from "@/src/modules/buying/purchase-orders/data";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { imageRepo } from "@/src/modules/stock/images/data";
import { startCount } from "@/src/modules/stock/counts/data";
import { styleRepo } from "@/src/modules/stock/styles/data";
import { transferRepo } from "@/src/modules/stock/transfers/data";
import { transferBatchRepo } from "@/src/modules/warehouse/transfer-batches/data";
import { CountSheet } from "./count/count";
import { Pick } from "./pick/pick";
import { HandheldPutaway } from "./putaway/putaway";
import { Receive } from "./receive/receive";
import { ReceiveGoods } from "./receive-goods/receive-goods";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/m",
  useSearchParams: () => new URLSearchParams(),
}));

const WAREHOUSE = "usr-rajesh";
const STORE = "usr-priya"; // Bandra, CNT-000001 has no bins
// Valid GTIN-13s (right check digit), and one with a wrong check digit that no SKU can hold.
const G1 = "5901234123457";
const G2 = "4006381333931";
const UNKNOWN = "8901234567890"; // valid, held by no SKU
const BAD_CHECK = "5901234123458";

/** Gives a SKU a GTIN, written through its style as the system would. */
const giveGtin = async (styleId: string, skuId: string, gtin: string) => {
  const style = (await styleRepo.get(styleId))!;
  await styleRepo.update(styleId, { gtins: { ...style.gtins, [skuId]: gtin } });
};
const scanIn = (label: RegExp | string, code: string) => {
  const input = typeof label === "string" ? screen.getByLabelText(label) : screen.getByRole("textbox", { name: label });
  fireEvent.change(input, { target: { value: code } });
  fireEvent.keyDown(input, { key: "Enter" });
};
const alertText = () => screen.queryByRole("alert")?.textContent ?? "";

beforeEach(() => {
  resetAll();
  localStorage.clear();
});

// ---------- receive-goods (AC1, AC2, AC3) ----------
const PO_212 = "po-in-000212";
const GARMENT = { materialId: "mat-gar-pace-tee", uom: "pcs" }; // pace tee in ember
async function onlyLeft(poId: string, left: number, patch: Record<string, unknown> = {}) {
  const po = (await poRepo.get(poId))!;
  const [l, ...rest] = po.lines;
  await poRepo.update(poId, { lines: [{ ...l!, qty: l!.receivedQty + left, ...patch }, ...rest] } as never);
}
async function openPo212() {
  renderAs(<ReceiveGoods />, WAREHOUSE);
  fireEvent.click(await screen.findByRole("button", { name: /^PO-IN-000212/ }));
  await screen.findByRole("textbox", { name: /^Scan/ });
}
const goodsLine = () => screen.getByText(/^expected /).textContent ?? "";

describe("E6.5 receive-goods: GTIN scans", () => {
  it("AC1: a GTIN with spaces counts one good piece of its size, the same as the SKU code", async () => {
    await giveGtin("sty-pace-tee", "sku-pace-tee-ember-m", G1);
    await onlyLeft(PO_212, 3, GARMENT);
    await openPo212();
    scanIn(/^Scan/, `  ${G1} `);
    expect(goodsLine()).toMatch(/^expected 3 · good 1 · damaged 0/);
    expect(screen.getByText("M: 1")).toBeInTheDocument();
    scanIn(/^Scan/, "ENZ-SS27-PACE-TEE-EMBER-M");
    scanIn(/^Scan/, "sku-pace-tee-ember-m");
    expect(screen.getByText("M: 3")).toBeInTheDocument();
    expect(alertText()).toBe("");
  });

  it.each([
    ["an unknown valid GTIN", UNKNOWN],
    ["a GTIN with a wrong check digit", BAD_CHECK],
  ])("AC2: %s says Not on this order and counts nothing", async (_, code) => {
    await giveGtin("sty-pace-tee", "sku-pace-tee-ember-m", G1);
    await onlyLeft(PO_212, 3, GARMENT);
    await openPo212();
    scanIn(/^Scan/, code);
    expect(alertText()).toBe("Not on this order");
    expect(goodsLine()).toMatch(/good 0 · damaged 0/);
  });

  it("AC2: the GTIN of another colour of the style is Not on this order", async () => {
    await giveGtin("sty-pace-tee", "sku-pace-tee-bone-m", G2);
    await onlyLeft(PO_212, 3, GARMENT);
    await openPo212();
    scanIn(/^Scan/, G2);
    expect(alertText()).toBe("Not on this order");
    expect(goodsLine()).toMatch(/good 0 · damaged 0/);
  });

  it("AC3: a material still matches by its code (any case) when SKUs hold GTINs", async () => {
    await giveGtin("sty-pace-tee", "sku-pace-tee-ember-m", G1);
    await onlyLeft(PO_212, 3);
    await openPo212();
    scanIn(/^Scan/, "FAB-JER-EMB");
    scanIn(/^Scan/, " fab-jer-emb ");
    expect(goodsLine()).toMatch(/^expected 3 · good 2 · damaged 0/);
    expect(alertText()).toBe("");
  });
});

// ---------- receive (AC1, AC2, R4 receive.tsx note) ----------
const J0 = "sku-flex-jogger-sage-m"; // TR-000003: sage M 6, sage L 6, charcoal L 10
const RECEIVE_LABEL = "Scan a carton or an item";
async function openTr3() {
  renderAs(<Receive />);
  fireEvent.click(await screen.findByRole("button", { name: /TR-000003/ }));
  await screen.findByLabelText(RECEIVE_LABEL);
}

describe("E6.5 receive: GTIN scans count against the SKU row", () => {
  it("AC1: a GTIN counts against its SKU row, together with its code and id", async () => {
    await giveGtin("sty-flex-jogger", J0, G1);
    await openTr3();
    scanIn(RECEIVE_LABEL, G1);
    expect(await screen.findByText(/^1 of 6/)).toBeInTheDocument();
    scanIn(RECEIVE_LABEL, "ENZ-SS27-FLEX-JOGGER-SAGE-M");
    scanIn(RECEIVE_LABEL, J0.toUpperCase());
    expect(await screen.findByText(/^3 of 6/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("R4: cartons are unchanged: a carton scan still counts its lines when SKUs hold GTINs", async () => {
    await giveGtin("sty-flex-jogger", "sku-flex-jogger-charcoal-l", G1);
    await transferRepo.update("tr-seed-3", { cartons: [{ code: "TR-000003-C2", lines: [{ skuId: "sku-flex-jogger-charcoal-l", qty: 10 }] }] });
    await openTr3();
    scanIn(RECEIVE_LABEL, "tr-000003-c2");
    expect(await screen.findByText(/10 of 10/)).toBeInTheDocument();
    scanIn(RECEIVE_LABEL, G1);
    expect(await screen.findByRole("alert")).toHaveTextContent("Already complete");
  });

  it.each([
    ["the GTIN of an item not on the transfer", G2],
    ["an unknown GTIN", UNKNOWN],
    ["a GTIN with a wrong check digit", BAD_CHECK],
  ])("AC2: %s gives applyScan's Wrong item", async (_, code) => {
    await giveGtin("sty-pace-tee", "sku-pace-tee-ember-m", G2);
    await openTr3();
    scanIn(RECEIVE_LABEL, code);
    expect(await screen.findByRole("alert")).toHaveTextContent("Wrong item");
    expect(screen.queryByText(/^1 of /)).not.toBeInTheDocument();
  });
});

// ---------- count (AC1, AC2 no crash) ----------
const COUNT_LABEL = "Scan a bin or an item";
const shown = () => screen.queryAllByRole("listitem").map((li) => li.querySelector(".font-mono")?.textContent);
async function openStoreCount() {
  await startCount("cnt-seed-1", []);
  renderAs(<CountSheet />, STORE);
  fireEvent.click(await screen.findByRole("button", { name: /CNT-000001/ }));
  await screen.findByLabelText(COUNT_LABEL);
}

describe("E6.5 count: GTIN scans", () => {
  it("AC1: a GTIN with spaces and a CRLF tail counts the same line as its code and id", async () => {
    await giveGtin("sty-pace-tee", "sku-pace-tee-charcoal-m", G1);
    await openStoreCount();
    scanIn(COUNT_LABEL, `  ${G1}\r\n`);
    scanIn(COUNT_LABEL, "ENZ-SS27-PACE-TEE-CHARCOAL-M");
    scanIn(COUNT_LABEL, "sku-pace-tee-charcoal-m");
    expect(shown()).toEqual(["3"]);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it.each([
    ["a wrong check digit", BAD_CHECK],
    ["an unknown GTIN", UNKNOWN],
  ])("AC2: %s says Unknown code, counts nothing and does not crash", async (_, code) => {
    await giveGtin("sty-pace-tee", "sku-pace-tee-charcoal-m", G1);
    await openStoreCount();
    expect(() => scanIn(COUNT_LABEL, code)).not.toThrow();
    expect(await screen.findByRole("alert")).toHaveTextContent("Unknown code");
    expect(shown()).toEqual([]);
    expect(screen.getByLabelText(COUNT_LABEL)).toBeInTheDocument();
  });

  it("R4: a GTIN held by two SKUs matches none: Unknown code, no crash", async () => {
    await giveGtin("sty-pace-tee", "sku-pace-tee-charcoal-m", G1);
    await giveGtin("sty-flex-jogger", "sku-flex-jogger-charcoal-l", G1);
    await openStoreCount();
    expect(() => scanIn(COUNT_LABEL, G1)).not.toThrow();
    expect(await screen.findByRole("alert")).toHaveTextContent("Unknown code");
    expect(shown()).toEqual([]);
    // Each SKU's code still counts.
    scanIn(COUNT_LABEL, "ENZ-SS27-PACE-TEE-CHARCOAL-M");
    expect(shown()).toEqual(["1"]);
  });
});

// ---------- pick (AC1, AC2, AC4) ----------
// tr-seed-5 at Bhiwandi walks as three rows; the first is A-01-06, flex jogger charcoal S ×10, then pace tee bone M.
const R1 = { binId: "A-01-06", skuId: "sku-flex-jogger-charcoal-s" };
const R2 = { skuId: "sku-pace-tee-bone-m" };
async function openBatch() {
  await transferBatchRepo.create({ number: "TB-000001", transferIds: ["tr-seed-5"], dispatchDay: "Tue", status: "open" } as never);
  renderAs(<Pick />, WAREHOUSE);
  fireEvent.click(await screen.findByRole("button", { name: /TB-000001/ }));
  await screen.findByLabelText("Progress");
}

describe("E6.5 pick: GTIN scans and the row picture", () => {
  it("AC1: the row's GTIN counts one, then its code and id count on", async () => {
    await giveGtin("sty-flex-jogger", R1.skuId, G1);
    await openBatch();
    scanIn(/^Scan/, R1.binId);
    scanIn(/^Scan/, ` ${G1} `);
    expect(alertText()).toBe("");
    expect(screen.getByText(/^1 of 10/)).toBeInTheDocument();
    scanIn(/^Scan/, "ENZ-SS27-FLEX-JOGGER-CHARCOAL-S");
    scanIn(/^Scan/, R1.skuId);
    expect(screen.getByText(/^3 of 10/)).toBeInTheDocument();
  });

  it.each([
    ["the GTIN of a different SKU", G2],
    ["an unknown GTIN", UNKNOWN],
    ["a wrong check digit", BAD_CHECK],
  ])("AC2: %s is Wrong item and counts nothing", async (_, code) => {
    await giveGtin("sty-flex-jogger", R1.skuId, G1);
    await giveGtin("sty-pace-tee", R2.skuId, G2);
    await openBatch();
    scanIn(/^Scan/, R1.binId);
    scanIn(/^Scan/, code);
    expect(alertText()).toBe("Wrong item");
    expect(screen.getByText(/^0 of 10/)).toBeInTheDocument();
  });

  it("AC2: a GTIN before the bin is still the wrong bin", async () => {
    await giveGtin("sty-flex-jogger", R1.skuId, G1);
    await openBatch();
    scanIn(/^Scan/, G1);
    expect(alertText()).toBe(`Wrong bin — go to ${R1.binId}`);
  });

  it("AC4: a colour with no picture shows its swatch (md) beside the row name, no img", async () => {
    await openBatch();
    expect(document.querySelector('[data-slot="swatch"].size-24')).not.toBeNull();
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByText(/Flex Jogger · Charcoal · S/)).toBeInTheDocument();
  });

  it("AC4: a colour with a picture shows it beside the row name, named by the row", async () => {
    await imageRepo.createWithId("img-sty-flex-jogger-charcoal", { styleId: "sty-flex-jogger", colourCode: "charcoal", src: "/images/styles/flex-jogger-sage.svg" });
    await openBatch();
    const img = await screen.findByRole("img");
    expect(img.getAttribute("src")).toMatch(/\/images\/styles\/flex-jogger-sage\.svg$/);
    expect(img).toHaveAttribute("alt", expect.stringMatching(/Flex Jogger · Charcoal · S/));
    expect(document.querySelector('[data-slot="swatch"].size-24')).toBeNull();
  });
});

// ---------- putaway (AC1, AC2) ----------
const SAGE_M = "sku-flex-jogger-sage-m"; // 16 waiting at Bhiwandi, no bin
const CHARCOAL_L = "sku-flex-jogger-charcoal-l"; // 58 waiting
const ITEM = "Scan an item";
const BIN = "Scan the bin";

describe("E6.5 putaway: GTIN scans", () => {
  it("AC1: a GTIN with spaces finds the queue row, as the code does", async () => {
    await giveGtin("sty-flex-jogger", SAGE_M, G1);
    renderAs(<HandheldPutaway />, WAREHOUSE);
    await screen.findByLabelText(ITEM);
    scanIn(ITEM, `  ${G1}  `);
    expect(await screen.findByText(/16 waiting/)).toBeInTheDocument();
    expect(screen.getByLabelText("Suggested bins")).toBeInTheDocument();
  });

  it("AC1: a GTIN during the bin step starts that item instead", async () => {
    await giveGtin("sty-flex-jogger", CHARCOAL_L, G2);
    renderAs(<HandheldPutaway />, WAREHOUSE);
    await screen.findByLabelText(ITEM);
    scanIn(ITEM, SAGE_M);
    await screen.findByLabelText(BIN);
    scanIn(BIN, G2);
    expect(await screen.findByText(/58 waiting/)).toBeInTheDocument();
    expect(screen.queryByText(/16 waiting/)).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each([
    ["an unknown GTIN", UNKNOWN],
    ["a wrong check digit", BAD_CHECK],
    ["the GTIN of an item with nothing waiting", G2],
  ])("AC2: %s says Nothing of this item waits for a bin", async (_, code) => {
    await giveGtin("sty-pace-tee", "sku-pace-tee-ember-s", G2);
    renderAs(<HandheldPutaway />, WAREHOUSE);
    await screen.findByLabelText(ITEM);
    scanIn(ITEM, code);
    expect(await screen.findByText("Nothing of this item waits for a bin")).toBeInTheDocument();
    expect(screen.queryByLabelText(BIN)).toBeNull();
  });
});
