// E6.4 edge cases: the till, the till return swap and the customer-return exchange scan by GTIN (R4),
// the till picture (R6, §4.5) and the GTIN line on the style detail grid (§4.2).
import { skusOf, type Style } from "@enzi/domain/product/style";
import { onHand } from "@enzi/domain/stock/ledger";
import { fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import seedStyles from "@/src/data/seed/stock/styles.json";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { imageRepo } from "@/src/modules/stock/images/data";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { styleRepo } from "@/src/modules/stock/styles/data";
import { StyleDetail } from "@/src/modules/stock/styles/style-detail";
import { orderRepo } from "../orders/data";
import { ReturnDetail } from "../customer-returns/return-detail";
import { ALL, saleRepo, sessionRepo, useSell } from "./data";
import { SaleView } from "./sale-view";
import { TillPage } from "./till-page";

const nav = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: nav.push, replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const PRIYA = "usr-priya"; // store manager, Bandra
const SUPPORT = "usr-neha";
const FOUNDER = "usr-sujith";
const BANDRA = "loc-store-bandra";
const BHIWANDI = "loc-bhiwandi";
const PACE = "sty-pace-tee";
const EMBER_S = "sku-pace-tee-ember-s";
const BONE_S = "sku-pace-tee-bone-s";
const GTIN = "2000000001166";
const GTIN_2 = "2000000001173"; // a second valid GTIN-13 (check digit 3)
const WRONG = "2000000001167"; // GTIN with the wrong check digit
const styles = seedStyles as never as Style[];
const allSkus = styles.flatMap((s) => skusOf(s).map((k) => ({ ...k, style: s })));

beforeAll(() => {
  // jsdom lacks what Radix Select calls when it opens.
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
});
beforeEach(() => {
  localStorage.clear();
  nav.push.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const giveGtins = async (styleId: string, gtins: Record<string, string>) => {
  const s = (await styleRepo.get(styleId)) as Style;
  await styleRepo.update(styleId, { gtins: { ...(s.gtins ?? {}), ...gtins } } as Partial<Style>);
};
const openTill = () => sessionRepo.create({ storeId: BANDRA, openedAt: "2026-12-11T09:00:00.000Z", openedBy: "x", float: 2000, status: "open" });
const ledger = async () => (await ledgerRepo.list({ pageSize: 100_000 })).items;
const ready = (moves: Awaited<ReturnType<typeof ledger>>, skuId: string, loc: string) => onHand(moves, { skuId, locationId: loc, state: "ready", ownerId: "co-in" });
async function stocked(loc: string, min: number, not: (k: (typeof allSkus)[number]) => boolean = () => false) {
  const moves = await ledger();
  const hit = allSkus.find((k) => !not(k) && ready(moves, k.id, loc) >= min && k.style.memberPrice !== undefined);
  if (!hit) throw new Error("no stocked SKU");
  return hit;
}

const scan = async (value: string, how: "click" | "enter" = "click") => {
  const box = await screen.findByLabelText("SKU code");
  fireEvent.change(box, { target: { value } });
  if (how === "enter") fireEvent.keyDown(box, { key: "Enter" });
  else fireEvent.click(screen.getByRole("button", { name: "Add item" }));
};
const cartLine = (qty: number) => `Pace Tee · Ember · S × ${qty}`;

describe("till scans by barcode (AC 1, R4)", () => {
  beforeEach(async () => {
    await giveGtins(PACE, { [EMBER_S]: GTIN });
    await openTill();
  });

  it("a GTIN with spaces around it is trimmed and adds Pace Tee · Ember · S; the box clears", async () => {
    renderAs(<TillPage />, PRIYA);
    await scan(`  ${GTIN}  `);
    expect(await screen.findByText(cartLine(1))).toBeInTheDocument();
    expect(screen.getByLabelText("SKU code")).toHaveValue("");
  });

  it("a GTIN entered with Enter (the scanner's suffix) adds the line, and a second scan raises the quantity to 2", async () => {
    renderAs(<TillPage />, PRIYA);
    await scan(GTIN, "enter");
    expect(await screen.findByText(cartLine(1))).toBeInTheDocument();
    await scan(GTIN, "enter");
    expect(await screen.findByText(cartLine(2))).toBeInTheDocument();
    expect(screen.queryByText(cartLine(1))).toBeNull();
  });

  it("the code in lower case and the id in upper case still add the same line as the GTIN", async () => {
    renderAs(<TillPage />, PRIYA);
    await scan("enz-ss27-pace-tee-ember-s");
    expect(await screen.findByText(cartLine(1))).toBeInTheDocument();
    await scan(EMBER_S.toUpperCase());
    expect(await screen.findByText(cartLine(2))).toBeInTheDocument();
    await scan(GTIN);
    expect(await screen.findByText(cartLine(3))).toBeInTheDocument();
  });

  it(`wrong check digit ${WRONG} gives the R4 sentence and adds nothing`, async () => {
    renderAs(<TillPage />, PRIYA);
    await scan(WRONG);
    expect(await screen.findByRole("alert")).toHaveTextContent(`No item with the code ${WRONG}`);
    expect(screen.queryByText(/Pace Tee · Ember · S ×/)).toBeNull();
  });

  it("a GTIN is matched exactly: 12 of its digits, or it with a letter after, is refused", async () => {
    renderAs(<TillPage />, PRIYA);
    await scan(GTIN.slice(0, 12));
    expect(await screen.findByRole("alert")).toHaveTextContent(`No item with the code ${GTIN.slice(0, 12)}`);
    await scan(`${GTIN}X`);
    expect(await screen.findByRole("alert")).toHaveTextContent(`No item with the code ${GTIN}X`);
    expect(screen.queryByText(/Pace Tee · Ember · S ×/)).toBeNull();
  });

  it("a blank or spaces-only scan gives the (empty) sentence", async () => {
    renderAs(<TillPage />, PRIYA);
    await scan("   ");
    expect(await screen.findByRole("alert")).toHaveTextContent("No item with the code (empty)");
  });

  it("a GTIN held by two SKUs matches none: refused with the sentence, nothing added", async () => {
    await giveGtins(PACE, { [BONE_S]: GTIN });
    renderAs(<TillPage />, PRIYA);
    await scan(GTIN);
    expect(await screen.findByRole("alert")).toHaveTextContent(`No item with the code ${GTIN}`);
    expect(screen.queryByText(/Pace Tee · .* ×/)).toBeNull();
  });

  it("a style without GTINs still adds by its code", async () => {
    const other = await stocked(BANDRA, 1, (k) => k.style.id === PACE);
    expect(other.style.gtins).toBeUndefined();
    renderAs(<TillPage />, PRIYA);
    await scan(other.code);
    expect(await screen.findByText(`${other.style.name} · ${other.colour.name} · ${other.size} × 1`)).toBeInTheDocument();
  });
});

describe("till picture (AC 3, R6, §4.5)", () => {
  beforeEach(openTill);
  const swatches = () => document.querySelectorAll('[data-slot="swatch"]').length;

  it("Ember shows the seeded picture with the base path in front of its src", async () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_PATH", "/enzi-erp-backoffice");
    renderAs(<TillPage />, PRIYA);
    fireEvent.click(await screen.findByRole("radio", { name: "Pace Tee" }));
    fireEvent.click(await screen.findByRole("radio", { name: "Ember" }));
    expect(await screen.findByAltText("Pace Tee in Ember")).toHaveAttribute("src", "/enzi-erp-backoffice/images/styles/pace-tee-ember.svg");
  });

  it("no picture or swatch before a colour is chosen; Bone shows one swatch and no img; back to Ember swaps in the picture", async () => {
    renderAs(<TillPage />, PRIYA);
    fireEvent.click(await screen.findByRole("radio", { name: "Pace Tee" }));
    await screen.findByRole("radio", { name: "Bone" });
    const before = swatches();
    expect(screen.queryByRole("img")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Bone" }));
    await waitFor(() => expect(swatches()).toBe(before + 1));
    expect(screen.queryByRole("img")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Ember" }));
    expect(await screen.findByAltText("Pace Tee in Ember")).toBeInTheDocument();
    expect(swatches()).toBe(before);
  });

  it("choosing another style clears the colour, so the picture goes", async () => {
    renderAs(<TillPage />, PRIYA);
    fireEvent.click(await screen.findByRole("radio", { name: "Pace Tee" }));
    fireEvent.click(await screen.findByRole("radio", { name: "Ember" }));
    await screen.findByAltText("Pace Tee in Ember");
    const other = styles.find((s) => s.id !== PACE)!;
    fireEvent.click(screen.getByRole("radio", { name: other.name }));
    await waitFor(() => expect(screen.queryByAltText("Pace Tee in Ember")).toBeNull());
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("an uploaded data-URL picture is used as it is, without the base path", async () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_PATH", "/enzi-erp-backoffice");
    const data = "data:image/jpeg;base64,AAAA";
    await imageRepo.createWithId("img-sty-pace-tee-bone", { styleId: PACE, colourCode: "bone", src: data } as never);
    renderAs(<TillPage />, PRIYA);
    fireEvent.click(await screen.findByRole("radio", { name: "Pace Tee" }));
    fireEvent.click(await screen.findByRole("radio", { name: "Bone" }));
    expect(await screen.findByAltText("Pace Tee in Bone")).toHaveAttribute("src", data);
  });
});

describe("till return swap by barcode (AC 2)", () => {
  /** A member's two-piece sale at Bandra, one piece returned through the dialog, then Exchange opened. */
  async function swapOpen() {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 11, 12) });
    const sku = await stocked(BANDRA, 3);
    await openTill();
    localStorage.setItem(SESSION_KEY, PRIYA);
    const sell = renderHook(() => useSell(), { wrapper: AppProviders }).result.current;
    const customer = { id: "cus-001", phone: "+919800010001", addresses: [], member: { joinedAt: "2026-01-06", via: "online", otpVerifiedAt: "2026-01-06", tier: "founding", consent: { whatsapp: true, email: true }, preferredChannel: "email" } };
    const res = await sell({ storeId: BANDRA, lines: [{ skuId: sku.id, qty: 2 }], tenders: [{ method: "card", amount: sku.style.memberPrice! * 2 }], customer } as never);
    if (!res.ok) throw new Error(res.error);
    render(<SaleView id={res.sale.id} />, { wrapper: AppProviders });
    fireEvent.click(await screen.findByRole("button", { name: "Return items" }));
    fireEvent.change(await screen.findByLabelText(`Ready (${sku.id})`), { target: { value: "1" } });
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Reason" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("option", { name: "Defect" }));
    fireEvent.click(screen.getByRole("button", { name: "Refund as store credit" }));
    expect(await screen.findByRole("status")).toHaveTextContent(/Refunded .* as store credit/);
    fireEvent.click(screen.getByRole("button", { name: "Exchange" }));
    return { sku, sale: res.sale };
  }
  const swapTo = (value: string) => {
    fireEvent.change(screen.getByLabelText("Exchange for SKU code"), { target: { value } });
    fireEvent.click(screen.getByRole("button", { name: "Complete exchange" }));
  };

  it("accepts a GTIN: the exchange sale is for that SKU and the screen moves to it", async () => {
    const target = await stocked(BANDRA, 1);
    await giveGtins(target.style.id, { [target.id]: GTIN_2 });
    await swapOpen();
    const before = (await saleRepo.list(ALL)).total;
    swapTo(` ${GTIN_2} `);
    await waitFor(() => expect(nav.push).toHaveBeenCalledTimes(1));
    const sales = (await saleRepo.list(ALL)).items;
    expect(sales.length).toBe(before + 1);
    const made = sales.find((s) => nav.push.mock.calls[0]![0].includes(s.id))!;
    expect(made.lines.map((l) => l.skuId)).toEqual([target.id]);
  });

  it(`a wrong check digit and an unknown code give their sentence and make no sale`, async () => {
    await giveGtins(PACE, { [EMBER_S]: GTIN });
    await swapOpen();
    const before = (await saleRepo.list(ALL)).total;
    swapTo(WRONG);
    expect(await screen.findByRole("alert")).toHaveTextContent(`No item with the code ${WRONG}`);
    swapTo("NOPE-123");
    expect(await screen.findByRole("alert")).toHaveTextContent("No item with the code NOPE-123");
    expect((await saleRepo.list(ALL)).total).toBe(before);
    expect(nav.push).not.toHaveBeenCalled();
  });
});

describe("customer-return exchange by barcode (AC 2)", () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-11T06:30:00.000Z") }));
  const exchangeFor = async (value: string) => {
    fireEvent.change(await screen.findByLabelText("Exchange for SKU code"), { target: { value } });
    fireEvent.click(screen.getByRole("button", { name: "Exchange" }));
  };

  it("RET-000001 (refunded, web) accepts a GTIN: one exchange order for that SKU", async () => {
    const target = await stocked(BHIWANDI, 1);
    await giveGtins(target.style.id, { [target.id]: GTIN_2 });
    const before = (await orderRepo.list(ALL)).total;
    renderAs(<ReturnDetail id="ret-seed-01" />, SUPPORT);
    await exchangeFor(GTIN_2);
    await waitFor(() => expect(nav.push).toHaveBeenCalledTimes(1));
    const orders = (await orderRepo.list(ALL)).items;
    expect(orders.length).toBe(before + 1);
    const made = orders.find((o) => nav.push.mock.calls[0]![0].includes(o.id))!;
    expect(made.lines.map((l: { skuId: string }) => l.skuId)).toEqual([target.id]);
    expect(screen.queryByText(/No item with the code/)).toBeNull();
  });

  it("a wrong check digit and an unknown code give their sentence and write no order", async () => {
    await giveGtins(PACE, { [EMBER_S]: GTIN });
    const before = (await orderRepo.list(ALL)).total;
    renderAs(<ReturnDetail id="ret-seed-01" />, SUPPORT);
    await exchangeFor(WRONG);
    expect(await screen.findByRole("alert")).toHaveTextContent(`No item with the code ${WRONG}`);
    await exchangeFor("NOPE-123");
    expect(await screen.findByRole("alert")).toHaveTextContent("No item with the code NOPE-123");
    expect((await orderRepo.list(ALL)).total).toBe(before);
    expect(nav.push).not.toHaveBeenCalled();
  });
});

describe("style detail grid GTIN line (AC 4, §4.2)", () => {
  const cellOf = (text: string) => screen.getByText(text).parentElement!;

  it("the GTIN sits in the cell of its own SKU code only; the other cells read No barcode", async () => {
    await giveGtins(PACE, { [EMBER_S]: GTIN, [BONE_S]: GTIN_2 });
    renderAs(<StyleDetail id={PACE} />, FOUNDER);
    await screen.findByText(GTIN);
    expect(cellOf(GTIN)).toHaveTextContent("ENZ-SS27-PACE-TEE-EMBER-S");
    expect(cellOf(GTIN)).not.toHaveTextContent("No barcode");
    expect(cellOf(GTIN_2)).toHaveTextContent("ENZ-SS27-PACE-TEE-BONE-S");
    expect(screen.getAllByText(GTIN)).toHaveLength(1);
    expect(cellOf("ENZ-SS27-PACE-TEE-EMBER-M")).toHaveTextContent("No barcode");
    const total = skusOf((await styleRepo.get(PACE)) as Style).length;
    expect(screen.getAllByText("No barcode")).toHaveLength(total - 2);
  });

  it("one barcode line per SKU cell: GTIN lines plus No barcode lines equal colours × sizes", async () => {
    await giveGtins(PACE, { [EMBER_S]: GTIN });
    renderAs(<StyleDetail id={PACE} />, FOUNDER);
    await screen.findByText(GTIN);
    const pace = (await styleRepo.get(PACE)) as Style;
    expect(screen.getAllByText("No barcode").length + 1).toBe(pace.colours.length * pace.sizes.length);
  });

  it("a style with no GTINs shows No barcode under every code and no 13-digit line", async () => {
    renderAs(<StyleDetail id="sty-shift-hoodie" />, FOUNDER);
    await screen.findByText("ENZ-SS27-SHIFT-HOODIE-BONE-S");
    expect(cellOf("ENZ-SS27-SHIFT-HOODIE-BONE-S")).toHaveTextContent("No barcode");
    expect(screen.queryByText(/^\d{13}$/)).toBeNull();
  });
});
