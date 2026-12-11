// S1.20.4c edge: the auditor's Today with the seed items present is read-only: the card offers links, never a button
// that changes data (ADR-030 addendum 2: attention.seeAll, auditor read-only).
import { fireEvent, render, screen, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { TodayScreen } from "./today";

const toast = vi.hoisted(() => vi.fn());
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast }));
vi.mock("next/navigation", () => ({ usePathname: () => "/today", useRouter: () => ({ push: vi.fn() }) }));

beforeEach(() => {
  localStorage.clear();
  toast.mockClear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 10, 14, 0));
});
afterEach(() => vi.useRealTimers());

const as = (userId: string) => {
  localStorage.setItem(SESSION_KEY, userId);
  return render(<TodayScreen />, { wrapper: AppProviders });
};

/** Walk the whole queue with "Later today", checking each card on the way. */
async function eachCard(check: (card: HTMLElement) => void) {
  let seen = 0;
  for (let guard = 0; guard < 50; guard++) {
    const card = screen.queryByLabelText("Needs you now");
    if (!card) break;
    check(card);
    seen++;
    fireEvent.click(within(card).getByRole("button", { name: "Later today" }));
    await Promise.resolve();
  }
  return seen;
}

describe("the auditor's Today", () => {
  it("shows a card: the auditor sees other people's items", async () => {
    as("usr-anil");
    expect(await screen.findByLabelText("Needs you now")).toBeInTheDocument();
    expect(screen.queryByText("Nothing needs you right now. Everything is running as planned.")).toBeNull();
  });

  it("every card's only button is 'Later today'; the rest are links, none to a create page", async () => {
    as("usr-anil");
    await screen.findByLabelText("Needs you now");
    const seen = await eachCard((card) => {
      expect(within(card).getAllByRole("button").map((b) => b.textContent?.trim())).toEqual(["Later today"]);
      for (const link of within(card).getAllByRole("link")) expect(link.getAttribute("href") ?? "").not.toMatch(/\/new\b/);
      for (const name of [/^Approve/, /^Compare the quotes$/, /^Record a delivery$/, /^Accept the short delivery$/]) {
        expect(within(card).queryByRole("button", { name })).toBeNull();
        expect(within(card).queryByRole("link", { name })).toBeNull();
      }
    });
    expect(seen).toBeGreaterThan(0);
  }, 20_000);

  it("the founder, who also sees everyone's, does get an action button on the same data", async () => {
    as("usr-sujith");
    await screen.findByLabelText("Needs you now");
    let anyAction = false;
    await eachCard((card) => {
      if (within(card).getAllByRole("button").some((b) => b.textContent?.trim() !== "Later today")) anyAction = true;
    });
    expect(anyAction).toBe(true);
  }, 20_000);
});
