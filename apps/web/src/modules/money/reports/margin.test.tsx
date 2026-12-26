import { fireEvent, render, screen, within } from "@testing-library/react";

import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { marginRows } from "@enzi/domain/finance/margin";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { locationRepo } from "../../buying/masters";
import { storeIdsOf } from "../chart/data";
import { journalRepo } from "../data";
import { costEvents } from "../landed-costs/data";
import { loadPostingData, postNewEvents } from "../posting";
import { MarginReport } from "./margin";

const csv = vi.hoisted(() => ({ downloads: [] as { name: string; text: string }[] }));
vi.mock("../../buying/reports/csv", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../buying/reports/csv")>();
  return { ...real, downloadCsv: (name: string, text: string) => csv.downloads.push({ name, text }) };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: "2026-12-14T10:00:00.000Z" };

beforeEach(() => {
  localStorage.clear();
  resetAll();
  csv.downloads = [];
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-14T10:00:00Z") });
});
afterEach(() => vi.useRealTimers());

describe("margin against the books, on the seed (AC 2)", () => {
  it("net sales are 4000 + 4010 - 4050 and cost is the cogs and cogs-return journals of the month", async () => {
    await postNewEvents(finance);
    const data = await loadPostingData();
    const range = { from: "2026-12-01", to: "2026-12-31" };
    const mine = (await journalRepo.list({ pageSize: 10_000 })).items.filter((j) => j.companyId === "co-in" && j.date >= range.from && j.date <= range.to);
    const net = (types: string[], accounts: string[]) =>
      mine.filter((j) => j.source !== "manual" && types.includes(j.source.type)).flatMap((j) => j.lines).filter((l) => accounts.includes(l.account)).reduce((n, l) => n + l.debit - l.credit, 0);
    const sales = -net(["pos-invoice", "web-invoice", "credit-note"], ["4000", "4010", "4050"]);
    const cost = net(["cogs", "cogs-return"], ["5000"]);
    expect(sales).toBeGreaterThan(0);
    expect(cost).toBeGreaterThan(0);

    const { events } = costEvents({ ...data, landedCosts: data.landedCosts ?? [] });
    for (const by of ["style", "place", "month"] as const) {
      const { rows, total } = marginRows({ invoices: data.taxInvoices, notes: data.creditNotes, returns: data.returns, sales: data.sales, stores: storeIdsOf(data.locations!), movements: data.movements, events, styles: data.styles, ...range, by });
      expect(rows.filter((r) => r.costMinor === null)).toEqual([]);
      expect([total.salesMinor, total.costMinor, total.marginMinor]).toEqual([sales, cost, sales - cost]);
    }
  });
});

describe("Margin report screen", () => {
  it("keeps a closed store's sales under the store", async () => {
    localStorage.setItem(SESSION_KEY, "usr-farah");
    const groupByPlace = async () => {
      const view = render(<MarginReport />, { wrapper: AppProviders });
      await screen.findByRole("table", { name: "Margin (INR, without GST)" });
      fireEvent.pointerDown(screen.getByRole("combobox", { name: "Group by" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
      fireEvent.click(await screen.findByRole("option", { name: "By place" }));
      fireEvent.click(screen.getByRole("button", { name: "Download CSV" }));
      view.unmount();
      return csv.downloads.at(-1)!.text;
    };
    Element.prototype.hasPointerCapture ??= () => false;
    Element.prototype.scrollIntoView ??= () => {};
    const open = await groupByPlace();
    const stores = (await locationRepo.list({ pageSize: 100 })).items.filter((l) => l.kind === "store");
    expect(stores.some((s) => open.includes(s.name))).toBe(true);
    for (const s of stores) await locationRepo.update(s.id, { status: "inactive" });
    expect(await groupByPlace()).toBe(open);
  });

  it("shows this month's lines with a total and exports them", async () => {
    localStorage.setItem(SESSION_KEY, "usr-farah");
    render(<MarginReport />, { wrapper: AppProviders });
    const table = await screen.findByRole("table", { name: "Margin (INR, without GST)" });
    expect(within(table).getByText("Total")).toBeInTheDocument();
    expect(screen.getByLabelText("From")).toHaveValue("2026-12-01");
    expect(screen.getByText("Late landed cost and stock losses are in the P&L, not here.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Download CSV" }));
    expect(csv.downloads[0]!.name).toBe("IN-margin-by-style-2026-12-01-2026-12-31.csv");
    expect(csv.downloads[0]!.text).toMatch(/^Style,Pieces,Net sales,Cost,Margin,Margin %,Note/);
  });
});
