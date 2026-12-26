// E38.1 AC1: each real screen, with a full storage, shows the sentence exactly once.
import { skusOf, type Style } from "@enzi/domain/product/style";
import { onHand } from "@enzi/domain/stock/ledger";
import { configure, fireEvent, renderHook, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { poRepo } from "@/src/modules/buying/purchase-orders/data";
import { PurchaseOrderDetail } from "@/src/modules/buying/purchase-orders/po-detail";
import { ImportPage } from "@/src/modules/money/bank/import-page";
import { lineRepo } from "@/src/modules/money/bank/lines";
import { customerReturnRepo } from "@/src/modules/selling/customer-returns/data";
import { ReturnDetail } from "@/src/modules/selling/customer-returns/return-detail";
import { ReturnForm } from "@/src/modules/selling/customer-returns/return-form";
import { ALL, saleRepo, sessionRepo, useSell } from "@/src/modules/selling/till/data";
import { SaleView } from "@/src/modules/selling/till/sale-view";
import { TillPage } from "@/src/modules/selling/till/till-page";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { AppProviders } from "./providers";
import seedStyles from "./seed/stock/styles.json";
import { SESSION_KEY } from "./session";
import { SENTENCE, storageFullTests, expectSentenceOnce, refuseWrites, renderConsole } from "./storage-full.test-utils";

const nav = vi.hoisted(() => ({ query: "", push: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: vi.fn() }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(nav.query),
}));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30_000 });
storageFullTests();

const PRIYA = "usr-priya"; // store manager, Bandra
const SUPPORT = "usr-neha";
const WAREHOUSE = "usr-rajesh";
const FINANCE = "usr-farah";
const BANDRA = "loc-store-bandra";
const allSkus = (seedStyles as never as Style[]).flatMap((s) => skusOf(s).map((k) => ({ ...k, style: s })));

beforeAll(() => {
  // jsdom lacks what Radix Select calls when it opens.
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
});
beforeEach(() => {
  localStorage.clear();
  nav.query = "";
  nav.push.mockClear();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 11, 12) });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const chooseDefect = async () => {
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Reason" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: "Defect" }));
};
async function stocked() {
  const moves = (await ledgerRepo.list({ pageSize: 100_000 })).items;
  const hit = allSkus.find((k) => k.style.memberPrice !== undefined && onHand(moves, { skuId: k.id, locationId: BANDRA, state: "ready", ownerId: "co-in" }) >= 3);
  if (!hit) throw new Error("no stocked SKU");
  return hit;
}
const openTill = () => sessionRepo.create({ storeId: BANDRA, openedAt: "2026-12-11T09:00:00.000Z", openedBy: "x", float: 2000, status: "open" });

/** The till with one item in the basket and the cash typed in. */
async function readyToPay() {
  const sku = await stocked();
  await openTill();
  renderConsole(<TillPage />, PRIYA);
  fireEvent.change(await screen.findByLabelText("SKU code"), { target: { value: sku.code } });
  click("Add item");
  await screen.findByText(`${sku.style.name} · ${sku.colour.name} · ${sku.size} × 1`);
  click("Take payment");
  fireEvent.change(await screen.findByLabelText("Cash received (₹)"), { target: { value: String(sku.style.mrp) } });
}

/** The receipt of a sale of two to a member, with the return dialog filled in for one piece. */
async function readyToReturn() {
  const sku = await stocked();
  await openTill();
  localStorage.setItem(SESSION_KEY, PRIYA);
  const hook = renderHook(() => useSell(), { wrapper: AppProviders });
  const res = await hook.result.current({
    storeId: BANDRA,
    lines: [{ skuId: sku.id, qty: 2 }],
    tenders: [{ method: "card", amount: sku.style.memberPrice! * 2 }],
    customer: { id: "cus-001", phone: "+919800010001", addresses: [], member: { joinedAt: "2026-01-06", via: "online", otpVerifiedAt: "2026-01-06", tier: "founding", consent: { whatsapp: true, email: true }, preferredChannel: "email" } },
  });
  if (!res.ok) throw new Error(res.error);
  hook.unmount(); // only the screen's own providers may listen
  renderConsole(<SaleView id={res.sale.id} />, PRIYA);
  fireEvent.click(await screen.findByRole("button", { name: "Return items" }));
  fireEvent.change(await screen.findByLabelText(`Ready (${sku.id})`), { target: { value: "1" } });
  await chooseDefect();
  return sku;
}

describe("AC1: a full storage on the real screens", () => {
  it("till sale", async () => {
    await readyToPay();
    const before = (await saleRepo.list(ALL)).total;
    refuseWrites();
    click("Complete sale");
    await expectSentenceOnce();
    expect(screen.getAllByText(SENTENCE)).toHaveLength(1);
    expect(nav.push).not.toHaveBeenCalled();
    expect((await saleRepo.list(ALL)).total).toBe(before);
  });

  it("till sale that fills the storage half way: stock is written, the sale is refused", async () => {
    await readyToPay();
    refuseWrites((key) => key === "enzi:v1:pos-sales");
    click("Complete sale");
    await expectSentenceOnce();
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("till return", async () => {
    await readyToReturn();
    const before = (await customerReturnRepo.list(ALL)).total;
    refuseWrites();
    click("Refund as store credit");
    await expectSentenceOnce();
    expect(screen.getAllByText(SENTENCE)).toHaveLength(1);
    expect(screen.queryByText(/^Refunded/)).not.toBeInTheDocument();
    expect((await customerReturnRepo.list(ALL)).total).toBe(before);
  });

  it("exchange at the till", async () => {
    const sku = await readyToReturn();
    click("Refund as store credit");
    await screen.findByText(/^Refunded/);
    click("Exchange");
    fireEvent.change(await screen.findByLabelText("Exchange for SKU code"), { target: { value: sku.code } });
    const before = (await saleRepo.list(ALL)).total;
    refuseWrites();
    click("Complete exchange");
    await expectSentenceOnce();
    expect(screen.getAllByText(SENTENCE)).toHaveLength(1);
    expect(nav.push).not.toHaveBeenCalled();
    expect((await saleRepo.list(ALL)).total).toBe(before);
  });

  it("customer return: the request form", async () => {
    nav.query = "order=ord-seed-26";
    renderConsole(<ReturnForm />, SUPPORT);
    fireEvent.change(await screen.findByLabelText("Returning now"), { target: { value: "1" } });
    await chooseDefect();
    refuseWrites();
    click("Request return");
    await expectSentenceOnce();
    expect(screen.getAllByText(SENTENCE)).toHaveLength(1);
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("customer return: a step on the return itself", async () => {
    renderConsole(<ReturnDetail id="ret-seed-08" />, SUPPORT);
    await screen.findByRole("button", { name: "Approve" });
    refuseWrites();
    click("Approve");
    await expectSentenceOnce();
    expect(screen.getAllByText(SENTENCE)).toHaveLength(1);
    expect((await customerReturnRepo.get("ret-seed-08"))?.status).toBe("requested");
  });

  it("bank import: not also 'Could not save. Try again.' (AC3)", async () => {
    vi.setSystemTime(new Date("2026-12-22T10:00:00"));
    renderConsole(<ImportPage id="bank-in-main" />, FINANCE);
    const text = await screen.findByLabelText("Or paste the statement");
    fireEvent.change(text, { target: { value: "Date,Description,Reference,Amount\n01/12/2026,Fee,,-250.00\n" } });
    await screen.findByRole("table", { name: /^Preview: 1 line/ });
    refuseWrites();
    click("Import");
    await expectSentenceOnce();
    expect(screen.getAllByText(SENTENCE)).toHaveLength(1);
    expect(nav.push).not.toHaveBeenCalled();
    expect((await lineRepo.list(ALL)).total).toBe(0);
  });

  it("material issue to a factory: one pop-up, and the dialog keeps its own message (AC2)", async () => {
    const PO = "po-in-000222";
    renderConsole(<PurchaseOrderDetail id={PO} />, WAREHOUSE);
    fireEvent.click(await screen.findByRole("button", { name: "Issue materials" }));
    const dialog = await screen.findByRole("dialog");
    const from = within(dialog).getByLabelText("From");
    await waitFor(() => expect(within(from).getByRole("option", { name: "Bhiwandi warehouse" })).toBeInTheDocument());
    fireEvent.change(from, { target: { value: "loc-bhiwandi" } });
    fireEvent.change(within(dialog).getByLabelText(/Single jersey 180 gsm/), { target: { value: "10" } });
    refuseWrites();
    fireEvent.click(within(dialog).getByRole("button", { name: "Issue" }));
    await expectSentenceOnce();
    expect(within(dialog).getAllByText(SENTENCE)).toHaveLength(1);
    expect((await poRepo.get(PO))?.issues).toBeUndefined();
  });
});
