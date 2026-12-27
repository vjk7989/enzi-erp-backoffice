// E35.6 edge: monthly sales targets, on the page and on the Selling overview. Amounts worked out by hand.
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetAll } from "@/src/data/local-store";
import { refuseWrites, renderConsole, SENTENCE, settle, storageFullTests, toasts } from "@/src/data/storage-full.test-utils";
import { locationRepo } from "../../buying/masters";
import { SellingOverview } from "../reports/selling-overview";
import { issueCreditNote, issueTaxInvoice, type InvoiceSource } from "../tax-invoices/data";
import { salesTargetRepo } from "./data";
import { SalesTargetsPage } from "./page";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(""), useRouter: () => ({ push: vi.fn() }), usePathname: () => "/selling/targets" }));

const at = (iso: string) => vi.useFakeTimers({ toFake: ["Date"], now: new Date(iso) });
beforeEach(() => {
  localStorage.clear();
  at("2026-12-11T09:00:00Z");
  resetAll();
});
afterEach(() => vi.restoreAllMocks());
afterEach(() => vi.useRealTimers());
storageFullTests(); // no message is left over from the test before

type Place = "W" | "BD" | "KM" | "IN" | "JH" | "B";
const target = (month: string, place: Place, amount: number) => salesTargetRepo.createWithId(`${month}:${place}`, { month, place, amount });
const stored = async () => Object.fromEntries((await salesTargetRepo.list({ pageSize: 1000 })).items.map((t) => [t.id, t.amount]));
const count = async () => (await salesTargetRepo.list({ pageSize: 1000 })).total;

const open = async (userId?: string) => {
  const r = renderConsole(<SalesTargetsPage />, userId);
  await screen.findByRole("table", { name: "Sales targets by place" });
  return r;
};
const box = (place: string) => screen.getByLabelText(`Target for ${place}`);
const type = (place: string, value: string) => fireEvent.change(box(place), { target: { value } });
const pick = (month: string) => fireEvent.change(screen.getByLabelText("Month"), { target: { value: month } });
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save targets" }));
const copy = () => fireEvent.click(screen.getByRole("button", { name: "Copy last month" }));
const saved = () => waitFor(() => expect(toasts()).toContain("The targets are saved."));
/** Sold so far, percent, still to sell. */
const figures = (place: string) => [...screen.getByText(place, { exact: true }).closest("tr")!.querySelectorAll("td, th")].slice(-3).map((c) => c.textContent);
const tile = async (place: string) => (await screen.findByText(place, { exact: true })).closest("a")!;

const invoice = (series: InvoiceSource["series"], locationId: string, date: string, qty: number, unitPrice: number) =>
  issueTaxInvoice({ series, locationId, date, recipient: { name: "Asha Rao", address: "12 MG Road" }, placeOfSupplyState: "MH", lines: [{ skuId: "sku-1", hsn: "6109", description: "Tee", qty, unitPrice }], refType: "test", refId: `${series}-${date}-${unitPrice}` });
const creditOne = (inv: Awaited<ReturnType<typeof invoice>>, unitPrice: number, date?: string) =>
  issueCreditNote(inv, [{ skuId: "sku-1", hsn: "6109", description: "Tee", qty: 1, unitPrice }], date);

describe("sold so far is the overview's figure", () => {
  it("leap day, a credit note in the next month and a web return handed in at a store", async () => {
    const feb = await invoice("BD", "loc-store-bandra", "2028-02-29", 2, 3000); // 6,000
    const web = await invoice("W", "loc-bhiwandi", "2028-02-29", 1, 4000);
    await target("2028-02", "BD", 8000);
    await target("2028-03", "BD", 8000);
    await target("2028-03", "W", 10_000);

    // 23:59 in India on 29 February. Both months have one trading day here, so the tile's "today" is the month so far.
    at("2028-02-29T18:29:00Z");
    const overview = renderConsole(<SellingOverview />);
    await waitFor(async () => expect(await tile("Bandra")).toHaveTextContent("· 75% of February's target"));
    expect(await tile("Bandra")).toHaveTextContent("Bandra₹6,000");
    overview.unmount();
    const page = await open();
    expect(screen.getByLabelText("Month")).toHaveValue("2028-02");
    expect(figures("Bandra")).toEqual(["₹6,000", "75.0%", "₹2,000"]);
    page.unmount();

    // Midnight in India is still 29 February in UTC: the notes, dated by default, and the sale are March's.
    at("2028-02-29T18:30:00Z");
    await invoice("BD", "loc-store-bandra", "2028-03-01", 1, 5000);
    expect((await creditOne(feb, 3000)).date).toBe("2028-03-01");
    await creditOne(web, 4000); // taken back over the counter at Khan Market: it lowers the website, not the store
    const march = renderConsole(<SellingOverview />);
    await waitFor(async () => expect(await tile("Bandra")).toHaveTextContent("· 25% of March's target"));
    expect(await tile("Bandra")).toHaveTextContent("Bandra₹2,000"); // 5,000 - 3,000
    expect(await tile("Web")).toHaveTextContent("Web−₹4,000");
    expect(await tile("Web")).toHaveTextContent("· -40% of March's target");
    expect(await tile("Khan Market")).toHaveTextContent("Khan Market₹0");
    march.unmount();
    await open();
    expect(screen.getByLabelText("Month")).toHaveValue("2028-03");
    expect(figures("Bandra")).toEqual(["₹2,000", "25.0%", "₹6,000"]);
    expect(figures("Web")).toEqual(["−₹4,000", "-40.0%", "₹14,000"]);
    expect(figures("Khan Market")).toEqual(["₹0", "–", "–"]);
    pick("2028-02"); // the later credit note leaves February as it was
    expect(figures("Bandra")).toEqual(["₹6,000", "75.0%", "₹2,000"]);
  });

  it("the first and the last day of a month count, the days around it do not; a past and a future month", async () => {
    for (const [date, price] of [["2027-01-31", 1000], ["2027-02-01", 1100], ["2027-02-28", 1200], ["2027-03-01", 1300]] as const) await invoice("KM", "loc-store-khan", date, 1, price);
    await target("2027-02", "KM", 2000);
    await open("usr-anil");
    pick("2027-02");
    expect(figures("Khan Market")).toEqual(["₹2,300", "115.0%", "₹0"]);
    pick("2026-11"); // seed: 3,799 + 4,499 + 4,499
    expect(figures("Bandra")).toEqual(["₹12,797", "–", "–"]);
    pick("2029-06");
    expect(figures("Khan Market")).toEqual(["₹0", "–", "–"]);
  });
});

describe("Business (E26.11)", () => {
  it("a target typed for Business counts invoices less goods back with GST, on the page and the overview; a month without one shows dashes", async () => {
    const line = { skuId: "sku-1", hsn: "6109", description: "Tee", unitPrice: 800 };
    const sold = await issueTaxInvoice({
      series: "B", locationId: "loc-bhiwandi", date: "2026-12-05", recipient: { name: "Sample Traders", address: "1 Test Road" }, placeOfSupplyState: "MH",
      lines: [{ ...line, qty: 100 }], refType: "business-delivery", refId: "BO-000001-1", netPrices: true, customerId: "bc-001", dueOn: "2027-01-04",
    });
    await issueCreditNote(sold, [{ ...line, qty: 10 }], "2026-12-08"); // 84,000 - 8,400
    const page = await open();
    expect(figures("Business")).toEqual(["₹75,600", "–", "–"]);
    type("Business", "1,00,000");
    save();
    await saved();
    expect(await stored()).toEqual({ "2026-12:B": 100_000 });
    await waitFor(() => expect(figures("Business")).toEqual(["₹75,600", "75.6%", "₹24,400"]));
    expect(figures("Bandra")).toEqual(["₹52,588", "–", "–"]); // the seed's own, see below
    pick("2027-01");
    expect(box("Business")).toHaveValue("");
    expect(figures("Business")).toEqual(["₹0", "–", "–"]);
    page.unmount();
    renderConsole(<SellingOverview />);
    await waitFor(async () => expect(await tile("Business")).toHaveTextContent("₹75,600 in the last 7 days · 75.6% of December's target"));
  });
});

describe("one target per place and month", () => {
  it("two quick clicks store one target and report no failure", async () => {
    await open();
    type("Bandra", "500000");
    save();
    save();
    await saved();
    await settle();
    expect(await stored()).toEqual({ "2026-12:BD": 500_000 });
    expect(toasts().filter((t) => t !== "The targets are saved.")).toEqual([]);
  });

  it("another tab set, changed or removed a target after this page was opened: the last save wins, untouched places stay", async () => {
    await target("2026-12", "JH", 900);
    await open();
    await target("2026-12", "BD", 100);
    await target("2026-12", "W", 200);
    await salesTargetRepo.remove("2026-12:JH");
    type("Bandra", "300");
    type("Jubilee Hills", "950");
    save();
    await saved();
    expect(await count()).toBe(3);
    expect(await stored()).toEqual({ "2026-12:BD": 300, "2026-12:W": 200, "2026-12:JH": 950 });
    await waitFor(() => expect(box("Web")).toHaveValue("200"));
  });

  it("the same place in two months is two targets, and typed text does not move to another month", async () => {
    await target("2026-12", "BD", 100);
    await open();
    type("Bandra", "777");
    pick("2027-01");
    expect(box("Bandra")).toHaveValue("");
    type("Bandra", "200");
    save();
    await saved();
    expect(await stored()).toEqual({ "2026-12:BD": 100, "2027-01:BD": 200 });
  });
});

describe("what can be typed", () => {
  it.each(["0", "-1", "abc", "12 000", "1e999", "NaN"])("%j is refused at its box, and nothing of the save is stored", async (text) => {
    await target("2026-12", "BD", 100);
    await open();
    type("Web", "250");
    type("Bandra", text);
    save();
    expect(await screen.findByText("Enter an amount above zero.")).toBeInTheDocument();
    await settle();
    expect(await stored()).toEqual({ "2026-12:BD": 100 });
    expect(box("Bandra")).toHaveValue(text);
    expect(box("Web")).toHaveValue("250");
  });

  it("decimals and a very large amount are kept; blanks alone remove a target or do nothing", async () => {
    await target("2026-12", "KM", 100);
    await open();
    type("Bandra", " 1000.50 ");
    type("Web", "1000000000000");
    type("Khan Market", "   ");
    type("Indiranagar", "   ");
    save();
    await saved();
    expect(await stored()).toEqual({ "2026-12:BD": 1000.5, "2026-12:W": 1_000_000_000_000 });
  });
});

describe("Copy last month", () => {
  it("over the year border: fills empty boxes only, keeps typed ones, and stores nothing until saved", async () => {
    await target("2026-12", "BD", 100);
    await target("2026-12", "W", 200);
    await target("2026-12", "KM", 300);
    await target("2026-01", "IN", 999); // same number of the month, not last month
    await target("2027-01", "W", 50);
    await open();
    pick("2027-01");
    type("Khan Market", "70");
    copy();
    expect(["Web", "Bandra", "Khan Market", "Indiranagar", "Jubilee Hills"].map((p) => (box(p) as HTMLInputElement).value)).toEqual(["50", "100", "70", "", ""]);
    await settle();
    expect(await count()).toBe(5);
    expect(await salesTargetRepo.get("2027-01:BD")).toBeUndefined();
    save();
    await saved();
    expect(await stored()).toEqual({ "2026-12:BD": 100, "2026-12:W": 200, "2026-12:KM": 300, "2026-01:IN": 999, "2027-01:W": 50, "2027-01:BD": 100, "2027-01:KM": 70 });
    pick("2027-03"); // February has no targets
    expect(screen.getByRole("button", { name: "Copy last month" })).toBeDisabled();
  });
});

describe("no target, and a closed store", () => {
  it("no target: dashes on the page, no percent on any overview tile, also when only last month has one", async () => {
    await target("2026-11", "BD", 100);
    const page = await open();
    // Seed, December: 8,298 + 4 x 4,499 + 4,499 + 8,298 + 13,497
    expect(figures("Bandra")).toEqual(["₹52,588", "–", "–"]);
    page.unmount();
    renderConsole(<SellingOverview />);
    await tile("Bandra");
    await settle();
    expect(screen.queryByText(/target/)).not.toBeInTheDocument();
  });

  it("a closed store keeps its row, its sales and its target", async () => {
    await locationRepo.update("loc-store-jubilee", { status: "inactive" });
    await target("2026-12", "JH", 20_000);
    await open("usr-farah");
    // Seed, December: 2 x 8,298 + 2 x 2,799 = 22,194; of 20,000 is 110.97%
    expect(figures("Jubilee Hills")).toEqual(["₹22,194", "111.0%", "₹0"]);
  });
});

describe("who may do it", () => {
  it.each(["usr-farah", "usr-rajesh", "usr-priya", "usr-neha", "usr-anil"])("%s reads every place and cannot change one", async (userId) => {
    await target("2026-12", "BD", 500_000);
    await open(userId);
    expect(screen.getByText("₹5,00,000")).toBeInTheDocument();
    expect(figures("Bandra")).toEqual(["₹52,588", "10.5%", "₹4,47,412"]);
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Save|Copy/ })).not.toBeInTheDocument();
    fireEvent.submit(document.querySelector("form")!);
    await settle();
    expect(await stored()).toEqual({ "2026-12:BD": 500_000 });
  });

  it.each(["usr-aditi", "usr-kabir", "usr-meera"])("%s, without Selling, sees no figures", async (userId) => {
    await target("2026-12", "BD", 500_000);
    renderConsole(<SalesTargetsPage />, userId);
    await settle();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/₹|Bandra/);
  });
});

describe("a failed save", () => {
  it("keeps what was typed and the old target, says why, and works on the second try", async () => {
    await target("2026-12", "BD", 100);
    await open();
    type("Bandra", "300");
    type("Khan Market", "400");
    const refused = refuseWrites((key) => key.includes("sales-targets"));
    save();
    await waitFor(() => expect(toasts()).toContain(SENTENCE));
    await settle();
    expect(toasts()).not.toContain("The targets are saved.");
    expect(box("Bandra")).toHaveValue("300");
    expect(box("Khan Market")).toHaveValue("400");
    expect(await stored()).toEqual({ "2026-12:BD": 100 });
    refused.mockRestore();
    save();
    await saved();
    expect(await stored()).toEqual({ "2026-12:BD": 300, "2026-12:KM": 400 });
  });
});
