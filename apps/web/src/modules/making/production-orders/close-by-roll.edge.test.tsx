// E34.5 edges in the app: a roll shared by two open orders, two owners at one factory, the limit, and the Work in progress figure.
import { fireEvent, render, screen, within } from "@testing-library/react";

import { issueMovements } from "@enzi/domain/procurement/work-order";
import { balances } from "@enzi/domain/stock/ledger";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { poRepo } from "../../buying/purchase-orders/data";
import { ledgerRepo } from "../../stock/ledger/data";
import { writeOff } from "../wip/data";
import { WipPage } from "../wip/wip-page";
import { closeOutOrder, productionOrderRepo } from "./data";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const AT = "2026-12-13T10:00:00.000Z";
const founder = { user: { id: "usr-sujith", name: "Sujith", role: "founder" as const }, at: AT };
const TERRY = "mat-try-charcoal";
const JERSEY = "mat-jer-ember";
const KAVYA = "loc-kavya";
const BHI = "loc-bhiwandi";

const moves = async () => (await ledgerRepo.list({ pageSize: Number.MAX_SAFE_INTEGER })).items;
const opening = (skuId: string, qty: number, lotId: string, locationId = BHI, ownerId = "co-in") =>
  ledgerRepo.append([{ at: AT, skuId, locationId, lotId, state: "ready", ownerId, qty, kind: "opening", by: "t", refId: "t" }]);
/** Issues `qty` of roll R-1 to the factory for this purchase order, on top of the seeded loose issue. */
async function issueRoll(poId: string, materialId: string, qty: number) {
  await opening(materialId, qty, "R-1");
  const po = (await poRepo.get(poId))!;
  const lines = [{ materialId, qty, lotId: "R-1" }];
  await ledgerRepo.append(issueMovements(po, lines, BHI, KAVYA, "t", AT));
  await poRepo.update(po.id, { issues: [{ id: `iss-${poId}`, lines, by: "t", at: AT }, ...(po.issues ?? [])] });
}
/** Quantity per roll ("loose" without one) of one owner at the factory. */
const left = async (skuId: string, ownerId = "co-in") =>
  Object.fromEntries(balances(await moves(), { skuId, locationId: KAVYA, ownerId }).map((b) => [b.lotId ?? "loose", b.qty]));
const done = (r: { ok: true } | { ok: false; error: string }) => expect(r.ok ? "ok" : r.error).toBe("ok");

/** PRD-000003's rows as the screen sends them: fabric from the roll, then loose, and the other materials at their default. */
const rows = (roll: number, loose: number) => [
  { materialId: TERRY, lotId: "R-1", consumed: roll, wasted: 0 },
  { materialId: TERRY, consumed: loose, wasted: 0 },
  { materialId: "mat-els-25", consumed: 0, wasted: 0 },
  { materialId: "mat-drw-cot-140", consumed: 300, wasted: 0 },
  { materialId: "mat-lbl-care", consumed: 0, wasted: 0 },
];

beforeEach(() => {
  localStorage.clear();
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => vi.useRealTimers());

describe("edge: close and write off by roll in the app", () => {
  // Seed at the factory: 470 kg loose, 270 for PRD-000003 and 200 for PRD-000002. R-1 adds 30 and 50.
  const close = async () => done(await closeOutOrder("prd-000003", rows(30, 240), founder));
  const drop = async () => done(await writeOff("prd-000002", { reason: "Dropped", toLocationId: BHI, back: [{ materialId: TERRY, qty: 20 }] }, founder)); // 50 of R-1, 200 loose

  it.each(["close first", "write off first"])("a roll shared by two open orders is never overdrawn: %s", async (which) => {
    await issueRoll("po-in-000225", TERRY, 30);
    await issueRoll("po-in-000223", TERRY, 50);
    expect(await left(TERRY)).toEqual({ "R-1": 80, loose: 470 });
    if (which === "close first") {
      await close();
      expect(await left(TERRY)).toEqual({ "R-1": 50, loose: 230 });
      await drop();
    } else {
      await drop();
      expect(await left(TERRY)).toEqual({ "R-1": 30, loose: 270 });
      await close();
    }
    expect(await left(TERRY)).toEqual({ loose: 30 });
    // the 20 kg came back loose: 1,000 bought, 270 and 200 issued, 20 back
    expect(balances(await moves(), { skuId: TERRY, lotId: "R-1" })).toEqual([]);
    expect(balances(await moves(), { skuId: TERRY, locationId: BHI })).toEqual([expect.objectContaining({ state: "ready", ownerId: "co-in", qty: 550 })]);
    expect((await productionOrderRepo.get("prd-000003"))!.closeOut).toMatchObject({
      pieces: 300,
      rows: rows(30, 240),
    });
  });

  it("another owner's fabric at the same factory is neither counted nor taken, and 0.001 kg too much writes nothing", async () => {
    await issueRoll("po-in-000225", TERRY, 30);
    await opening(TERRY, 25, "R-1", KAVYA, "co-sg");
    const before = (await moves()).length;
    const over = await closeOutOrder("prd-000003", rows(30, 470.001), founder);
    expect(over).toEqual({ ok: false, error: "French terry 280 gsm: 470.001 consumed is more than the 470 at the factory." });
    expect((await moves()).length).toBe(before);
    expect((await productionOrderRepo.get("prd-000003"))!.status).toBe("in-production");
    done(await closeOutOrder("prd-000003", rows(30, 470), founder));
    expect(await left(TERRY)).toEqual({});
    expect(await left(TERRY, "co-sg")).toEqual({ "R-1": 25 });
  });

  it("Work in progress shows this order's roll and loose fabric, not another order's roll", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 19, 12, 0, 0));
    await issueRoll("po-in-000224", JERSEY, 30); // on top of 60 kg loose
    await opening(JERSEY, 40, "R-2", KAVYA); // held at the factory for someone else
    localStorage.setItem(SESSION_KEY, "usr-sujith");
    render(<WipPage />, { wrapper: AppProviders });
    const row = (await screen.findByRole("link", { name: "PRD-000001" })).closest("tr")!;
    expect(within(row).getAllByText("₹1,29,168.00")).toHaveLength(2); // 90 kg at 1,435.20 (336,960.00 / 234.783 kg)
    fireEvent.click(screen.getByRole("button", { name: "Write off PRD-000001" }));
    expect(await screen.findByText("Single jersey 180 gsm at the factory: 90 kg")).toBeInTheDocument();
  });
});
