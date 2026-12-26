// E38.2 edges (rule R2) on a real screen: the chart's boxes open from state and give the focus back.
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { ChartPage } from "./chart-page";
import { accountRepo } from "./data";

vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

/** A browser focuses a clicked button; fireEvent.click does not. */
const press = async (name: string) => {
  const b = await screen.findByRole("button", { name });
  act(() => b.focus());
  fireEvent.click(b);
};
const closed = () => waitFor(() => expect(document.querySelector("[role$=dialog]")).toBeNull());

beforeEach(() => {
  localStorage.clear();
  Element.prototype.scrollIntoView = vi.fn();
  localStorage.setItem(SESSION_KEY, "usr-farah");
  render(<ChartPage />, { wrapper: AppProviders });
});

describe("Chart of accounts gives the focus back", () => {
  it("to Add account, after the new account is saved", async () => {
    await press("Add account");
    fireEvent.change(await screen.findByLabelText("Code"), { target: { value: "6340" } });
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Store security" } });
    await press("Add account"); // the page behind is hidden, so this is the box's own button
    await closed();
    expect((await accountRepo.list({ pageSize: 1000 })).items.some((a) => a.code === "6340")).toBe(true);
    await waitFor(() => expect(screen.getByRole("button", { name: "Add account" })).toHaveFocus());
  });

  // Looked up again by name after closing: what matters to the user is that the row's button has the focus.
  it.each([
    ["Edit", "Cancel"],
    ["Retire", "Keep it"],
  ])("to a row's %s button, after %s", async (action, cancel) => {
    fireEvent.change(await screen.findByRole("searchbox"), { target: { value: "6310" } });
    const row = await screen.findByRole("button", { name: new RegExp(`^${action} 6310 `) });
    const name = row.getAttribute("aria-label")!;
    await press(name);
    await press(cancel);
    await closed();
    await waitFor(() => expect(screen.getByRole("button", { name })).toHaveFocus());
  });
});
