// S3.3.5 edge cases: the till page (stores, roles, codes, stock, customers, tenders) and the receipt page.
import { ValidationError } from "@enzi/domain";
import { skusOf, type Style } from "@enzi/domain/product/style";
import { onHand } from "@enzi/domain/stock/ledger";
import { fireEvent, renderHook, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import seedStyles from "@/src/data/seed/stock/styles.json";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import SaleRoute from "@/app/(console)/selling/sales/view/page";
import TillRoute from "@/app/(console)/selling/till/page";
import { pointsRepo } from "../customers/data";
import { taxInvoiceRepo } from "../tax-invoices/data";
import { ALL, saleRepo, sessionRepo, useCloseSession } from "./data";
import { SaleView } from "./sale-view";
import { TillPage } from "./till-page";

const push = vi.fn();
const nav = vi.hoisted(() => ({ query: "" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }), useSearchParams: () => new URLSearchParams(nav.query) }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const FOUNDER = "usr-sujith";
const PRIYA = "usr-priya";
const BANDRA = "loc-store-bandra";
const KHAN = "loc-store-khan";
const STORES = ["loc-store-bandra", "loc-store-khan", "loc-store-indira", "loc-store-jubilee", "loc-bhiwandi"];
const styles = seedStyles as never as Style[];
const allSkus = styles.flatMap((s) => skusOf(s).map((k) => ({ ...k, style: s })));
const NOTICE = "You can look at sales but not ring them up.";

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  nav.query = "";
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 11, 12) });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const ledger = async () => (await ledgerRepo.list({ pageSize: 100_000 })).items;
const readyAt = (moves: Awaited<ReturnType<typeof ledger>>, skuId: string, at: string) => onHand(moves, { skuId, locationId: at, state: "ready", ownerId: "co-in" });
async function stocked(store: string, min = 1, filter: (k: (typeof allSkus)[number]) => boolean = () => true) {
  const moves = await ledger();
  const hit = allSkus.find((k) => readyAt(moves, k.id, store) >= min && filter(k));
  if (!hit) throw new Error(`no stocked SKU at ${store}`);
  return hit;
}
const openTill = (storeId: string) => sessionRepo.create({ storeId, openedAt: "2026-12-11T03:30:00.000Z", openedBy: "x", float: 2000, status: "open" });
/** S3.3.6 seeds Bandra open today (ses-seed-14); tests that need Bandra closed close it through the hook. */
async function closeSeededBandra() {
  localStorage.setItem(SESSION_KEY, FOUNDER);
  const close = renderHook(() => useCloseSession(), { wrapper: AppProviders }).result.current;
  const res = await close("ses-seed-14", { cash: 2000, card: 0, "store-credit": 0, points: 0 });
  if (!res.ok) throw new Error(res.error);
}
const rupees = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const label = (k: (typeof allSkus)[number], qty: number) => `${k.style.name} · ${k.colour.name} · ${k.size} × ${qty}`;
const addCode = async (code: string) => {
  fireEvent.change(await screen.findByLabelText("SKU code"), { target: { value: code } });
  fireEvent.click(screen.getByRole("button", { name: "Add item" }));
};
const findPhone = async (phone: string) => {
  fireEvent.change(await screen.findByLabelText("Customer mobile number"), { target: { value: phone } });
  fireEvent.click(screen.getByRole("button", { name: "Find customer" }));
};
const pay = async () => {
  fireEvent.click(screen.getByRole("button", { name: "Take payment" }));
  return screen.findByRole("dialog");
};
const salesCount = async () => (await saleRepo.list(ALL)).total;

describe("roles and stores", () => {
  it.each([
    ["finance", "usr-farah"],
    ["auditor", "usr-anil"],
    ["support", "usr-neha"],
    ["warehouse", "usr-rajesh"],
  ])("%s sees the notice, no store chips and no till", async (_, user) => {
    await openTill(BANDRA);
    renderAs(<TillPage />, user);
    expect(await screen.findByText(NOTICE)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to Today" })).toHaveAttribute("href", "/today");
    expect(screen.queryByRole("radiogroup", { name: "Store" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("SKU code")).not.toBeInTheDocument();
    expect(screen.queryByText("Open the till")).not.toBeInTheDocument();
  });

  it("the store user gets no store chips and only their own till, even with other stores open", async () => {
    await closeSeededBandra();
    await openTill(KHAN);
    renderAs(<TillPage />, PRIYA);
    expect(await screen.findByText("Open the till")).toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: /store$/ })).not.toBeInTheDocument();
    expect(screen.getByText("Mumbai Bandra store")).toBeInTheDocument();
  });

  it("the founder sees one chip per store and none for Bhiwandi or HQ", async () => {
    renderAs(<TillPage />, FOUNDER);
    const group = await screen.findByRole("radiogroup", { name: "Store" });
    expect(within(group).getAllByRole("radio").map((r) => r.textContent)).toEqual(["Mumbai Bandra store", "Delhi Khan Market store", "Bengaluru Indiranagar store", "Hyderabad Jubilee Hills store"]);
  });

  it("the founder switching store mid-basket starts an empty basket at the new store, and a closed store asks to open", async () => {
    const sku = await stocked(BANDRA);
    await openTill(BANDRA);
    renderAs(<TillPage />, FOUNDER);
    fireEvent.click(await screen.findByRole("radio", { name: "Mumbai Bandra store" }));
    await addCode(sku.code);
    expect(await screen.findByText(label(sku, 1))).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Delhi Khan Market store" }));
    expect(await screen.findByText("Open the till")).toBeInTheDocument();
    expect(screen.queryByText(label(sku, 1))).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Mumbai Bandra store" }));
    expect(await screen.findByText("Nothing in the basket yet.")).toBeInTheDocument();
    expect(await salesCount()).toBe(30);
  });

  it("opening the till refuses an empty or negative float and opens nothing", async () => {
    await closeSeededBandra();
    renderAs(<TillPage />, PRIYA);
    fireEvent.click(await screen.findByRole("button", { name: "Open till" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Enter the float");
    fireEvent.change(screen.getByLabelText("Float (₹)"), { target: { value: "-5" } });
    fireEvent.click(screen.getByRole("button", { name: "Open till" }));
    await screen.findByRole("alert");
    expect((await sessionRepo.list(ALL)).items.filter((s) => s.status === "open")).toEqual([]);
    expect(screen.queryByLabelText("SKU code")).not.toBeInTheDocument();
  });

  it("the /selling/till route renders the till", async () => {
    await closeSeededBandra();
    renderAs(<TillRoute />, PRIYA);
    expect(await screen.findByText("Open the till")).toBeInTheDocument();
  });
});

describe("SKU code entry and stock", () => {
  it("a code typed in lower case with spaces around it is found; Enter adds it too", async () => {
    const sku = await stocked(BANDRA, 2);
    await openTill(BANDRA);
    renderAs(<TillPage />, PRIYA);
    await addCode(`   ${sku.code.toLowerCase()}  `);
    expect(await screen.findByText(label(sku, 1))).toBeInTheDocument();
    expect(screen.getByLabelText("SKU code")).toHaveValue("");
    fireEvent.change(screen.getByLabelText("SKU code"), { target: { value: sku.code } });
    fireEvent.keyDown(screen.getByLabelText("SKU code"), { key: "Enter" });
    expect(await screen.findByText(label(sku, 2))).toBeInTheDocument();
  });

  it.each([
    ["an unknown code", "ZZ-NOPE-1", "No item with the code ZZ-NOPE-1"],
    ["an empty code", "", "No item with the code (empty)"],
    ["only spaces", "    ", "No item with the code (empty)"],
  ])("%s says so and adds nothing", async (_, code, message) => {
    await openTill(BANDRA);
    renderAs(<TillPage />, PRIYA);
    await addCode(code);
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(screen.getByText("Nothing in the basket yet.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Take payment" })).toBeDisabled();
  });

  it("adds up to exactly the ready qty; one more says how many are ready and the basket stays", async () => {
    const sku = await stocked(BANDRA);
    await openTill(BANDRA);
    const have = readyAt(await ledger(), sku.id, BANDRA);
    renderAs(<TillPage />, PRIYA);
    for (let i = 0; i < have; i++) await addCode(sku.code);
    expect(await screen.findByText(label(sku, have))).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await addCode(sku.code);
    expect(await screen.findByRole("alert")).toHaveTextContent(`Only ${have} ready at this store`);
    expect(screen.getByText(label(sku, have))).toBeInTheDocument();
  });

  it("Remove takes one piece off, and the last piece empties the basket", async () => {
    const sku = await stocked(BANDRA, 2);
    await openTill(BANDRA);
    renderAs(<TillPage />, PRIYA);
    await addCode(sku.code);
    await addCode(sku.code);
    const remove = await screen.findByRole("button", { name: `Remove one ${sku.style.name} ${sku.colour.name} ${sku.size}` });
    fireEvent.click(remove);
    expect(await screen.findByText(label(sku, 1))).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: `Remove one ${sku.style.name} ${sku.colour.name} ${sku.size}` }));
    expect(await screen.findByText("Nothing in the basket yet.")).toBeInTheDocument();
    expect(screen.getByText("Total ₹0.00")).toBeInTheDocument();
  });

  it("the size picker shows the ready qty here for a stocked size", async () => {
    const sku = await stocked(BANDRA);
    await openTill(BANDRA);
    const have = readyAt(await ledger(), sku.id, BANDRA);
    renderAs(<TillPage />, PRIYA);
    fireEvent.click(await screen.findByRole("radio", { name: sku.style.name }));
    fireEvent.click(await screen.findByRole("radio", { name: sku.colour.name }));
    const btn = await screen.findByRole("button", { name: sku.size });
    expect(btn).toBeEnabled();
    expect(btn.closest("li")).toHaveTextContent(`${have} ready here`);
  });

  it("a size with no ready stock anywhere says Ready elsewhere: none, and cannot be added", async () => {
    await openTill(BANDRA);
    const moves = await ledger();
    const sku = allSkus.find((k) => STORES.every((at) => readyAt(moves, k.id, at) === 0));
    if (!sku) throw new Error("the seed has no SKU with zero ready stock everywhere");
    renderAs(<TillPage />, PRIYA);
    fireEvent.click(await screen.findByRole("radio", { name: sku.style.name }));
    fireEvent.click(await screen.findByRole("radio", { name: sku.colour.name }));
    const btn = await screen.findByRole("button", { name: sku.size });
    expect(btn).toBeDisabled();
    expect(btn.closest("li")).toHaveTextContent("Sold out here. Ready elsewhere: none");
  });

  it("Ready elsewhere lists another store and never the store itself", async () => {
    await openTill(BANDRA);
    const moves = await ledger();
    const sku = allSkus.find((k) => readyAt(moves, k.id, BANDRA) === 0 && readyAt(moves, k.id, KHAN) > 0);
    if (!sku) throw new Error("no SKU sold out at Bandra but ready at Khan Market");
    renderAs(<TillPage />, PRIYA);
    fireEvent.click(await screen.findByRole("radio", { name: sku.style.name }));
    fireEvent.click(await screen.findByRole("radio", { name: sku.colour.name }));
    const row = (await screen.findByRole("button", { name: sku.size })).closest("li")!;
    expect(row).toHaveTextContent(`Delhi Khan Market store ${readyAt(moves, sku.id, KHAN)}`);
    expect(row).not.toHaveTextContent("Mumbai Bandra store");
  });
});

describe("customers and member price", () => {
  it("a guest found by phone pays the full price, then a member found on the same basket pays the member price", async () => {
    const sku = await stocked(BANDRA, 1, (k) => k.style.memberPrice !== undefined);
    await openTill(BANDRA);
    renderAs(<TillPage />, PRIYA);
    await addCode(sku.code);
    await findPhone("9800010029");
    expect(await screen.findByText(/Ira Sengupta · Guest · 0 points/)).toBeInTheDocument();
    expect(screen.getByText(`Total ${rupees(sku.style.mrp)}`)).toBeInTheDocument();
    await findPhone("+91 98000 10007");
    expect(await screen.findByText(/Rohan Desai · Member/)).toBeInTheDocument();
    expect(await screen.findByText(`Total ${rupees(sku.style.memberPrice!)}`)).toBeInTheDocument();
  });

  it("a bad phone and an unknown phone say so; an unknown phone clears the member price", async () => {
    const sku = await stocked(BANDRA, 1, (k) => k.style.memberPrice !== undefined);
    await openTill(BANDRA);
    renderAs(<TillPage />, PRIYA);
    await addCode(sku.code);
    await findPhone("12345");
    expect(await screen.findByRole("alert")).toHaveTextContent("Enter a 10-digit Indian mobile number");
    await findPhone("9800010007");
    expect(await screen.findByText(`Total ${rupees(sku.style.memberPrice!)}`)).toBeInTheDocument();
    await findPhone("9811122233");
    expect(await screen.findByRole("alert")).toHaveTextContent("No customer with that number");
    expect(await screen.findByText(`Total ${rupees(sku.style.mrp)}`)).toBeInTheDocument();
    expect(screen.queryByText(/· Member ·/)).not.toBeInTheDocument();
  });

  it("enrolling at the till makes the new member the customer and the member price applies to the same basket", async () => {
    const sku = await stocked(BANDRA, 1, (k) => k.style.memberPrice !== undefined);
    await openTill(BANDRA);
    renderAs(<TillPage />, PRIYA);
    await addCode(sku.code);
    expect(await screen.findByText(`Total ${rupees(sku.style.mrp)}`)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Enrol" }));
    const d = await screen.findByRole("dialog");
    fireEvent.change(within(d).getByLabelText("Mobile number"), { target: { value: "9800055555" } });
    fireEvent.click(within(d).getByRole("button", { name: "Send code" }));
    fireEvent.change(await within(d).findByLabelText("Code"), { target: { value: "246810" } });
    fireEvent.click(within(d).getByRole("button", { name: "Enrol" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(await screen.findByText(/· Member · 0 points/)).toBeInTheDocument();
    expect(await screen.findByText(`Total ${rupees(sku.style.memberPrice!)}`)).toBeInTheDocument();
    expect(screen.getByText(label(sku, 1))).toBeInTheDocument();
  });
});

describe("tender dialog", () => {
  async function ready(customerPhone?: string) {
    const sku = await stocked(BANDRA, 2, (k) => k.style.memberPrice === undefined);
    await openTill(BANDRA);
    renderAs(<TillPage />, PRIYA);
    await addCode(sku.code);
    if (customerPhone) {
      await findPhone(customerPhone);
      await screen.findByRole("status");
    }
    return { sku, dialog: await pay() };
  }
  const field = (d: HTMLElement, name: string, value: string) => fireEvent.change(within(d).getByLabelText(name), { target: { value } });
  const complete = (d: HTMLElement) => within(d).getByRole("button", { name: "Complete sale" });

  it("exact payment is Paid in full and completes; short by ₹0.01 stays disabled", async () => {
    const { sku, dialog } = await ready();
    field(dialog, "Card (₹)", String(sku.style.mrp - 0.01));
    expect(within(dialog).getByRole("status")).toHaveTextContent("Still to pay ₹0.01");
    expect(complete(dialog)).toBeDisabled();
    field(dialog, "Card (₹)", String(sku.style.mrp));
    expect(within(dialog).getByRole("status")).toHaveTextContent("Paid in full");
    expect(complete(dialog)).toBeEnabled();
    expect(within(dialog).getByText("Approved (demo): no card machine is connected.")).toBeInTheDocument();
  });

  it("card over the total is refused with the reason, nothing is sold and the till stays", async () => {
    const { sku, dialog } = await ready();
    field(dialog, "Card (₹)", String(sku.style.mrp + 0.01));
    fireEvent.click(complete(dialog));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Only cash can be over the total");
    expect(await salesCount()).toBe(30);
    expect(push).not.toHaveBeenCalled();
  });

  it("cash over the total shows the change; mixed card + cash takes the change from the cash", async () => {
    const { sku, dialog } = await ready();
    field(dialog, "Card (₹)", String(sku.style.mrp - 100));
    field(dialog, "Cash received (₹)", "500");
    expect(within(dialog).getByRole("status")).toHaveTextContent("Change to give ₹400.00");
    fireEvent.click(complete(dialog));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const sale = (await saleRepo.list(ALL)).items.find((s) => s.changeGiven === 400)!;
    expect(sale.tenders).toEqual([{ method: "cash", amount: 500 }, { method: "card", amount: sku.style.mrp - 100, ref: "DEMO-APPROVED" }]);
  });

  it.each([["-1"], ["abc"], ["1e999"]])("a cash entry of %j disables Complete sale", async (bad) => {
    const { sku, dialog } = await ready();
    field(dialog, "Card (₹)", String(sku.style.mrp));
    field(dialog, "Cash received (₹)", bad);
    expect(complete(dialog)).toBeDisabled();
  });

  it("with no customer there is no points or store credit field, and no discount anywhere", async () => {
    const { dialog } = await ready();
    expect(within(dialog).queryByLabelText("Points to use")).not.toBeInTheDocument();
    expect(within(dialog).queryByLabelText("Store credit (₹)")).not.toBeInTheDocument();
    expect(screen.queryAllByText(/discount/i)).toEqual([]);
    expect(within(dialog).queryByLabelText(/discount/i)).not.toBeInTheDocument();
  });

  it("a guest gets store credit but no points field", async () => {
    const { dialog } = await ready("9800010029");
    expect(within(dialog).getByLabelText("Store credit (₹)")).toBeInTheDocument();
    expect(within(dialog).queryByLabelText("Points to use")).not.toBeInTheDocument();
  });

  it("points over the member's balance are refused with the reason and nothing is written", async () => {
    const { sku, dialog } = await ready("9800010001");
    const have = Number(within(dialog).getByText(/^Available \d+ points$/).textContent!.match(/\d+/)![0]);
    field(dialog, "Points to use", String(have + 1));
    field(dialog, "Card (₹)", String(sku.style.mrp - have - 1));
    const points = (await pointsRepo.list(ALL)).total;
    fireEvent.click(complete(dialog));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(`Only ${have} points available`);
    expect((await pointsRepo.list(ALL)).total).toBe(points);
    expect(await salesCount()).toBe(30);
  });

  it("store credit over the balance is refused with the reason", async () => {
    const { sku, dialog } = await ready("9800010004");
    field(dialog, "Store credit (₹)", "1500.01");
    field(dialog, "Card (₹)", String(Math.round((sku.style.mrp - 1500.01) * 100) / 100));
    fireEvent.click(complete(dialog));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("store credit available");
    expect(await salesCount()).toBe(30);
  });

  it("a double click on Complete sale makes one sale", async () => {
    const { sku, dialog } = await ready();
    field(dialog, "Card (₹)", String(sku.style.mrp));
    const btn = complete(dialog);
    fireEvent.click(btn);
    fireEvent.click(btn);
    await waitFor(() => expect(push).toHaveBeenCalled());
    await waitFor(async () => expect(await salesCount()).toBe(31));
    expect(new Set(push.mock.calls.map((c) => c[0])).size).toBe(1);
  });

  it("a ledger refusal shows its reason and writes no sale or invoice", async () => {
    const { sku, dialog } = await ready();
    const invoices = (await taxInvoiceRepo.list(ALL)).total;
    vi.spyOn(ledgerRepo, "append").mockRejectedValueOnce(new ValidationError({ qty: ["Not enough stock: raced"] }));
    field(dialog, "Card (₹)", String(sku.style.mrp));
    fireEvent.click(complete(dialog));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Not enough stock: raced");
    expect(await salesCount()).toBe(30);
    expect((await taxInvoiceRepo.list(ALL)).total).toBe(invoices);
    expect(push).not.toHaveBeenCalled();
  });
});

describe("receipt", () => {
  it.each([["sale-nope"], ["sale-seed-99"]])("an unknown id %j says so with a way back to the till", async (id) => {
    renderAs(<SaleView id={id} />, PRIYA);
    expect(await screen.findByText("We can't find that sale.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to the till" })).toHaveAttribute("href", "/selling/till");
  });

  it("the route without ?id= says no record was chosen; with ?id= it shows the receipt", async () => {
    const { unmount } = renderAs(<SaleRoute />, PRIYA);
    expect(await screen.findByText("No record was chosen.")).toBeInTheDocument();
    unmount();
    nav.query = "id=sale-seed-01";
    renderAs(<SaleRoute />, PRIYA);
    expect(await screen.findByRole("heading", { name: "BD-R-0001" })).toBeInTheDocument();
  });

  it("a seeded cash sale shows its store, change, zero points and the link to its invoice's print page", async () => {
    const sale = (await saleRepo.get("sale-seed-01"))!;
    const inv = (await taxInvoiceRepo.list(ALL)).items.find((i) => i.refId === sale.number)!;
    renderAs(<SaleView id={sale.id} />, "usr-anil");
    expect(await screen.findByRole("heading", { name: sale.number })).toBeInTheDocument();
    expect(screen.getByText(/Mumbai Bandra store/)).toBeInTheDocument();
    expect(screen.getByText(`Change given: ${rupees(sale.changeGiven)}`)).toBeInTheDocument();
    expect(screen.getByText("Points earned: 0")).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: inv.number })).toHaveAttribute("href", `/selling/tax-invoices/print?id=${inv.id}`);
    expect(screen.getByRole("button", { name: "Print receipt" })).toBeInTheDocument();
  });

  it("Print receipt calls the browser print", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    renderAs(<SaleView id="sale-seed-01" />, PRIYA);
    fireEvent.click(await screen.findByRole("button", { name: "Print receipt" }));
    expect(print).toHaveBeenCalledTimes(1);
  });

  it("a sale whose invoice is missing says not issued, not a broken link", async () => {
    localStorage.setItem("enzi:v1:tax-invoices", "[]");
    renderAs(<SaleView id="sale-seed-01" />, PRIYA);
    expect(await screen.findByText(/Tax invoice:\s*not issued/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^MH-/ })).not.toBeInTheDocument();
  });
});

describe("till page: enrol dialog (fix round S3.5.1)", () => {
  it("closed with Not now mid-code, then reopened, the dialog is blank and the number can be typed", async () => {
    await openTill(BANDRA);
    renderAs(<TillPage />, PRIYA);
    fireEvent.click(await screen.findByRole("button", { name: "Enrol" }));
    let d = await screen.findByRole("dialog");
    fireEvent.change(within(d).getByLabelText("Mobile number"), { target: { value: "9876543219" } });
    fireEvent.click(within(d).getByRole("button", { name: "Send code" }));
    fireEvent.change(await within(d).findByLabelText("Code"), { target: { value: "24" } });
    fireEvent.click(within(d).getByLabelText("WhatsApp messages"));
    fireEvent.click(within(d).getByRole("button", { name: "Not now" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: "Enrol" }));
    d = await screen.findByRole("dialog");
    expect(within(d).getByLabelText("Mobile number")).toHaveValue("");
    expect(within(d).getByLabelText("Mobile number")).toBeEnabled();
    expect(within(d).queryByLabelText("Code")).not.toBeInTheDocument();
    expect(within(d).queryByText(/Code sent/)).not.toBeInTheDocument();
    expect(within(d).queryByRole("alert")).not.toBeInTheDocument();
    expect(within(d).getByRole("button", { name: "Send code" })).toBeInTheDocument();
  });

  it("a refused send (bad number) does not survive a close and reopen", async () => {
    await openTill(BANDRA);
    renderAs(<TillPage />, PRIYA);
    fireEvent.click(await screen.findByRole("button", { name: "Enrol" }));
    let d = await screen.findByRole("dialog");
    fireEvent.change(within(d).getByLabelText("Mobile number"), { target: { value: "12" } });
    fireEvent.click(within(d).getByRole("button", { name: "Send code" }));
    expect(await within(d).findByRole("alert")).toHaveTextContent("Enter a 10-digit Indian mobile number");
    fireEvent.click(within(d).getByRole("button", { name: "Not now" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Enrol" }));
    d = await screen.findByRole("dialog");
    expect(within(d).queryByRole("alert")).not.toBeInTheDocument();
    expect(within(d).getByLabelText("Mobile number")).toHaveValue("");
  });
});
