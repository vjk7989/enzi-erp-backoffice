import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { AppProviders } from "@/src/data/providers";

import { RevaluationPage } from "./revaluation-page";

const row = (currency: string, rateDate: string) => ({ currency, rateDate, rate: 1, foreignMinor: 0, bookedMinor: 0, valueMinor: 0, differenceMinor: 0, postedMinor: 0, toPostMinor: 0 });

vi.mock("./revaluation", async (orig) => ({
  ...(await orig<typeof import("./revaluation")>()),
  loadRevaluation: async () => ({
    ok: true,
    view: { period: { id: "co-sg-2026-09" }, date: "2026-12-31", reversalDate: "2027-01-01", currencies: [row("INR", "2026-05-02"), row("USD", "2026-04-13")], items: [], journals: [], unreversed: [], done: false },
  }),
}));

describe("revaluation page", () => {
  it("sorts Rate date by the date, not by the day of the month", async () => {
    render(<RevaluationPage periodId="co-sg-2026-09" />, { wrapper: AppProviders });
    const table = await screen.findByRole("table", { name: "Revaluation by currency" });
    fireEvent.click(within(table).getByRole("button", { name: "Rate date" }));
    const dates = within(table).getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell")[4].textContent);
    expect(dates).toEqual(["13 Apr", "2 May"]);
  });
});
