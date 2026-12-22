// E22.5 edges: the supplier statement screen. Route ?supplier= preselects (and an unknown id asks to choose), the Payables
// link carries the row's supplier, a draft invoice stays off, one table per currency used, CSV name/header, empty From falls
// back to FY start, FY start before April, load failure shows ErrorState.
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppProviders } from "@/src/data/providers";

import Page from "@/app/(console)/money/payables/statement/page";

import { Payables } from "./page";
import { SupplierStatement } from "./statement";

const nav = vi.hoisted(() => ({ params: new URLSearchParams() }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/money/payables",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => nav.params,
  notFound: vi.fn(),
}));

const csv = vi.hoisted(() => ({ downloads: [] as { name: string; text: string }[] }));
vi.mock("../../buying/reports/csv", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../buying/reports/csv")>();
  return { ...real, downloadCsv: (name: string, text: string) => csv.downloads.push({ name, text }) };
});

// Seam for "could not load": the real hook runs; when the flag is set the caller sees a failed query.
const ctl = vi.hoisted(() => ({ runsFail: false }));
vi.mock("../payment-runs/data", async (importOriginal) => {
  const real = await importOriginal<typeof import("../payment-runs/data")>();
  return {
    ...real,
    runHooks: {
      ...real.runHooks,
      useList: (q: Parameters<typeof real.runHooks.useList>[0]) => {
        const r = real.runHooks.useList(q);
        return ctl.runsFail ? { ...r, data: undefined, isPending: false, isError: true, isSuccess: false } : r;
      },
    },
  };
});

const pin = (iso: string) => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date(iso));
};

beforeEach(() => {
  pin("2026-12-22T10:00:00+05:30");
  localStorage.clear();
  nav.params = new URLSearchParams();
  csv.downloads = [];
  ctl.runsFail = false;
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const download = () => fireEvent.click(screen.getByRole("button", { name: "Download CSV" }));

describe("supplier statement edges (E22.5)", () => {
  it("AC2: the route's ?supplier= preselects the supplier", async () => {
    nav.params = new URLSearchParams("supplier=sup-shree");
    render(<Page />, { wrapper: AppProviders });
    const table = await screen.findByRole("table", { name: "Statement in INR" });
    expect(within(table).getByText("INV-000005")).toBeInTheDocument();
    expect(screen.queryByText("Choose a supplier.")).not.toBeInTheDocument();
  });

  it("AC4: the route with no supplier, or an unknown one, asks to choose a supplier", async () => {
    nav.params = new URLSearchParams("supplier=sup-nobody");
    render(<Page />, { wrapper: AppProviders });
    expect(await screen.findByText("Choose a supplier.")).toBeInTheDocument();
    expect(screen.queryByRole("table", { name: /^Statement in / })).not.toBeInTheDocument();
  });

  it("AC2: the table has Date, Document, Reference, Debit, Credit, Balance, opening first and closing last", async () => {
    render(<SupplierStatement supplier="sup-shree" />, { wrapper: AppProviders });
    const table = await screen.findByRole("table", { name: "Statement in INR" });
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Date", "Document", "Reference", "Debit", "Credit", "Balance"]);
    const rows = within(table).getAllByRole("row");
    expect(rows[1]).toHaveTextContent("Opening balance");
    expect(rows.at(-1)).toHaveTextContent("Closing balance");
  });

  it("AC1: a draft invoice stays off the statement", async () => {
    render(<SupplierStatement supplier="sup-metro" />, { wrapper: AppProviders });
    const table = await screen.findByRole("table", { name: "Statement in INR" });
    expect(within(table).getByText("INV-000006")).toBeInTheDocument();
    expect(within(table).queryByText("INV-000012")).not.toBeInTheDocument();
  });

  it("AC1/AC3: a supplier billed in EUR gets an EUR statement only, and its CSV names the currency", async () => {
    render(<SupplierStatement supplier="sup-douro" />, { wrapper: AppProviders });
    const table = await screen.findByRole("table", { name: "Statement in EUR" });
    expect(within(table).getByText("INV-000009")).toBeInTheDocument();
    expect(screen.queryByRole("table", { name: "Statement in INR" })).not.toBeInTheDocument();
    download();
    expect(csv.downloads[0]!.name).toBe("statement-sup-douro-EUR-2026-04-01-2026-12-22.csv");
  });

  it("AC3: the CSV carries the chosen range, the header and opening/closing lines", async () => {
    render(<SupplierStatement supplier="sup-shree" />, { wrapper: AppProviders });
    await screen.findByRole("table", { name: "Statement in INR" });
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-11-30" } });
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-11-30" } });
    download();
    const { name, text } = csv.downloads[0]!;
    expect(name).toBe("statement-sup-shree-INR-2026-11-30-2026-11-30.csv");
    const lines = text.split("\r\n");
    expect(lines[0]).toBe("Date,Document,Reference,Debit,Credit,Balance");
    expect(lines[1]).toMatch(/^2026-11-30,Opening balance,,,,/);
    // Both range ends are inclusive: the invoice dated 30 Nov is in.
    expect(text).toContain("INV-000005");
    expect(text).not.toContain("INV-000001"); // dated 4 Dec, after To
    expect(lines.filter(Boolean).at(-1)).toMatch(/^2026-11-30,Closing balance,,,,/);
    expect(text).not.toMatch(/-0(\.0+)?(,|\r|$)/);
  });

  it("a cleared From falls back to the FY start", async () => {
    render(<SupplierStatement supplier="sup-shree" />, { wrapper: AppProviders });
    await screen.findByRole("table", { name: "Statement in INR" });
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "" } });
    download();
    expect(csv.downloads[0]!.name).toBe("statement-sup-shree-INR-2026-04-01-2026-12-22.csv");
  });

  it("AC2: in January to March the default From is the previous 1 April", async () => {
    pin("2027-02-10T10:00:00+05:30");
    render(<SupplierStatement />, { wrapper: AppProviders });
    await screen.findByText("Choose a supplier.");
    expect(screen.getByLabelText("From")).toHaveValue("2026-04-01");
    expect(screen.getByLabelText("To")).toHaveValue("2027-02-10");
  });

  it("AC2: on 1 April the default From is that same day", async () => {
    pin("2027-04-01T10:00:00+05:30");
    render(<SupplierStatement />, { wrapper: AppProviders });
    await screen.findByText("Choose a supplier.");
    expect(screen.getByLabelText("From")).toHaveValue("2027-04-01");
  });

  it("shows ErrorState when the runs fail to load, not a statement or 'Choose a supplier.'", async () => {
    ctl.runsFail = true;
    render(<SupplierStatement supplier="sup-shree" />, { wrapper: AppProviders });
    expect(await screen.findByText("The statement could not be loaded.")).toBeInTheDocument();
    expect(screen.queryByText("Choose a supplier.")).not.toBeInTheDocument();
    expect(screen.queryByRole("table", { name: "Statement in INR" })).not.toBeInTheDocument();
  });

  it("AC5: each Payments due row links to its own supplier's statement", async () => {
    render(<Payables />, { wrapper: AppProviders });
    const due = await screen.findByRole("table", { name: "Payments due" });
    const row = (await within(due).findByText("INV-000005")).closest("tr")!;
    expect(within(row).getByRole("link", { name: "Statement" })).toHaveAttribute("href", "/money/payables/statement?supplier=sup-shree");
    const other = within(due).getByText("INV-000004").closest("tr")!;
    expect(within(other).getByRole("link", { name: "Statement" })).toHaveAttribute("href", "/money/payables/statement?supplier=sup-packcraft");
  });
});
