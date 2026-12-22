// E22.5: the supplier statement screen and its link from Payments due.
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppProviders } from "@/src/data/providers";

import * as csv from "../../buying/reports/csv";
import { Payables } from "./page";
import { SupplierStatement } from "./statement";

vi.mock("next/navigation", () => ({
  usePathname: () => "/money/payables",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
  notFound: vi.fn(),
}));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-22T04:30:00.000Z") });
  localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("supplier statement", () => {
  it("asks for a supplier first, with FY to date as the range", async () => {
    render(<SupplierStatement />, { wrapper: AppProviders });
    expect(await screen.findByText("Choose a supplier.")).toBeInTheDocument();
    expect(screen.getByLabelText("From")).toHaveValue("2026-04-01");
    expect(screen.getByLabelText("To")).toHaveValue("2026-12-22");
  });

  it("shows opening and closing rows for the preselected supplier and downloads the CSV", async () => {
    const download = vi.spyOn(csv, "downloadCsv").mockImplementation(() => {});
    render(<SupplierStatement supplier="sup-shree" />, { wrapper: AppProviders });
    const table = await screen.findByRole("table", { name: "Statement in INR" });
    expect(within(table).getByText("Opening balance")).toBeInTheDocument();
    expect(within(table).getByText("Closing balance")).toBeInTheDocument();
    expect(within(table).getByText("INV-000005")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Download CSV" }));
    expect(download.mock.calls[0]![0]).toBe("statement-sup-shree-INR-2026-04-01-2026-12-22.csv");
    expect(download.mock.calls[0]![1]).toMatch(/^Date,Document,Reference,Debit,Credit,Balance\r\n2026-04-01,Opening balance,,,,/);
  });

  it("shows only the opening balance when nothing is in range", async () => {
    render(<SupplierStatement supplier="sup-shree" />, { wrapper: AppProviders });
    await screen.findByRole("table", { name: "Statement in INR" });
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2028-01-01" } });
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2028-01-31" } });
    const rows = within(screen.getByRole("table", { name: "Statement in INR" })).getAllByRole("row");
    expect(rows).toHaveLength(3); // header, opening, closing
  });

  it("is linked from each Payments due row", async () => {
    render(<Payables />, { wrapper: AppProviders });
    const due = await screen.findByRole("table", { name: "Payments due" });
    const links = await within(due).findAllByRole("link", { name: "Statement" });
    expect(links[0]!.getAttribute("href")).toMatch(/^\/money\/payables\/statement\?supplier=sup-/);
  });
});
