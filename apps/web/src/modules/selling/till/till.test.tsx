import { skusOf } from "@enzi/domain/product/style";
import { POS_REF } from "@enzi/domain/sales/pos-sale";
import { onHand } from "@enzi/domain/stock/ledger";
import { ValidationError } from "@enzi/domain";
import { fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import seedStyles from "@/src/data/seed/stock/styles.json";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { ALL as ALL_CUSTOMERS, creditRepo, customerRepo, pointsRepo } from "../customers/data";
import { taxInvoiceRepo } from "../tax-invoices/data";
import { ALL, saleRepo, sessionRepo, useSell } from "./data";
import { SaleView } from "./sale-view";
import { TillPage } from "./till-page";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const FOUNDER = "usr-sujith";
const PRIYA = "usr-priya"; // store manager, Bandra
const BANDRA = "loc-store-bandra";
const KHAN = "loc-store-khan";
const NOW = new Date(2026, 11, 11, 12);
const styles = seedStyles as never as import("@enzi/domain/product/style").Style[];
const allSkus = styles.flatMap((s) => skusOf(s).map((k) => ({ ...k, style: s })));

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
});
afterEach(() => vi.useRealTimers());

const ledger = async () => (await ledgerRepo.list({ pageSize: 100_000 })).items;
const readyAt = (moves: Awaited<ReturnType<typeof ledger>>, skuId: string, at: string) => onHand(moves, { skuId, locationId: at, state: "ready", ownerId: "co-in" });
/** A SKU the store has at least `min` of, optionally of a style with a member price. */
async function stocked(store: string, min = 1, memberPriced = false) {
  const moves = await ledger();
  const hit = allSkus.find((k) => readyAt(moves, k.id, store) >= min && (!memberPriced || k.style.memberPrice !== undefined));
  if (!hit) throw new Error(`no stocked SKU at ${store}`);
  return hit;
}
const openTill = (storeId: string) =>
  sessionRepo.create({ storeId, openedAt: "2026-12-11T09:00:00.000Z", openedBy: "x", float: 2000, status: "open" });
const sellHook = (userId: string) => {
  localStorage.setItem(SESSION_KEY, userId);
  return renderHook(() => useSell(), { wrapper: AppProviders }).result.current;
};
/** The seed leaves Bandra's till open today; these tests start from a closed till. */
const shutTill = async (storeId: string) => {
  for (const s of (await sessionRepo.list(ALL)).items.filter((x) => x.storeId === storeId && x.status === "open")) await sessionRepo.update(s.id, { status: "closed" });
};
const counts = async () => ({
  moves: (await ledger()).length,
  sales: (await saleRepo.list(ALL)).total,
  invoices: (await taxInvoiceRepo.list(ALL)).total,
  points: (await pointsRepo.list(ALL)).total,
  credit: (await creditRepo.list(ALL)).total,
});

describe("useSell", () => {
  it("one sale writes the ledger, the sale, the invoice and the points", async () => {
    const sku = await stocked(BANDRA, 1, true);
    await openTill(BANDRA);
    const before = readyAt(await ledger(), sku.id, BANDRA);
    const invoicesBefore = (await taxInvoiceRepo.list(ALL)).items.filter((i) => i.number.startsWith("MH-BD-2627-")).length;
    const sell = sellHook(PRIYA);
    const customer = { id: "cus-001", phone: "+919800010001", addresses: [], member: { joinedAt: "2026-01-06", via: "online" as const, otpVerifiedAt: "2026-01-06", tier: "founding" as const, consent: { whatsapp: true, email: true }, preferredChannel: "email" as const } };
    const res = await sell({ storeId: BANDRA, lines: [{ skuId: sku.id, qty: 1 }], tenders: [{ method: "card", amount: sku.style.memberPrice! }], customer });
    if (!res.ok) throw new Error(res.error);
    expect(readyAt(await ledger(), sku.id, BANDRA)).toBe(before - 1);
    expect((await ledger()).filter((m) => m.refType === POS_REF && m.refId === res.sale.number).every((m) => m.kind === "sale" && m.qty < 0)).toBe(true);
    expect(res.sale.number).toMatch(/^BD-R-\d{4}$/);
    expect(res.invoice).toMatchObject({ refType: POS_REF, refId: res.sale.number, supplierGstin: "27AAEZD1234A1Z5", placeOfSupply: { stateCode: "27" } });
    expect(res.invoice.number).toBe(`MH-BD-2627-${String(invoicesBefore + 1).padStart(5, "0")}`);
    expect(res.invoice.totals.total).toBe(sku.style.memberPrice);
    const earned = (await pointsRepo.list(ALL)).items.filter((p) => p.ref === res.sale.number);
    expect(earned).toMatchObject([{ kind: "earn", customerId: "cus-001", points: Math.floor(sku.style.memberPrice! / 100) * 2 }]);
  });

  it("applies the member price only to a member", async () => {
    const sku = await stocked(BANDRA, 2, true);
    await openTill(BANDRA);
    const sell = sellHook(PRIYA);
    const guest = await sell({ storeId: BANDRA, lines: [{ skuId: sku.id, qty: 1 }], tenders: [{ method: "cash", amount: sku.style.mrp }] });
    const member = await sell({
      storeId: BANDRA,
      lines: [{ skuId: sku.id, qty: 1 }],
      tenders: [{ method: "cash", amount: sku.style.memberPrice! }],
      customer: { id: "cus-001", phone: "+919800010001", addresses: [], member: { joinedAt: "2026-01-06", via: "online", otpVerifiedAt: "2026-01-06", tier: "member", consent: { whatsapp: true, email: false }, preferredChannel: "whatsapp" } },
    });
    expect(guest.ok && guest.sale.lines[0].unitPrice).toBe(sku.style.mrp);
    expect(member.ok && member.sale.lines[0].unitPrice).toBe(sku.style.memberPrice);
  });

  it("gives change on cash, and refuses payments that do not cover the total", async () => {
    const sku = await stocked(BANDRA);
    await openTill(BANDRA);
    const sell = sellHook(PRIYA);
    const price = sku.style.mrp;
    const before = await counts();
    const short = await sell({ storeId: BANDRA, lines: [{ skuId: sku.id, qty: 1 }], tenders: [{ method: "cash", amount: price - 1 }] });
    expect(short).toMatchObject({ ok: false });
    expect(await counts()).toEqual(before);
    const paid = await sell({ storeId: BANDRA, lines: [{ skuId: sku.id, qty: 1 }], tenders: [{ method: "cash", amount: price + 500 }] });
    expect(paid.ok && paid.sale).toMatchObject({ changeGiven: 500, tenders: [{ method: "cash", amount: price + 500 }] });
  });

  it("a card tender carries the demo approval", async () => {
    const sku = await stocked(BANDRA);
    await openTill(BANDRA);
    const res = await sellHook(PRIYA)({ storeId: BANDRA, lines: [{ skuId: sku.id, qty: 1 }], tenders: [{ method: "card", amount: sku.style.mrp }] });
    expect(res.ok && res.sale.tenders[0]).toMatchObject({ method: "card", ref: "DEMO-APPROVED" });
  });

  it("a double click makes one sale", async () => {
    const sku = await stocked(BANDRA, 2);
    await openTill(BANDRA);
    const sell = sellHook(PRIYA);
    const input = { storeId: BANDRA, lines: [{ skuId: sku.id, qty: 1 }], tenders: [{ method: "card" as const, amount: sku.style.mrp }] };
    const before = await counts();
    const [a, b] = await Promise.all([sell(input), sell(input)]);
    expect(a.ok && b.ok && a.sale.number === b.sale.number).toBe(true);
    const after = await counts();
    expect(after.sales).toBe(before.sales + 1);
    expect(after.invoices).toBe(before.invoices + 1);
    expect(after.moves).toBe(before.moves + 1);
  });

  it("writes nothing when the ledger refuses", async () => {
    const sku = await stocked(BANDRA);
    await openTill(BANDRA);
    const sell = sellHook(PRIYA);
    vi.spyOn(ledgerRepo, "append").mockRejectedValueOnce(new ValidationError({ _: ["Not enough stock: demo"] }));
    const before = await counts();
    const res = await sell({ storeId: BANDRA, lines: [{ skuId: sku.id, qty: 1 }], tenders: [{ method: "card", amount: sku.style.mrp }] });
    expect(res).toEqual({ ok: false, error: "Not enough stock: demo" });
    expect(await counts()).toEqual(before);
  });

  it("refuses to sell more than the store has ready", async () => {
    const sku = await stocked(BANDRA);
    await openTill(BANDRA);
    const have = readyAt(await ledger(), sku.id, BANDRA);
    const res = await sellHook(PRIYA)({ storeId: BANDRA, lines: [{ skuId: sku.id, qty: have + 1 }], tenders: [{ method: "card", amount: sku.style.mrp * (have + 1) }] });
    expect(res).toMatchObject({ ok: false, error: expect.stringContaining("Not enough stock") });
  });

  it("a store user cannot sell at another store", async () => {
    const sku = await stocked(KHAN);
    await openTill(KHAN);
    const before = await counts();
    const res = await sellHook(PRIYA)({ storeId: KHAN, lines: [{ skuId: sku.id, qty: 1 }], tenders: [{ method: "card", amount: sku.style.mrp }] });
    expect(res).toEqual({ ok: false, error: "You can sell only at your own store" });
    expect(await counts()).toEqual(before);
  });

  it("the founder can sell at any store", async () => {
    const sku = await stocked(KHAN);
    await openTill(KHAN);
    const res = await sellHook(FOUNDER)({ storeId: KHAN, lines: [{ skuId: sku.id, qty: 1 }], tenders: [{ method: "card", amount: sku.style.mrp }] });
    expect(res.ok && res.invoice.number).toMatch(/^DL-KM-2627-\d{5}$/);
  });

  it("refuses roles that cannot sell", async () => {
    const sku = await stocked(BANDRA);
    await openTill(BANDRA);
    const before = await counts();
    for (const user of ["usr-anil", "usr-farah", "usr-neha"]) {
      const res = await sellHook(user)({ storeId: BANDRA, lines: [{ skuId: sku.id, qty: 1 }], tenders: [{ method: "card", amount: sku.style.mrp }] });
      expect(res.ok).toBe(false);
    }
    expect(await counts()).toEqual(before);
  });

  it("refuses a sale with no open session", async () => {
    await shutTill(BANDRA);
    const sku = await stocked(BANDRA);
    const res = await sellHook(PRIYA)({ storeId: BANDRA, lines: [{ skuId: sku.id, qty: 1 }], tenders: [{ method: "card", amount: sku.style.mrp }] });
    expect(res).toEqual({ ok: false, error: "Open a till session before selling" });
  });
});

describe("till page", () => {
  it("asks to open the till when no session is open, then shows the counter", async () => {
    await shutTill(BANDRA);
    renderAs(<TillPage />, PRIYA);
    expect(await screen.findByText("Open the till")).toBeInTheDocument();
    expect(screen.queryByLabelText("SKU code")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Float (₹)"), { target: { value: "2000" } });
    fireEvent.click(screen.getByRole("button", { name: "Open till" }));
    expect(await screen.findByLabelText("SKU code")).toBeInTheDocument();
    const [session] = (await sessionRepo.list(ALL)).items.filter((s) => s.status === "open");
    expect(session).toMatchObject({ storeId: BANDRA, float: 2000, openedBy: "Priya Nair" });
  });

  it("a store manager works at their own store, the founder picks one", async () => {
    await shutTill(BANDRA);
    const { unmount } = renderAs(<TillPage />, PRIYA);
    await screen.findByText("Open the till");
    expect(screen.getByText("Mumbai Bandra store")).toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: "Delhi Khan Market store" })).not.toBeInTheDocument();
    unmount();
    renderAs(<TillPage />, FOUNDER);
    fireEvent.click(await screen.findByRole("radio", { name: "Delhi Khan Market store" }));
    expect(await screen.findByText("Delhi Khan Market store", { selector: "p" })).toBeInTheDocument();
  });

  it("is read only for roles that cannot sell", async () => {
    for (const user of ["usr-anil", "usr-farah"]) {
      const { unmount } = renderAs(<TillPage />, user);
      expect(await screen.findByText("You can look at sales but not ring them up.")).toBeInTheDocument();
      expect(screen.queryByText("Open the till")).not.toBeInTheDocument();
      unmount();
    }
  });

  it("rings up a sale by SKU code and leads to the receipt", async () => {
    const sku = await stocked(BANDRA);
    await openTill(BANDRA);
    renderAs(<TillPage />, PRIYA);
    fireEvent.change(await screen.findByLabelText("SKU code"), { target: { value: sku.code.toLowerCase() } });
    fireEvent.click(screen.getByRole("button", { name: "Add item" }));
    expect(await screen.findByText(`${sku.style.name} · ${sku.colour.name} · ${sku.size} × 1`)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Take payment" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("button", { name: "Complete sale" })).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText("Cash received (₹)"), { target: { value: String(sku.style.mrp + 100) } });
    expect(within(dialog).getByRole("status")).toHaveTextContent("Change to give ₹100.00");
    fireEvent.click(within(dialog).getByRole("button", { name: "Complete sale" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith(expect.stringMatching(/^\/selling\/sales\/view\?id=sale-/)));
    expect((await saleRepo.list(ALL)).items.some((s) => s.changeGiven === 100)).toBe(true);
  });

  it("says so for an unknown code and shows no discount control", async () => {
    await openTill(BANDRA);
    renderAs(<TillPage />, PRIYA);
    fireEvent.change(await screen.findByLabelText("SKU code"), { target: { value: "NOPE" } });
    fireEvent.click(screen.getByRole("button", { name: "Add item" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No item with the code NOPE");
    expect(screen.queryByText(/discount/i)).not.toBeInTheDocument();
  });

  it("shows a size sold out here as Ready elsewhere, with the other stores and Bhiwandi", async () => {
    await openTill(BANDRA);
    const moves = await ledger();
    const sku = allSkus.find((k) => readyAt(moves, k.id, BANDRA) === 0 && readyAt(moves, k.id, "loc-bhiwandi") > 0)!;
    renderAs(<TillPage />, PRIYA);
    fireEvent.click(await screen.findByRole("radio", { name: sku.style.name }));
    fireEvent.click(await screen.findByRole("radio", { name: sku.colour.name }));
    const row = (await screen.findByRole("button", { name: sku.size })).closest("li")!;
    expect(row).toHaveTextContent("Ready elsewhere:");
    expect(row).toHaveTextContent(`Bhiwandi warehouse ${readyAt(moves, sku.id, "loc-bhiwandi")}`);
    expect(screen.getByRole("button", { name: sku.size })).toBeDisabled();
  });

  it("finds a customer by phone, shows points and credit, and prices at the member price", async () => {
    const sku = await stocked(BANDRA, 1, true);
    await openTill(BANDRA);
    renderAs(<TillPage />, PRIYA);
    fireEvent.change(await screen.findByLabelText("Customer mobile number"), { target: { value: "9800010001" } });
    fireEvent.click(screen.getByRole("button", { name: "Find customer" }));
    expect(await screen.findByText(/Aarav Shah · Member · \d+ points · store credit/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("SKU code"), { target: { value: sku.code } });
    fireEvent.click(screen.getByRole("button", { name: "Add item" }));
    expect(await screen.findByText(`Total ₹${sku.style.memberPrice!.toLocaleString("en-IN")}.00`)).toBeInTheDocument();
  });

  it("opens the enrolment dialog from the till", async () => {
    await openTill(BANDRA);
    renderAs(<TillPage />, PRIYA);
    fireEvent.click(await screen.findByRole("button", { name: "Enrol" }));
    expect(await screen.findByRole("dialog")).toHaveTextContent("Enrol a member");
  });

  it("starts every enrolment blank, so a second customer can be enrolled", async () => {
    await openTill(BANDRA);
    renderAs(<TillPage />, PRIYA);
    const enrolOne = async (phone: string) => {
      fireEvent.click(await screen.findByRole("button", { name: "Enrol" }));
      const d = await screen.findByRole("dialog");
      const field = within(d).getByLabelText("Mobile number");
      expect(field).toHaveValue("");
      expect(field).toBeEnabled();
      expect(within(d).queryByText(/Code sent/)).not.toBeInTheDocument();
      fireEvent.change(field, { target: { value: phone } });
      fireEvent.click(within(d).getByRole("button", { name: "Send code" }));
      fireEvent.change(await within(d).findByLabelText("Code"), { target: { value: "246810" } });
      fireEvent.click(within(d).getByRole("button", { name: "Enrol" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    };
    await enrolOne("9876543210");
    await enrolOne("9876543211");
    expect(await customerRepo.list(ALL_CUSTOMERS)).toMatchObject({ items: expect.arrayContaining([expect.objectContaining({ phone: "+919876543211" })]) });
  });
});

describe("receipt", () => {
  it("shows the store, lines, tenders, change, points and the invoice link", async () => {
    const sku = await stocked(BANDRA, 1, true);
    await openTill(BANDRA);
    const res = await sellHook(PRIYA)({
      storeId: BANDRA,
      lines: [{ skuId: sku.id, qty: 1 }],
      tenders: [{ method: "card", amount: sku.style.memberPrice! }],
      customer: { id: "cus-001", phone: "+919800010001", addresses: [], member: { joinedAt: "2026-01-06", via: "online", otpVerifiedAt: "2026-01-06", tier: "member", consent: { whatsapp: true, email: false }, preferredChannel: "whatsapp" } },
    });
    if (!res.ok) throw new Error(res.error);
    localStorage.setItem(SESSION_KEY, PRIYA);
    render(<AppProviders><SaleView id={res.sale.id} /></AppProviders>);
    expect(await screen.findByRole("heading", { name: res.sale.number })).toBeInTheDocument();
    expect(screen.getByText(/Mumbai Bandra store/)).toBeInTheDocument();
    expect(screen.getByText(/Card: ₹.* · Approved \(demo\)/)).toBeInTheDocument();
    expect(screen.getByText("Change given: ₹0.00")).toBeInTheDocument();
    expect(screen.getByText(`Points earned: ${Math.floor(sku.style.memberPrice! / 100)}`)).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: res.invoice.number })).toHaveAttribute("href", `/selling/tax-invoices/print?id=${res.invoice.id}`);
    expect(screen.getByRole("button", { name: "Print receipt" })).toBeInTheDocument();
  });

  it("reads a seeded sale and says so for an unknown one", async () => {
    const seeded = (await saleRepo.list(ALL)).items[0];
    const { unmount } = renderAs(<SaleView id={seeded.id} />, "usr-anil");
    expect(await screen.findByRole("heading", { name: seeded.number })).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: /^(MH|DL|KA|TG)-/ })).toBeInTheDocument();
    unmount();
    renderAs(<SaleView id="sale-nope" />);
    expect(await screen.findByText("We can't find that sale.")).toBeInTheDocument();
  });
});


describe("invoice recipient", () => {
  it("a walk-in sale is billed to Walk-in customer at no customer address, in the store's state", async () => {
    const sku = await stocked(BANDRA);
    await openTill(BANDRA);
    const res = await sellHook(PRIYA)({ storeId: BANDRA, lines: [{ skuId: sku.id, qty: 1 }], tenders: [{ method: "card", amount: sku.style.mrp }] });
    if (!res.ok) throw new Error(res.error);
    expect(res.invoice.recipient).toEqual({ name: "Walk-in customer", address: "Counter sale, Mumbai, MH" });
    expect(res.invoice.placeOfSupply.stateCode).toBe("27");
  });

  it("a customer without an address is billed by name only, never at the store registration address", async () => {
    const sku = await stocked(KHAN);
    await openTill(KHAN);
    const res = await sellHook(FOUNDER)({ storeId: KHAN, lines: [{ skuId: sku.id, qty: 1 }], tenders: [{ method: "card", amount: sku.style.mrp }], customer: { id: "cus-x", phone: "+919800099999", name: "Asha Rao", addresses: [] } });
    if (!res.ok) throw new Error(res.error);
    expect(res.invoice.recipient).toEqual({ name: "Asha Rao", address: "Counter sale, Delhi, DL" });
  });

  it("a customer with an address keeps it", async () => {
    const sku = await stocked(BANDRA);
    await openTill(BANDRA);
    const res = await sellHook(PRIYA)({ storeId: BANDRA, lines: [{ skuId: sku.id, qty: 1 }], tenders: [{ method: "card", amount: sku.style.mrp }], customer: { id: "cus-y", phone: "+919800099998", name: "Ira", addresses: [{ name: "Ira", line: "5 Hill Rd", city: "Pune", stateCode: "MH", pin: "411001" }] } });
    expect(res.ok && res.invoice.recipient.address).toBe("5 Hill Rd, Pune");
  });
});

describe("invoice date", () => {
  it("a sale at 00:30 local time is dated that local day, not the UTC day", async () => {
    vi.setSystemTime(new Date(2026, 11, 12, 0, 30));
    const sku = await stocked(BANDRA);
    await openTill(BANDRA);
    const res = await sellHook(PRIYA)({ storeId: BANDRA, lines: [{ skuId: sku.id, qty: 1 }], tenders: [{ method: "card", amount: sku.style.mrp }] });
    expect(res.ok && res.invoice.date).toBe("2026-12-12");
  });
});
