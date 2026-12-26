// E35.7 edges on the screen and against the journals (AC 2 to 6, R5, R6, ADR-257). Amounts worked out by hand. Tests run in India time.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { usePathname } from "next/navigation";

import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import users from "@/src/data/seed/users.json";
import { SESSION_KEY } from "@/src/data/session";
import { AreaGuard } from "@/src/shell/area-guard";

import type { UserRole } from "@enzi/domain";
import { marginRows, WEBSITE } from "@enzi/domain/finance/margin";
import type { PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import type { Receipt } from "@enzi/domain/procurement/receipt";
import type { Movement } from "@enzi/domain/stock/ledger";

import { storeIdsOf } from "../chart/data";
import { costEvents } from "../landed-costs/data";
import { loadPostingData, pendingPostings, type PostingData } from "../posting";
import { MarginReport } from "./margin";
import { MoneyReports } from "./page";

const nav = vi.hoisted(() => ({ params: new URLSearchParams(), router: { push: vi.fn(), replace: vi.fn() } }));
vi.mock("next/navigation", () => ({ usePathname: vi.fn(() => "/money/reports"), useRouter: () => nav.router, useSearchParams: () => nav.params }));
const csv = vi.hoisted(() => ({ downloads: [] as { name: string; text: string }[] }));
vi.mock("../../buying/reports/csv", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../buying/reports/csv")>();
  return { ...real, downloadCsv: (name: string, text: string) => csv.downloads.push({ name, text }) };
});
/** The data the screen gets instead of the stores. */
const ctl = vi.hoisted(() => ({ data: undefined as unknown }));
vi.mock("../posting", async (importOriginal) => {
  const real = await importOriginal<typeof import("../posting")>();
  return { ...real, usePostingData: () => ({ data: ctl.data, isPending: false, isError: false, refetch: vi.fn() }) };
});

const BANDRA = "loc-store-bandra";
const KHAN = "loc-store-khan";
const TEE = "sku-pace-tee-ember-s"; // bought at 800.00
const CREW = "sku-drift-crew-stone-s"; // never received: standard cost 1,290.00

const row = (id: string, at: string, qty: number, over: Partial<Movement> = {}) =>
  ({ id, at, createdAt: at, updatedAt: at, by: "u", skuId: TEE, locationId: "loc-bhiwandi", state: "ready", ownerId: "co-in", qty, kind: "sale", refType: "sales-order", refId: "so-1", ...over }) as Movement;
const buy = (id: string, rate: number, companyId: string, currency: string) => ({
  po: { id: `po-${id}`, number: `PO-${id}`, companyId, currency, lines: [{ id: `l-${id}`, materialId: "mat-gar-pace-tee", qty: 100, uom: "pcs", rate, taxPct: 0, tolerancePct: 0 }] } as unknown as PurchaseOrder,
  receipt: { id: `rcp-${id}`, number: `GRN-${id}`, status: "posted", poId: `po-${id}`, receivedOn: "2026-11-30", lines: [{ poLineId: `l-${id}`, materialId: "mat-gar-pace-tee", uom: "pcs", qty: 100, qc: "passed", sizes: [{ size: "S", qty: 100 }] }] } as unknown as Receipt,
  stock: row(`mv-${id}`, "2026-11-30T06:00:00.000Z", 100, { kind: "receipt", refType: undefined, refId: undefined, ownerId: companyId }),
});
const doc = (id: string, date: string, skuId: string, qty: number, taxable: number, [cgst, sgst, igst]: [number, number, number], over: object) => {
  const total = Math.round((taxable + cgst + sgst + igst) * 100) / 100;
  return { id, number: id, date, lines: [{ skuId, qty, taxable, rate: 5, cgst, sgst, igst, total }], totals: { taxable, cgst, sgst, igst, total }, ...over };
};
const sale = (number: string, storeId: string, method: string, amount: number) => ({ id: `sale-${number}`, number, storeId, changeGiven: 0, tenders: [{ method, amount }], lines: [] });

let seed: PostingData;
beforeAll(async () => {
  localStorage.clear();
  seed = await loadPostingData();
});

function world(over: object = {}): PostingData {
  const buys = [buy("in", 800, "co-in", "INR"), buy("sg", 10, "co-sg", "SGD")];
  const { movements = [], ...rest } = over as { movements?: Movement[] };
  return {
    ...seed, journals: [], pos: buys.map((b) => b.po), receipts: buys.map((b) => b.receipt), landedCosts: [], invoices: [], notes: [], taxInvoices: [], sales: [], orders: [], creditNotes: [], creditEntries: [], pointEntries: [],
    returns: [], sessions: [], conversions: [], advances: [], creditEvents: [], jobberBills: [], productionOrders: [], ...rest, movements: [...buys.map((b) => b.stock), ...movements],
  };
}

/**
 * Bandra: 3 tees for 3,000 with GST after a discount (taxable 2,857.14). Khan Market: 1 crew, taxable 1,500.
 * Web: 5 tees paid, 1 cancelled, 2 shipped by Bandra on 31 Dec and 2 on 2 Jan, 2,000 taxable each; 1 comes back to Khan on 5 Jan.
 * Beside them a Singapore sale, a transfer between stores and a stock loss.
 */
const mixed = () =>
  world({
    taxInvoices: [
      doc("BD-1", "2026-12-05", TEE, 3, 2_857.14, [71.43, 71.43, 0], { refType: "pos-sale", refId: "BD-R-9" }),
      doc("KM-1", "2026-12-06", CREW, 1, 1_500, [37.5, 37.5, 0], { refType: "pos-sale", refId: "KM-R-9" }),
      doc("W-1", "2026-12-31", TEE, 2, 2_000, [0, 0, 100], { refType: "shipment", refId: "shp-1" }),
      doc("W-2", "2027-01-02", TEE, 2, 2_000, [0, 0, 100], { refType: "shipment", refId: "shp-2" }),
    ],
    sales: [sale("BD-R-9", BANDRA, "cash", 3_000), sale("KM-R-9", KHAN, "card", 1_575)],
    orders: [{ id: "so-1", number: "WEB-1", customerId: "cus-001", lines: [{ skuId: TEE, qty: 5, unitPrice: 1_050, reservedQty: 0, shippedQty: 4, cancelledQty: 1, returnedQty: 1 }], payment: { method: "upi", ref: "D", amount: 5_250, storeCredit: 0, points: 0, paidAt: "2026-12-04T06:00:00.000Z" } }],
    creditEntries: [
      { id: "cr-1", at: "2026-12-05", createdAt: "2026-12-05T06:00:00.000Z", customerId: "cus-001", kind: "issue", amount: 1_050, ref: "WEB-1" },
      { id: "cr-2", at: "2027-01-05", createdAt: "2027-01-05T06:00:00.000Z", customerId: "cus-001", kind: "issue", amount: 1_050, ref: "ret-1" },
    ],
    creditNotes: [doc("cn-1", "2027-01-05", TEE, 1, 1_000, [0, 0, 50], { createdAt: "2027-01-05T06:00:01.000Z" })],
    returns: [{ id: "ret-1", orderId: "so-1", orderNumber: "WEB-1", customerId: "cus-001", type: "store", creditNoteId: "cn-1", locationId: KHAN, lines: [{ skuId: TEE, qty: 1 }] }],
    movements: [
      row("m1", "2026-12-05T06:00:00.000Z", -3, { locationId: BANDRA, refType: "pos-sale", refId: "BD-R-9" }),
      row("m2", "2026-12-06T06:00:00.000Z", -1, { skuId: CREW, locationId: KHAN, refType: "pos-sale", refId: "KM-R-9" }),
      row("m3", "2026-12-31T06:00:00.000Z", -2, { locationId: BANDRA }),
      row("m4", "2027-01-02T06:00:00.000Z", -2),
      row("m5", "2027-01-05T06:00:00.000Z", 1, { locationId: KHAN, kind: "sale-return", refType: "customer-return", refId: "ret-1" }),
      row("m6", "2026-12-06T06:00:00.000Z", -2, { ownerId: "co-sg", refId: "so-2" }),
      row("m7", "2026-12-07T06:00:00.000Z", -4, { locationId: BANDRA, kind: "transfer-out", refType: "transfer", refId: "tr-1" }),
      row("m8", "2026-12-07T06:00:00.000Z", 4, { locationId: KHAN, kind: "transfer-in", refType: "transfer", refId: "tr-1" }),
      row("m9", "2026-12-08T06:00:00.000Z", -1, { locationId: BANDRA, kind: "adjustment", refType: "adjustment", refId: "adj-1" }),
    ],
  });

const report = (d: PostingData, by: "style" | "place" | "month", from: string, to: string, place?: string) =>
  marginRows({ invoices: d.taxInvoices, notes: d.creditNotes, returns: d.returns, sales: d.sales, stores: storeIdsOf(d.locations!), movements: d.movements, events: costEvents({ ...d, landedCosts: d.landedCosts ?? [] }).events, styles: d.styles, from, to, by, place });
const money = (r: { salesMinor: number; costMinor: number | null; marginMinor: number | null }) => [r.salesMinor, r.costMinor, r.marginMinor];

const show = (data: PostingData) => {
  ctl.data = data;
  localStorage.setItem(SESSION_KEY, "usr-farah");
  return render(<MarginReport />, { wrapper: AppProviders });
};
const table = () => screen.getByRole("table", { name: "Margin (INR, without GST)" });
const cells = () => within(table()).getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell").map((c) => c.textContent ?? ""));
const pick = async (box: string, option: string) => {
  fireEvent.click(screen.getByRole("combobox", { name: box }));
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const period = (from: string, to: string) => {
  fireEvent.change(screen.getByLabelText("From"), { target: { value: from } });
  fireEvent.change(screen.getByLabelText("To"), { target: { value: to } });
};

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
  localStorage.clear();
  resetAll();
  csv.downloads = [];
  nav.params = new URLSearchParams();
  vi.mocked(usePathname).mockReturnValue("/money/reports");
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-31T18:29:00.000Z") }); // 23:59 on 31 Dec in India
});
afterEach(() => vi.useRealTimers());

describe("against the journals, everything posted (AC 2, 4)", () => {
  it("a mixed set: total, months and places equal 4000 + 4010 - 4050 and cost of sales, to the paisa", () => {
    const d = mixed();
    const { drafts, exceptions } = pendingPostings(d);
    expect(exceptions).toEqual([]);
    const books = (from: string, to: string, store?: string | null) => {
      const net = (types: string[], accounts: string[]) =>
        drafts
          .filter((j) => j.companyId === "co-in" && types.includes(j.source.type) && j.date >= from && j.date <= to)
          .flatMap((j) => j.lines)
          .filter((l) => accounts.includes(l.account) && (store === undefined || (l.locationId ?? null) === store))
          .reduce((n, l) => n + l.debit - l.credit, 0);
      const [sales, cost] = [-net(["pos-invoice", "web-invoice", "credit-note"], ["4000", "4010", "4050"]), net(["cogs", "cogs-return"], ["5000"])];
      return [sales, cost, sales - cost];
    };
    const [from, to] = ["2026-12-01", "2027-01-31"];
    // 2,857.14 + 1,500 + 4,000 - 1,000; 6 tees at 800 and a crew at 1,290
    const total = [735_714, 609_000, 126_714];
    expect(books(from, to)).toEqual(total);
    for (const by of ["style", "place", "month"] as const) expect(money(report(d, by, from, to).total), by).toEqual(total);

    const months = [["2026-12-01", "2026-12-31", [635_714, 529_000, 106_714]], ["2027-01-01", "2027-01-31", [100_000, 80_000, 20_000]]] as const;
    for (const [a, b, want] of months) {
      expect(books(a, b), a).toEqual(want);
      expect(money(report(d, "style", a, b).total), a).toEqual(want);
    }
    expect(report(d, "month", from, to).rows.map((r) => [r.key, ...money(r)])).toEqual([["2026-12", ...months[0][2]], ["2027-01", ...months[1][2]]]);

    const places = [[BANDRA, BANDRA, [285_714, 240_000, 45_714]], [KHAN, KHAN, [50_000, 49_000, 1_000]], [WEBSITE, null, [400_000, 320_000, 80_000]]] as const;
    for (const [place, tag, want] of places) {
      expect(books(from, to, tag), place).toEqual(want);
      expect(money(report(d, "style", from, to, place).total), place).toEqual(want);
    }
  });

  it("a sale and a return belong to the day in India: 18:30 UTC starts the next month", () => {
    const at = (id: string, time: string, qty: number) => row(id, time, -qty);
    const d = world({ movements: [at("a", "2026-11-30T18:29:59.999Z", 1), at("b", "2026-11-30T18:30:00.000Z", 2), at("c", "2026-12-31T18:29:59.999Z", 4), at("d", "2026-12-31T18:30:00.000Z", 8), row("e", "2026-12-31T18:30:00.000Z", 1, { kind: "sale-return", refType: "customer-return", refId: "ret-1" })] });
    expect(report(d, "month", "2026-11-01", "2027-01-31").rows.map((r) => [r.key, r.costMinor]).sort()).toEqual([["2026-11", 80_000], ["2026-12", 480_000], ["2027-01", 560_000]]);
    expect(report(d, "style", "2026-12-01", "2026-12-31").total.costMinor).toBe(480_000);
  });
});

describe("the screen", () => {
  it("opens on this month in India; styles, marks and total are shown, and the CSV has the same lines", () => {
    show(mixed());
    expect([screen.getByLabelText("From"), screen.getByLabelText("To")].map((x) => (x as HTMLInputElement).value)).toEqual(["2026-12-01", "2026-12-31"]);
    const want = [
      ["Pace Tee", "5", "4857.14", "4000.00", "857.14", "17.6%", ""],
      ["Drift Crew", "1", "1500.00", "1290.00", "210.00", "14.0%", "1 at standard cost"],
      ["Total", "6", "6357.14", "5290.00", "1067.14", "16.8%", "1 at standard cost"],
    ];
    expect(cells()).toEqual(want);
    expect(screen.queryByText(/left out/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Download CSV" }));
    const lines = csv.downloads[0]!.text.split("\r\n").map((l) => l.split(","));
    expect(lines[0]).toEqual(within(table()).getAllByRole("columnheader").map((h) => h.textContent));
    const plain = (r: string[]) => r.map((c, i) => (i >= 1 && i <= 5 ? Number(c.replace("%", "")) : c));
    expect(lines.slice(1).map(plain)).toEqual(want.map(plain));
  });

  it("by place, then one place, then by month: the table and the CSV follow the choice", async () => {
    show(mixed());
    period("2026-12-01", "2027-01-31");
    await pick("Group by", "By place");
    await waitFor(() => expect(cells().map((r) => [r[0], r[2], r[3], r[4]])).toEqual([
      ["Website", "4000.00", "3200.00", "800.00"],
      ["Mumbai Bandra store", "2857.14", "2400.00", "457.14"],
      ["Delhi Khan Market store", "500.00", "490.00", "10.00"],
      ["Total", "7357.14", "6090.00", "1267.14"],
    ]));
    await pick("Place", "Delhi Khan Market store");
    await pick("Group by", "By month");
    // the crew in December; the web return in January: 1,000 of sales and 800 of cost taken off
    await waitFor(() => expect(cells().map((r) => r.slice(0, 5))).toEqual([["2026-12", "1", "1500.00", "1290.00", "210.00"], ["2027-01", "-1", "-1000.00", "-800.00", "-200.00"], ["Total", "0", "500.00", "490.00", "10.00"]]));
    fireEvent.click(screen.getByRole("button", { name: "Download CSV" }));
    expect(csv.downloads[0]!.name).toBe("IN-margin-by-month-2026-12-01-2027-01-31.csv");
    expect(csv.downloads[0]!.text.split("\r\n").map((l) => l.split(",").slice(0, 5))).toEqual([["Month", "Pieces", "Net sales", "Cost", "Margin"], ["2026-12", "1", "1500", "1290", "210"], ["2027-01", "-1", "-1000", "-800", "-200"], ["Total", "0", "500", "490", "10"]]);
  });

  it("an unknown cost is a dash and an empty CSV cell, never zero, and the sentence counts the lines", () => {
    const d = mixed();
    const { unmount } = show({ ...d, styles: d.styles.filter((s) => s.code !== "drift-crew") });
    expect(cells().slice(1)).toEqual([["drift-crew", "1", "1500.00", "–", "–", "–", ""], ["Total", "6", "6357.14", "4000.00", "857.14", "17.6%", ""]]);
    expect(screen.getByText("1 line is left out of the total cost and margin: the cost is not known.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Download CSV" }));
    expect(csv.downloads[0]!.text.split("\r\n")[2]).toBe("drift-crew,1,1500,,,,");
    unmount();

    show({ ...d, styles: [], pos: [], receipts: [] });
    expect(cells().at(-1)).toEqual(["Total", "6", "6357.14", "–", "–", "–", ""]);
    expect(screen.getByText("2 lines are left out of the total cost and margin: the cost is not known.")).toBeInTheDocument();
  });

  it("no sales, or from after to: a sentence, no table and nothing to download", () => {
    show(mixed());
    for (const [from, to] of [["2027-03-01", "2027-03-31"], ["2026-12-31", "2026-12-01"]] as const) {
      period(from, to);
      expect(screen.getByText("No sales in this period.")).toBeInTheDocument();
      expect(screen.queryByRole("table")).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Download CSV" })).toBeDisabled();
    }
    period("2027-01-02", "2027-01-02");
    expect(cells()[0]!.slice(0, 5)).toEqual(["Pace Tee", "2", "2000.00", "1600.00", "400.00"]);
  });
});

describe("who can open it (AC 6)", () => {
  const OPEN: UserRole[] = ["founder", "finance", "auditor"];
  it.each(users.map((u) => [u.role as UserRole, u.id] as const))("%s", async (role, id) => {
    nav.params = new URLSearchParams("report=margin");
    ctl.data = mixed();
    localStorage.setItem(SESSION_KEY, id);
    render(<AreaGuard><MoneyReports /></AreaGuard>, { wrapper: AppProviders });
    if (OPEN.includes(role)) {
      expect(await screen.findByRole("table", { name: "Margin (INR, without GST)" })).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Margin" })).toHaveAttribute("aria-current", "page");
    } else {
      expect(await screen.findByText("You don't have access to Money.")).toBeInTheDocument();
      expect(screen.queryByRole("table")).not.toBeInTheDocument();
    }
  });
});
