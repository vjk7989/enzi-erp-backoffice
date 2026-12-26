import { render, screen, waitFor } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import type { Ctx } from "@enzi/domain/procurement/requisition";

import { LandedCostList } from "./list";
import { LandedCostView } from "./form";
import { costEvents, journalsOf, landedCostRepo, postLandedCostNow, valuation, type ValuationInputs } from "./data";
import { bookRepo, journalRepo } from "../data";
import { materialRepo } from "../../buying/materials/data";
import { fxRepo } from "../../buying/masters";
import { poRepo } from "../../buying/purchase-orders/data";
import { receiptRepo } from "../../buying/receipts/data";
import { ledgerRepo } from "../../stock/ledger/data";
import { styleRepo } from "../../stock/styles/data";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

const ALL = { pageSize: 10_000 } as const;
const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: "2026-12-14T10:00:00.000Z" };
const buyer: Ctx = { user: { id: "usr-aditi", name: "Aditi Rao", role: "sourcing" }, at: "2026-12-14T10:00:00.000Z" };

async function inputs(): Promise<ValuationInputs> {
  const [receipts, pos, materials, lcs, rates, books, styles, movements, journals] = await Promise.all([
    receiptRepo.list(ALL), poRepo.list(ALL), materialRepo.list(ALL), landedCostRepo.list(ALL), fxRepo.list(ALL), bookRepo.list(ALL), styleRepo.list(ALL), ledgerRepo.list(ALL), journalRepo.list(ALL),
  ]);
  return { receipts: receipts.items, pos: pos.items, materials: materials.items, landedCosts: lcs.items, rates: rates.items, books: books.items, styles: styles.items, movements: movements.items, journals: journals.items };
}

beforeEach(() => localStorage.clear());

describe("landed cost seed", () => {
  it("has one posted cost for the SG USD receipt and one draft for the SG EUR receipt, journals pending", async () => {
    const all = (await landedCostRepo.list(ALL)).items;
    expect(all.map((l) => [l.number, l.receiptId, l.status])).toEqual([["LC-000001", "rcp-000014", "posted"], ["LC-000002", "rcp-000012", "draft"]]);
    expect(journalsOf(all[0]!, (await journalRepo.list(ALL)).items)).toEqual([]);
  });
});

describe("cost events", () => {
  it("derives receipt events and landed events from the posted records, in each payer's book", async () => {
    const { events, problems } = costEvents(await inputs());
    expect(problems).toEqual([]);
    const sg = events.filter((e) => e.companyId === "co-sg" && e.skuId === "mat-twl-sage");
    // what left stock comes first in the list; its seq puts it last on its day
    expect(sg.map((e) => e.kind)).toEqual(["issue", "receipt", "landed"]);
    // 400 of the 1,000 m cleared customs to India on 8 Dec
    expect(sg[0]).toMatchObject({ qty: 400, date: "2026-12-08" });
    // 1,000 m at USD 3.80 = USD 3,800 at 1.33 SGD; freight USD 420 at 1.34 on 5 Dec
    expect(sg[1]).toMatchObject({ valueMinor: 505400, qty: 1000 });
    expect(sg[2]).toMatchObject({ valueMinor: 56280 });
    // duty is paid by India, so it lands in the India book
    expect(events.find((e) => e.companyId === "co-in" && e.skuId === "mat-twl-sage")).toMatchObject({ kind: "landed", valueMinor: 2150000 });
  });
});

describe("valuation", () => {
  it("values the SG book and shows GL inventory with the difference", async () => {
    const r = valuation(await inputs(), "co-sg", "2026-12-14");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.patch.currency).toBe("SGD");
    expect(r.patch.glMinor).toBe(0);
    for (const row of r.patch.rows) expect(row.valueMinor).toBeGreaterThanOrEqual(0);
  });

  it("refuses a company without a book", async () => {
    expect(valuation(await inputs(), "co-zz", "2026-12-14").ok).toBe(false);
  });
});

describe("posting", () => {
  it("posts the draft to the SG book and reads it back as posted with its journal", async () => {
    const r = await postLandedCostNow("lc-000002", finance);
    expect(r.ok).toBe(true);
    const lc = await landedCostRepo.get("lc-000002");
    expect(lc?.status).toBe("posted");
    expect((await journalRepo.list(ALL)).items).toHaveLength(1);
    expect(journalsOf(lc!, (await journalRepo.list(ALL)).items)).toHaveLength(1);
  });

  it("posts once when clicked twice", async () => {
    const [a, b] = await Promise.all([postLandedCostNow("lc-000002", finance), postLandedCostNow("lc-000002", finance)]);
    expect([a.ok, b.ok].sort()).toEqual([false, true]);
    expect((await journalRepo.list(ALL)).items).toHaveLength(1);
  });

  it("refuses without money.post and writes nothing", async () => {
    const r = await postLandedCostNow("lc-000002", buyer);
    expect(r.ok).toBe(false);
    expect((await landedCostRepo.get("lc-000002"))?.status).toBe("draft");
    expect((await journalRepo.list(ALL)).items).toHaveLength(0);
  });

  it("a missing rate refuses and writes nothing", async () => {
    await fxRepo.list(ALL).then(async (p) => {
      for (const f of p.items.filter((x) => x.from === "EUR" && x.to === "SGD")) await fxRepo.remove(f.id);
    });
    const r = await postLandedCostNow("lc-000002", finance);
    expect(r).toMatchObject({ ok: false });
    expect((await landedCostRepo.get("lc-000002"))?.status).toBe("draft");
    expect((await journalRepo.list(ALL)).items).toHaveLength(0);
  });

  it("refuses when weights are missing", async () => {
    await landedCostRepo.update("lc-000002", { lineWeights: {} });
    const r = await postLandedCostNow("lc-000002", finance);
    expect(r).toMatchObject({ ok: false, error: "Enter the weight of each line." });
    expect((await journalRepo.list(ALL)).items).toHaveLength(0);
  });
});

describe("screens", () => {
  const as = (id: string) => localStorage.setItem(SESSION_KEY, id);

  it("lists both landed costs and the stock value section", async () => {
    as("usr-farah");
    render(<AppProviders><LandedCostList /></AppProviders>);
    expect(await screen.findByRole("link", { name: "LC-000001" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "LC-000002" })).toBeInTheDocument();
    expect(await screen.findByText(/GL inventory against stock value/)).toBeInTheDocument();
    expect(screen.getByRole("table", { name: /Standard against actual cost per style/ })).toBeInTheDocument();
  });

  it("shows a posted cost read-only with the journals pending", async () => {
    as("usr-farah");
    render(<AppProviders><LandedCostView id="lc-000001" /></AppProviders>);
    expect(await screen.findByText(/Journals pending/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save as draft" })).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("heading", { name: "Allocation by SKU" })).toBeInTheDocument());
  });

  it("lets finance post a draft from its page", async () => {
    as("usr-farah");
    render(<AppProviders><LandedCostView id="lc-000002" /></AppProviders>);
    expect(await screen.findByRole("button", { name: "Post to the books" })).toBeEnabled();
  });
});
