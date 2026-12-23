// E24.7 edges, AC 3 (R8): the close-checklist row "Foreign payables are revalued". Clock at 5 January 2027.
import { render, screen, within } from "@testing-library/react";
import { createElement } from "react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { revaluationDraft } from "@enzi/domain/finance/fx-revaluation";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { invoiceRepo } from "../../buying/invoices/data";
import { fxRepo } from "../../buying/masters";
import { journalRepo, periodRepo, postJournals } from "../data";
import { loadRevaluation, postRevaluation } from "../fx/revaluation";
import { confirmMarkup } from "../intercompany/data";
import { postOpening } from "../opening/data";
import { postNewEvents } from "../posting";
import { CloseChecklistPage } from "./checklist-page";
import { closeCheck, closePeriod } from "./data";

const OCT = "co-sg-2026-07"; // no foreign payable was open; closed in the seed
const NOV = "co-sg-2026-08";
const DEC = "co-sg-2026-09";
const AT = "2027-01-05T10:00:00.000Z";
const LABEL = "Foreign payables are revalued";
const TODO = "The foreign payables are not revalued yet.";
const INDIA_KEYS = ["order", "ended", "posted", "drafts", "exceptions", "settings", "opening"];
const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: AT };
const ALL = { pageSize: 10_000 } as const;

const mustOk = async <T extends { ok: true }>(p: Promise<T | { ok: false; error: string }>): Promise<T> => {
  const r = await p;
  if (!r.ok) throw new Error(r.error);
  return r;
};
const postAll = async () => expect((await postNewEvents(finance)).refusal).toBeUndefined();
const revaluationRow = async (id = DEC) => (await closeCheck(id)).items.find((i) => i.key === "revaluation");
const statusOf = async (id: string) => (await periodRepo.list(ALL)).items.find((p) => p.id === id)!.status;
const revaluations = async () => (await journalRepo.list(ALL)).items.filter((j) => j.source !== "manual" && j.source.type === "fx-revaluation");
const checklist = async (id: string) => {
  localStorage.setItem(SESSION_KEY, "usr-farah");
  const view = render(createElement(CloseChecklistPage, { periodId: id }), { wrapper: AppProviders });
  return { ...view, rows: Array.from((await screen.findByRole("list", { name: "Close checklist" })).children) as HTMLElement[] };
};
/** Everything on Singapore's December is done but the revaluation. */
const onlyRevaluationLeft = async () => {
  await mustOk(confirmMarkup(10, "Sathguru", "2026-12-14", finance));
  await mustOk(closePeriod(NOV, finance));
};

beforeEach(async () => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
  await mustOk(postOpening("co-sg", [{ account: "1100", debit: "1000", credit: "" }, { account: "3000", debit: "", credit: "1000" }], finance));
  await postAll();
});
afterEach(() => vi.useRealTimers());

describe("R8 the row on Singapore's checklist", () => {
  it("sits just before the opening row; To do links to this month's revaluation and Close is disabled; after posting it is Done, unlinked, and Close is enabled", async () => {
    await onlyRevaluationLeft();
    const before = await checklist(DEC);
    expect(before.rows).toHaveLength(8);
    const row = before.rows[6]!;
    expect(within(row).getByText(LABEL)).toBeInTheDocument();
    expect(within(before.rows[7]!).getByText("Opening balances are posted")).toBeInTheDocument();
    expect(within(row).getByText("To do")).toBeInTheDocument();
    expect(within(row).getByText(TODO)).toBeInTheDocument();
    expect(within(row).getByRole("link", { name: "Revaluation" })).toHaveAttribute("href", `/money/fx/revaluation?period=${DEC}`);
    expect(screen.getByRole("button", { name: "Close period" })).toBeDisabled();
    before.unmount();

    await mustOk(postRevaluation(DEC, finance));
    const after = await checklist(DEC);
    expect(within(after.rows[6]!).getByText(LABEL)).toBeInTheDocument();
    expect(within(after.rows[6]!).getByText("Done")).toBeInTheDocument();
    expect(within(after.rows[6]!).queryByRole("link")).toBeNull();
    expect(screen.getByRole("button", { name: "Close period" })).toBeEnabled();
  });

  it("closePeriod itself refuses with only that sentence, then closes; a second close says already closed", async () => {
    await onlyRevaluationLeft();
    expect(await closePeriod(DEC, finance)).toEqual({ ok: false, error: TODO });
    expect(await statusOf(DEC)).toBe("open");
    await mustOk(postRevaluation(DEC, finance));
    await mustOk(closePeriod(DEC, finance));
    expect(await statusOf(DEC)).toBe("closed");
    expect(await closePeriod(DEC, finance)).toEqual({ ok: false, error: `${DEC} is already closed.` });
  });

  it("a missing rate is a blocker with its own sentence, and closePeriod gives it", async () => {
    await onlyRevaluationLeft();
    await fxRepo.remove("fx-EUR-SGD-20261101");
    const error = "Add the EUR→SGD rate for 2026-12-31.";
    expect(await revaluationRow()).toMatchObject({ done: false, problems: [error] });
    expect(await closePeriod(DEC, finance)).toEqual({ ok: false, error });
  });
});

describe("R8 To do again after it was Done", () => {
  const cases: [string, () => Promise<unknown>][] = [
    ["a later invoice of the month at another rate", async () => {
      const { id: _i, createdAt: _c, updatedAt: _u, ...invoice } = (await invoiceRepo.get("inv-000010"))!;
      await invoiceRepo.createWithId("inv-edge", { ...invoice, number: "INV-EDGE", status: "approved", invoiceDate: "2026-12-02" });
      await postAll();
    }],
    ["a changed month-end rate", () => fxRepo.createWithId("fx-edge", { from: "USD", to: "SGD", date: "2026-12-31", rate: 1.4 } as never)],
  ];
  it.each(cases)("%s; the next run makes it Done", async (_name, change) => {
    await mustOk(postRevaluation(DEC, finance));
    expect(await revaluationRow()).toMatchObject({ done: true, problems: [] });
    await change();
    expect(await revaluationRow()).toMatchObject({ done: false, problems: [TODO] });
    const r = await mustOk(postRevaluation(DEC, finance));
    expect([r.posted.length, r.reversed.length]).toEqual([1, 1]);
    expect(await revaluationRow()).toMatchObject({ done: true, problems: [] });
  });

  it("a rate dated the day after the month end changes nothing", async () => {
    await mustOk(postRevaluation(DEC, finance));
    await fxRepo.createWithId("fx-edge", { from: "USD", to: "SGD", date: "2027-01-01", rate: 1.4 } as never);
    expect((await revaluationRow())!.done).toBe(true);
  });

  it("a revaluation without its reversal is To do although every amount is posted; the next run repairs it", async () => {
    const loaded = await mustOk(loadRevaluation(DEC));
    const draft = revaluationDraft({ periodId: DEC, date: "2026-12-31", n: 1, currencies: loaded.view.currencies })!;
    expect((await postJournals([{ ...draft, by: "usr-farah", at: AT }], finance)).ok).toBe(true);
    expect((await mustOk(loadRevaluation(DEC))).view.currencies.every((c) => c.toPostMinor === 0)).toBe(true);
    expect(await revaluationRow()).toMatchObject({ done: false, problems: [TODO] });
    const r = await mustOk(postRevaluation(DEC, finance));
    expect([r.posted.length, r.reversed.length]).toEqual([0, 1]);
    expect((await revaluationRow())!.done).toBe(true);
  });
});

describe("R8 where no revaluation is asked for", () => {
  it("India keeps its 7 rows and is not held up by Singapore's month, even with a rate missing", async () => {
    await fxRepo.remove("fx-EUR-SGD-20261101");
    expect((await revaluationRow())!.done).toBe(false);
    for (const id of ["co-in-2026-08", "co-in-2026-09"]) {
      const { items, blockers } = await closeCheck(id);
      expect(items.map((i) => i.key)).toEqual(INDIA_KEYS);
      expect(blockers.join(" ")).not.toMatch(/revalued|rate for/);
    }
  });

  it("a Singapore month with no foreign payables is Done from the start and closes without a revaluation", async () => {
    await periodRepo.update(OCT, { status: "open" });
    expect((await mustOk(loadRevaluation(OCT))).view.items).toEqual([]);
    expect(await revaluationRow(OCT)).toMatchObject({ done: true, problems: [] });
    await mustOk(closePeriod(OCT, finance));
    expect(await statusOf(OCT)).toBe("closed");
    expect(await revaluations()).toEqual([]);
  });
});
