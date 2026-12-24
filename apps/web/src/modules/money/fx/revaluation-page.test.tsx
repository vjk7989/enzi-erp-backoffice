import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { closeCheck, closePeriod } from "../periods/data";
import { postNewEvents } from "../posting";
import { loadRevaluation } from "./revaluation";
import { RevaluationPage } from "./revaluation-page";

const DEC = "co-sg-2026-09";
const AT = "2027-01-05T10:00:00.000Z";
const finance = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" as const }, at: AT };
const page = (periodId?: string, userId = "usr-farah") => {
  localStorage.setItem(SESSION_KEY, userId);
  return render(<RevaluationPage periodId={periodId} />, { wrapper: AppProviders });
};
const row = async (periodId: string) => (await closeCheck(periodId)).items.find((i) => i.key === "revaluation");

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(AT));
});
afterEach(() => vi.useRealTimers());

describe("revaluation page", () => {
  it("shows both dates, posts, links the two journals and turns the Singapore row Done", async () => {
    await postNewEvents(finance);
    expect(await row(DEC)).toMatchObject({ done: false, problems: ["The foreign payables are not revalued yet."] });
    const closed = await closePeriod(DEC, finance);
    expect(closed).toEqual({ ok: false, error: expect.stringContaining("not revalued yet") });

    page(DEC);
    expect(await screen.findByRole("table", { name: "Revaluation by currency" })).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "Revalued documents" })).toBeInTheDocument();
    // 1 / 62: the full fraction is used, six decimals are shown.
    expect(screen.getByRole("cell", { name: "0.016129" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Post revaluation" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("dated 31 Dec and its reversal 1 Jan");
    fireEvent.click(within(dialog).getByRole("button", { name: "Post" }));
    await waitFor(() => expect(within(screen.getByRole("status")).getAllByRole("link")).toHaveLength(2));
    expect((await row(DEC))!.done).toBe(true);
  });

  it("defaults to the oldest ended open Singapore month, and the auditor cannot post", async () => {
    await postNewEvents(finance);
    page(undefined, "usr-anil");
    expect(await screen.findByRole("table", { name: "Revaluation by currency" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to checklist" })).toHaveAttribute("href", "/money/periods/view?id=co-sg-2026-08");
    expect(screen.queryByRole("button", { name: "Post revaluation" })).toBeNull();
  });

  it("shows the model's error sentence on the page and in the row, and India has no row", async () => {
    const error = "Only the Singapore book is revalued.";
    expect(await loadRevaluation("co-in-2026-08")).toEqual({ ok: false, error });
    page("co-in-2026-08");
    expect(await screen.findByRole("alert")).toHaveTextContent(error);
    expect(await row("co-in-2026-08")).toBeUndefined();
  });
});
