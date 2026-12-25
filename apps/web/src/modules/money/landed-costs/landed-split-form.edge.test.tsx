// E31.10 edges (AC 1 and 3) over the stores and the form: GRN-000018 brought 300 joggers to India on 8 Dec, 60 of them size S.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { conversionRepo } from "../../stock/conversions/data";
import { ledgerRepo } from "../../stock/ledger/data";
import { journalRepo } from "../data";
import { postNewEvents } from "../posting";
import { landedCostRepo, postLandedCostNow } from "./data";
import { LandedCostView } from "./form";

vi.mock("next/navigation", () => ({
  usePathname: vi.fn(() => "/money/landed-costs"),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
  notFound: vi.fn(),
}));

const NOW = "2026-12-14T10:00:00.000Z";
const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: NOW };
const SMALL = "sku-flex-jogger-charcoal-s";
const SLOW = { timeout: 10_000 };
const EVERY = { pageSize: Number.MAX_SAFE_INTEGER };

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(SESSION_KEY, "usr-farah");
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(NOW) });
});
afterEach(() => vi.useRealTimers());

/** Rs 1,000 of freight on GRN-000018, not posted yet. */
const draft = (amount = 100_000) =>
  landedCostRepo.create({
    number: "LC-000099", receiptId: "rcp-000018", charges: [{ kind: "freight", amount, currency: "INR", payerCompanyId: "co-in" }], lineWeights: { "po-in-000225-l1": 90 }, status: "draft",
    history: [{ at: "2026-12-13T10:00:00.000Z", by: "Farah Khan", text: "Farah Khan started the landed cost." }],
  });

/** Writes off every piece of one size that India holds. */
async function loseAll(skuId: string, at: string) {
  const held = new Map<string, { row: Awaited<ReturnType<typeof ledgerRepo.list>>["items"][number]; qty: number }>();
  for (const row of (await ledgerRepo.list(EVERY)).items.filter((m) => m.skuId === skuId && m.ownerId === "co-in")) {
    const k = [row.locationId, row.binId, row.lotId, row.state].join("|");
    held.set(k, { row, qty: (held.get(k)?.qty ?? 0) + row.qty });
  }
  await ledgerRepo.append(
    [...held.values()].filter((h) => h.qty > 0).map(({ row, qty }) => ({
      at, skuId, locationId: row.locationId, ...(row.binId ? { binId: row.binId } : {}), ...(row.lotId ? { lotId: row.lotId } : {}), state: row.state, ownerId: "co-in",
      qty: -qty, kind: "adjustment" as const, reason: "damage", refType: "adjustment", refId: `adj-${skuId}`, by: "Farah Khan",
    })),
  );
}
const booked = async (id: string) =>
  (await journalRepo.list(EVERY)).items.flatMap((j) => (j.source !== "manual" && j.source.type === "landed-cost" && j.source.id === id ? [{ companyId: j.companyId, date: j.date, memo: j.memo, lines: j.lines }] : []));
const accounts = (js: Awaited<ReturnType<typeof booked>>) => js.flatMap((j) => j.lines.map((l) => [l.account, l.debit, l.credit]));
const SPLIT = [["1300", 80_000, 0], ["5000", 20_000, 0], ["2150", 0, 100_000]];

it("Post to the books and Post new events write the same journal, and later losses and postings leave it alone", async () => {
  await loseAll(SMALL, "2026-12-10T06:00:00.000Z");
  const one = await draft();
  expect(await postLandedCostNow(one.id, finance)).toMatchObject({ ok: true });
  const byButton = await booked(one.id);
  expect(accounts(byButton)).toEqual(SPLIT);

  await loseAll("sku-flex-jogger-charcoal-m", "2026-12-14T09:00:00.000Z");
  expect((await postNewEvents(finance)).posted).toBeGreaterThan(0);
  expect(await booked(one.id)).toEqual(byButton);

  // the same events again, with the landed cost marked posted but not in the books
  localStorage.clear();
  await loseAll(SMALL, "2026-12-10T06:00:00.000Z");
  const two = await draft();
  await landedCostRepo.update(two.id, { status: "posted", history: [...two.history, { at: NOW, by: "Farah Khan", text: "Farah Khan posted the landed cost." }] });
  await postNewEvents(finance);
  expect(await booked(two.id)).toEqual(byButton);
});

it("the form names the amount the journal then expenses, and drops the line once posted", async () => {
  await loseAll(SMALL, "2026-12-10T06:00:00.000Z");
  const lc = await draft();
  render(<AppProviders><LandedCostView id={lc.id} /></AppProviders>);
  expect(await screen.findByText(/^₹200(\.00)? goes to cost of sales, because 60 of the 300 received are gone\.$/, {}, SLOW)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Post to the books" }));
  await waitFor(async () => expect(accounts(await booked(lc.id))).toEqual(SPLIT));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Post to the books" })).not.toBeInTheDocument());
  expect(screen.queryByText(/goes to cost of sales/)).not.toBeInTheDocument();
});

it("the form shows the paise, as the journal does", async () => {
  await loseAll(SMALL, "2026-12-10T06:00:00.000Z");
  const lc = await draft(100_050); // 60 of 300 is 20010 paise
  render(<AppProviders><LandedCostView id={lc.id} /></AppProviders>);
  expect(await screen.findByText(/goes to cost of sales/, {}, SLOW)).toHaveTextContent("₹200.10 goes to cost of sales, because 60 of the 300 received are gone.");
});

it("the form says nothing when every piece is still held", async () => {
  const lc = await draft();
  // the form reads the conversions last among its inputs, so once they are read and settled the line would show
  const read = vi.spyOn(conversionRepo, "list");
  render(<AppProviders><LandedCostView id={lc.id} /></AppProviders>);
  expect(await screen.findByRole("button", { name: "Post to the books" }, SLOW)).toBeInTheDocument();
  await waitFor(() => expect(read).toHaveBeenCalled());
  await Promise.all(read.mock.results.map((r) => r.value));
  await new Promise((r) => setTimeout(r, 100));
  expect(screen.queryByText(/goes to cost of sales/)).not.toBeInTheDocument();
  read.mockRestore();
});
