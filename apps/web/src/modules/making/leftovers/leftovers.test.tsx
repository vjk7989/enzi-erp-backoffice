import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { pendingPostings, loadPostingData } from "../../money/posting";
import { ledgerRepo } from "../../stock/ledger/data";
import { LeftoversPage } from "./page";

const ALL = { pageSize: Number.MAX_SAFE_INTEGER };
const MATERIAL = "mat-zzz";
const returns = async () => (await ledgerRepo.list(ALL)).items.filter((m) => m.refType === "leftover-return");

beforeEach(async () => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
  localStorage.clear();
  resetAll();
  await ledgerRepo.append([{ at: "2026-12-01T10:00:00.000Z", skuId: MATERIAL, locationId: "loc-kavya", ownerId: "co-in", kind: "opening", state: "ready", qty: 60, refId: "o", by: "a" }]);
});

const show = (user: string) => {
  localStorage.setItem(SESSION_KEY, user);
  render(<LeftoversPage />, { wrapper: AppProviders });
};

describe("Leftover at factories", () => {
  it("a double click moves it once, and nothing new posts (AC 4, 5)", async () => {
    const before = pendingPostings(await loadPostingData()).drafts.length;
    show("usr-sujith");
    const table = await screen.findByRole("table", { name: "Leftover at factories" });
    fireEvent.click(await within(table).findByRole("button", { name: new RegExp(`Bring back ${MATERIAL}|Bring back A material`) }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/^Quantity/), { target: { value: "10" } });
    fireEvent.click(within(dialog).getByRole("combobox", { name: "Back to" }));
    expect(screen.queryByRole("option", { name: "ENZI Singapore office" })).toBeNull();
    fireEvent.click(screen.getByRole("option", { name: "Bhiwandi warehouse" }));
    const save = within(dialog).getByRole("button", { name: "Bring back" });
    fireEvent.click(save);
    fireEvent.click(save);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect((await returns()).map((m) => [m.locationId, m.qty])).toEqual([["loc-kavya", -10], ["loc-bhiwandi", 10]]);
    expect(pendingPostings(await loadPostingData()).drafts).toHaveLength(before);
  });

  it("finance sees the list without the action", async () => {
    show("usr-farah");
    const table = await screen.findByRole("table", { name: "Leftover at factories" });
    await waitFor(() => expect(within(table).getAllByRole("row").length).toBeGreaterThan(1));
    expect(within(table).queryByRole("button", { name: /Bring back/ })).toBeNull();
  });
});
