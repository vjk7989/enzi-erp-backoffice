// E21.4 edges: Warehouse › Transfer tax invoices (§4.2) and the overview's second header link (§4.3, AC4).
// Order (date, then number), en-IN money, the empty e-way bill cell, "Void" only for a cancelled transfer,
// an orphan doc, the "{n} tax invoices" caption, the number link, and who may see it (FQ7: warehouse roles only).
import { screen, within } from "@testing-library/react";
import { TransferDocSchema, type TransferDoc } from "@enzi/domain/warehouse/transfer-doc";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { transferRepo } from "../../stock/transfers/data";
import type { useWarehouseOverview } from "../overview/data";
import { WarehouseOverview } from "../overview/overview";
import { transferDocRepo } from "./data";
import { TransferDocList } from "./transfer-doc-list";

type Result = ReturnType<typeof useWarehouseOverview>;
type Numbers = Extract<Result, { loading: false }>["numbers"];
const fake = vi.hoisted(() => ({ value: { loading: true } as unknown }));
vi.mock("../overview/data", async (orig) => ({ ...(await orig<typeof import("../overview/data")>()), useWarehouseOverview: () => fake.value }));

const numbers: Numbers = {
  toPutAway: 3,
  transfersToPick: 2,
  openBatches: 1,
  nextDispatch: { day: "Tue", date: "2026-12-22" },
  onlineToPick: 4,
  packedNotManifested: 1,
  openManifestsByCourier: [],
  binBreaches: 0,
  arrivalsWaiting: 1,
  documentsMissing: 0,
};
const LOADING = { loading: true };
const LOADED = { loading: false, warehouseId: "loc-bhiwandi", numbers };

const WAREHOUSE_ROLES: [string, string][] = [
  ["founder", "usr-sujith"],
  ["sourcing", "usr-aditi"],
  ["qc", "usr-meera"],
  ["warehouse", "usr-rajesh"],
  ["auditor", "usr-anil"],
];
const DENIED = "You don't have access to Warehouse.";

type Party = TransferDoc["from"];
const party = (gstin: string, stateCode: string, state: string, locationId: string): Party => ({
  gstin,
  state,
  stateCode,
  legalName: "Demo Apparel Pvt Ltd",
  address: "1 Demo Road",
  locationId,
});
const MH = party("27AAEZD1234A1Z5", "27", "Maharashtra", "loc-bhiwandi");
const DL = party("07AAEZD1234A1Z6", "07", "Delhi", "loc-store-dl");
const TS = party("36AAEZD1234A1Z8", "36", "Telangana", "loc-store-ts");

type Over = Partial<Omit<TransferDoc, "id" | "createdAt" | "updatedAt">>;
const doc = (transferId: string, transferNumber: string, number: string, over: Over = {}) => ({
  transferId,
  transferNumber,
  number,
  kind: "tax-invoice" as const,
  date: "2026-12-18",
  from: MH,
  to: DL,
  lines: [{ skuId: "sku-flex-jogger-charcoal-m", hsn: "6109", qty: 10, rate: 1120, gstPct: 5, taxable: 11200, igst: 560 }],
  taxable: 11200,
  igst: 560,
  total: 11760,
  ewb: {},
  madeBy: "usr-rajesh",
  ...over,
});
const seed = async (d: ReturnType<typeof doc>) => {
  const saved = await transferDocRepo.createWithId(d.transferId, d as never);
  TransferDocSchema.parse(saved); // the fixture is a real TransferDoc
  return saved;
};

const tableOf = (n: number) => screen.findByRole("table", { name: `${n} tax invoices` });
const bodyRows = (table: HTMLElement) => within(table).getAllByRole("row").filter((r) => r.querySelector("td"));
const cells = (row: HTMLElement) => Array.from(row.querySelectorAll("td")).map((td) => td.textContent ?? "");
const numbersOf = (table: HTMLElement) => bodyRows(table).map((r) => cells(r)[0]);
const COL = { number: 0, date: 1, transfer: 2, from: 3, to: 4, taxable: 5, igst: 6, total: 7, ewb: 8, status: 9 };

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-12-20T10:00:00+05:30"));
  localStorage.clear();
  fake.value = LOADING;
});
afterEach(() => vi.useRealTimers());

describe("E21.4 §4.2: newest first", () => {
  it("within one series, ST27-000010 comes before ST27-000009 on the same date (not a numeric-vs-string slip)", async () => {
    await seed(doc("tr-seed-5", "TR-000005", "ST27-000009"));
    await seed(doc("tr-seed-6", "TR-000006", "ST27-000010"));
    await seed(doc("tr-seed-7", "TR-000007", "ST27-000002"));
    renderAs(<TransferDocList />, "usr-rajesh");
    expect(numbersOf(await tableOf(3))).toEqual(["ST27-000010", "ST27-000009", "ST27-000002"]);
  });

  it("a newer date comes first even when its series sorts lower (ST27 dated 18 Dec before ST36 dated 10 Dec)", async () => {
    await seed(doc("tr-seed-7", "TR-000007", "ST36-000001", { date: "2026-12-10", from: TS, to: MH }));
    await seed(doc("tr-seed-5", "TR-000005", "ST27-000002", { date: "2026-12-18" }));
    renderAs(<TransferDocList />, "usr-rajesh");
    expect(numbersOf(await tableOf(2))).toEqual(["ST27-000002", "ST36-000001"]);
  });

  it("same date across two series: number descending as a tie-break", async () => {
    await seed(doc("tr-seed-5", "TR-000005", "ST27-000003", { date: "2026-12-19" }));
    await seed(doc("tr-seed-7", "TR-000007", "ST36-000001", { date: "2026-12-19", from: TS, to: MH }));
    renderAs(<TransferDocList />, "usr-rajesh");
    expect(numbersOf(await tableOf(2))).toEqual(["ST36-000001", "ST27-000003"]);
  });
});

describe("E21.4 §4.2: the row", () => {
  it("money at ₹1,00,000 and above uses en-IN grouping with paise", async () => {
    await seed(doc("tr-seed-5", "TR-000005", "ST27-000001", { taxable: 100000, igst: 5000, total: 105000 }));
    await seed(doc("tr-seed-6", "TR-000006", "ST27-000002", { taxable: 1175778.57, igst: 58788.93, total: 1234567.5 }));
    renderAs(<TransferDocList />, "usr-rajesh");
    const [big, lakh] = bodyRows(await tableOf(2)).map(cells);
    expect([lakh![COL.taxable], lakh![COL.igst], lakh![COL.total]]).toEqual(["₹1,00,000.00", "₹5,000.00", "₹1,05,000.00"]);
    expect([big![COL.taxable], big![COL.igst], big![COL.total]]).toEqual(["₹11,75,778.57", "₹58,788.93", "₹12,34,567.50"]);
  });

  it("shows the transfer number, both GSTINs and the e-way bill number in their columns", async () => {
    await seed(doc("tr-seed-5", "TR-000005", "ST27-000001", { ewb: { vehicleNo: "MH04AB1234", distanceKm: 1400, ewbNo: "123456789012" } }));
    renderAs(<TransferDocList />, "usr-rajesh");
    const row = cells(bodyRows(await tableOf(1))[0]!);
    expect(row[COL.transfer]).toBe("TR-000005");
    expect(row[COL.from]).toBe("27AAEZD1234A1Z5");
    expect(row[COL.to]).toBe("07AAEZD1234A1Z6");
    expect(row[COL.ewb]).toBe("123456789012");
  });

  it("an empty e-way bill (no fields, or other fields but no number) shows no number and no 'undefined'", async () => {
    await seed(doc("tr-seed-5", "TR-000005", "ST27-000001", { ewb: {} }));
    await seed(doc("tr-seed-6", "TR-000006", "ST27-000002", { ewb: { vehicleNo: "MH04AB1234", distanceKm: 1400 } }));
    renderAs(<TransferDocList />, "usr-rajesh");
    for (const row of bodyRows(await tableOf(2)).map(cells)) {
      expect(row[COL.ewb]).toMatch(/^(|-|—)$/);
      expect(row.join(" ")).not.toMatch(/undefined|null|NaN/);
    }
  });

  it.each(["dispatched", "received", "picked", "requested"])("a %s transfer shows no status", async (status) => {
    await seed(doc("tr-seed-5", "TR-000005", "ST27-000001"));
    await transferRepo.update("tr-seed-5", { status } as never);
    renderAs(<TransferDocList />, "usr-rajesh");
    const row = bodyRows(await tableOf(1))[0]!;
    expect(cells(row)[COL.status]).toBe("");
    expect(within(row).queryByText("Void")).toBeNull();
  });

  it("'Void' marks only the doc of the cancelled transfer, not its neighbours", async () => {
    await seed(doc("tr-seed-5", "TR-000005", "ST27-000001"));
    await seed(doc("tr-seed-6", "TR-000006", "ST27-000002"));
    await seed(doc("tr-seed-7", "TR-000007", "ST27-000003"));
    await transferRepo.update("tr-seed-6", { status: "cancelled" } as never);
    renderAs(<TransferDocList />, "usr-rajesh");
    const table = await tableOf(3);
    expect(bodyRows(table).map((r) => [cells(r)[COL.number], cells(r)[COL.status]])).toEqual([
      ["ST27-000003", ""],
      ["ST27-000002", "Void"],
      ["ST27-000001", ""],
    ]);
    expect(within(table).getAllByText("Void")).toHaveLength(1);
  });

  it("a doc whose transfer no longer exists still renders, with no status and a working link", async () => {
    await seed(doc("tr-gone", "TR-000099", "ST27-000001"));
    renderAs(<TransferDocList />, "usr-rajesh");
    const row = bodyRows(await tableOf(1))[0]!;
    expect(cells(row)[COL.transfer]).toBe("TR-000099");
    expect(cells(row)[COL.status]).toBe("");
    expect(within(row).getByRole("link", { name: "ST27-000001" })).toHaveAttribute("href", "/warehouse/transfer-docs/view?id=tr-gone");
  });

  it("the number links to the view page by transferId (not the doc's own id), url-encoded", async () => {
    await seed(doc("tr-seed-5", "TR-000005", "ST27-000001"));
    await seed(doc("tr x/1", "TR-000100", "ST27-000002"));
    renderAs(<TransferDocList />, "usr-rajesh");
    const table = await tableOf(2);
    expect(within(table).getByRole("link", { name: "ST27-000001" })).toHaveAttribute("href", "/warehouse/transfer-docs/view?id=tr-seed-5");
    expect(within(table).getByRole("link", { name: "ST27-000002" })).toHaveAttribute("href", "/warehouse/transfer-docs/view?id=tr%20x%2F1");
  });
});

describe("E21.4 §4.2: caption and empty state", () => {
  it('one doc: the caption follows "{n} tax invoices" literally, "1 tax invoices"', async () => {
    await seed(doc("tr-seed-5", "TR-000005", "ST27-000001"));
    renderAs(<TransferDocList />, "usr-rajesh");
    expect(await tableOf(1)).toBeInTheDocument();
    expect(screen.getByText("1 tax invoices")).toBeInTheDocument();
    expect(screen.queryByText("No tax invoices for transfers yet.")).toBeNull();
  });

  it("the caption counts every stored doc, cancelled and orphan included", async () => {
    await seed(doc("tr-seed-5", "TR-000005", "ST27-000001"));
    await seed(doc("tr-seed-6", "TR-000006", "ST27-000002"));
    await seed(doc("tr-gone", "TR-000099", "ST27-000003"));
    await transferRepo.update("tr-seed-6", { status: "cancelled" } as never);
    renderAs(<TransferDocList />, "usr-rajesh");
    expect(bodyRows(await tableOf(3))).toHaveLength(3);
  });

  it("empty store: the empty state, no table and no caption", async () => {
    renderAs(<TransferDocList />, "usr-sujith");
    expect(await screen.findByText("No tax invoices for transfers yet.")).toBeInTheDocument();
    expect(screen.getByText("They are made when a transfer to another GSTIN is dispatched.")).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByText("0 tax invoices")).toBeNull();
  });
});

describe("E21.4 AC5 / FQ7: who sees the list", () => {
  it.each(WAREHOUSE_ROLES)("%s sees the list", async (_role, user) => {
    await seed(doc("tr-seed-5", "TR-000005", "ST27-000001"));
    renderAs(<TransferDocList />, user);
    expect(await tableOf(1)).toBeInTheDocument();
    expect(screen.queryByText(DENIED)).toBeNull();
  });

  it.each([
    ["store", "usr-priya"],
    ["finance", "usr-farah"],
  ])("a %s user gets AccessDenied and no doc number leaks", async (_role, user) => {
    await seed(doc("tr-seed-5", "TR-000005", "ST27-000001"));
    renderAs(<TransferDocList />, user);
    expect(await screen.findByText(DENIED)).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByText("ST27-000001")).toBeNull();
    expect(screen.queryByText("No tax invoices for transfers yet.")).toBeNull();
  });
});

describe("E21.4 AC4: the overview link", () => {
  it.each(WAREHOUSE_ROLES)("%s sees 'Transfer tax invoices' while loading and once loaded, after the E28 link", (_role, user) => {
    for (const state of [LOADING, LOADED]) {
      fake.value = state;
      const { unmount } = renderAs(<WarehouseOverview />, user);
      const link = screen.getByRole("link", { name: "Transfer tax invoices" });
      expect(link).toHaveAttribute("href", "/warehouse/transfer-docs");
      expect(link.tagName).toBe("A");
      const hrefs = screen.getAllByRole("link").map((a) => a.getAttribute("href"));
      expect(hrefs.slice(0, 2)).toEqual(["/warehouse/store-split", "/warehouse/transfer-docs"]);
      expect(hrefs.filter((h) => h === "/warehouse/transfer-docs")).toHaveLength(1);
      unmount();
    }
  });

  it.each([
    ["store", "usr-priya"],
    ["finance", "usr-farah"],
  ])("a %s user sees no 'Transfer tax invoices' link on the overview", (_role, user) => {
    fake.value = LOADED;
    renderAs(<WarehouseOverview />, user);
    expect(screen.getByText(DENIED)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Transfer tax invoices" })).toBeNull();
  });
});
