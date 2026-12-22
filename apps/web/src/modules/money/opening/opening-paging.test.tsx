import { fireEvent, render, screen } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { OpeningBalancesPage } from "./opening-page";

beforeEach(() => {
  localStorage.clear();
  Element.prototype.scrollIntoView = vi.fn();
});

describe("Opening balances page: paging", () => {
  it("stays on the second page while an amount is typed there", async () => {
    localStorage.setItem(SESSION_KEY, "usr-farah");
    render(<OpeningBalancesPage companyId="co-sg" />, { wrapper: AppProviders });
    await screen.findByLabelText("Debit 1100 Bank");
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    for (const value of ["5", "50", "500", "5000", "50000"]) {
      fireEvent.change(screen.getByLabelText("Debit 3100 Retained earnings"), { target: { value } });
      // The table resets its page after the render, so give it the chance to.
      await new Promise((done) => setTimeout(done, 20));
      expect(screen.getByText("26–26 of 26")).toBeInTheDocument();
    }
    expect(screen.getByLabelText("Debit 3100 Retained earnings")).toHaveValue("50000");
  });
});
