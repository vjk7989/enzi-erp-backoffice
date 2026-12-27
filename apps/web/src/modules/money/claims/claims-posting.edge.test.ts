/** Edge tests for E33.7: saves at once, and the entry when the money comes. Expected values by hand from the epic, section 4. */
import type { Claim, ClaimInput } from "@enzi/domain/finance/claim";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { fxRepo } from "../../buying/masters";
import { journalRepo } from "../data";
import { loadPostingData, pendingPostings, postNewEvents, type PostingData } from "../posting";
import { claimRepo, closeClaimNow, raiseClaimNow, recoverClaimNow } from "./data";

const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: "2026-12-10T09:00:00.000Z" };
const support: Ctx = { ...finance, user: { id: "usr-neha", name: "Neha", role: "support" } };
const short: ClaimInput = { source: { type: "receipt", id: "r-1" }, companyId: "co-sg", against: "Blue Freight", about: "20 kg short", currency: "EUR", value: 400 };
const parcel: ClaimInput = { source: { type: "parcel", id: "r-1" }, companyId: "co-in", against: "Fast Courier", about: "Parcel lost", currency: "INR", value: 2100 };
const TODAY = "2026-12-10";

const ofClaims = <T extends { source: "manual" | { type: string } }>(rows: readonly T[]) => rows.filter((j) => j.source !== "manual" && j.source.type === "claim-recovery");
const journals = async () => ofClaims((await journalRepo.list({ pageSize: 10_000 })).items);
const claimExceptions = (rows: readonly { sourceType: string }[]) => rows.filter((e) => e.sourceType === "claim-recovery");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-10T09:00:00Z") });
  localStorage.clear();
});
afterEach(() => vi.useRealTimers());

describe("two saves at once (R14, R15)", () => {
  it("two people claiming for one source give one claim; the other is told which one", async () => {
    const [a, b] = await Promise.all([raiseClaimNow(short, finance), raiseClaimNow({ ...short, against: "Other Insurer", value: 90 }, finance)]);
    expect(a.ok).toBe(true);
    expect(b).toEqual({ ok: false, error: expect.stringContaining("CLM-000001") });
    const { items } = await claimRepo.list({});
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ number: "CLM-000001", against: "Blue Freight", value: 400, status: "open" });
  });

  it("a receipt and a parcel with the same id, saved at once, are two claims with two numbers", async () => {
    const both = await Promise.all([raiseClaimNow(short, finance), raiseClaimNow(parcel, support)]);
    expect(both.map((r) => r.ok && r.claim.number)).toEqual(["CLM-000001", "CLM-000002"]);
  });

  it("money and close at once: the first wins, and a recovered claim keeps its money and has no close reason", async () => {
    await raiseClaimNow(short, finance);
    const [money, closed] = await Promise.all([recoverClaimNow("clm-000001", { amount: 350, on: TODAY }, finance), closeClaimNow("clm-000001", "They refused", finance)]);
    expect([money.ok, closed.ok]).toEqual([true, false]);
    const c = await claimRepo.get("clm-000001");
    expect(c).toMatchObject({ status: "recovered", recovered: { amount: 350, on: TODAY } });
    expect(c?.closeReason).toBeUndefined();
  });

  it("a claim that does not exist is refused in words and saves nothing", async () => {
    expect(await recoverClaimNow("clm-999999", { amount: 1, on: TODAY }, finance)).toEqual({ ok: false, error: expect.stringMatching(/could not find/i) });
    expect((await claimRepo.list({})).total).toBe(0);
  });
});

describe("the entry when the money comes (section 4, AC1, AC2)", () => {
  it("example A: EUR 350 at 1.45 is 507.50 in the Singapore book, once, also after two runs at once and a third", async () => {
    await fxRepo.create({ from: "EUR", to: "SGD", date: "2026-12-10", rate: 1.45 });
    await raiseClaimNow(short, finance);
    await recoverClaimNow("clm-000001", { amount: 350, on: TODAY }, finance);
    await Promise.all([postNewEvents(finance), postNewEvents(finance)]);
    await postNewEvents(finance);
    const mine = await journals();
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ companyId: "co-sg", date: TODAY, source: { type: "claim-recovery", id: "clm-000001", key: "claim-recovery:clm-000001" } });
    expect(mine[0]!.lines).toHaveLength(2);
    expect(mine[0]!.lines[0]).toMatchObject({ account: "1100", debit: 50_750, credit: 0, fx: { currency: "EUR", amount: 35_000 } });
    expect(mine[0]!.lines[1]).toMatchObject({ account: "4200", debit: 0, credit: 50_750 });
  });

  it("example B: the courier's 1,800 rupees post in the Indian book without a foreign amount", async () => {
    await raiseClaimNow(parcel, support);
    await recoverClaimNow("clm-000001", { amount: 1800, on: TODAY }, finance);
    await postNewEvents(finance);
    const mine = await journals();
    expect(mine).toHaveLength(1);
    expect(mine[0]!.companyId).toBe("co-in");
    expect(mine[0]!.lines.map((l) => [l.account, l.debit, l.credit, l.fx])).toEqual([
      ["1100", 180_000, 0, undefined],
      ["4200", 0, 180_000, undefined],
    ]);
  });

  it("without a rate it names the pair and the day, posts nothing, and posts once after the rate is added", async () => {
    await raiseClaimNow({ ...short, currency: "CNY" }, finance);
    await recoverClaimNow("clm-000001", { amount: 100, on: TODAY }, finance);
    const run = await postNewEvents(finance);
    const [e, ...more] = claimExceptions(run.exceptions);
    expect(more).toEqual([]);
    expect(e).toMatchObject({ sourceId: "clm-000001", href: "/money/claims", companyId: "co-sg", date: TODAY });
    expect(e).toHaveProperty("reason", expect.stringContaining("Add the CNY→SGD rate for 2026-12-10"));
    expect(await journals()).toHaveLength(0);

    await fxRepo.create({ from: "CNY", to: "SGD", date: "2026-12-10", rate: 0.19 });
    expect(claimExceptions((await postNewEvents(finance)).exceptions)).toEqual([]);
    await postNewEvents(finance);
    const mine = await journals();
    expect(mine).toHaveLength(1);
    expect(mine[0]!.lines[0]!.debit).toBe(1_900);
  });

  it("a claim closed without money posts nothing; the money on the claim raised after it posts once", async () => {
    await raiseClaimNow(short, finance);
    await closeClaimNow("clm-000001", "Wrong carrier", finance);
    expect((await raiseClaimNow({ ...short, currency: "SGD" }, finance)).ok).toBe(true);
    await postNewEvents(finance);
    expect(await journals()).toHaveLength(0);
    await recoverClaimNow("clm-000002", { amount: 0.01, on: TODAY }, finance);
    await postNewEvents(finance);
    expect((await journals()).map((j) => [j.source !== "manual" && j.source.id, j.lines[0]!.debit])).toEqual([["clm-000002", 1]]);
  });

  describe("closed dates", () => {
    const row = (n: number, on: string): Claim => ({
      ...short,
      id: `clm-00000${n}`,
      number: `CLM-00000${n}`,
      createdAt: "2026-11-05T09:00:00.000Z",
      updatedAt: "2026-11-05T09:00:00.000Z",
      currency: "SGD",
      status: "recovered",
      recovered: { amount: 50, on },
      history: [],
    });
    const split = (data: PostingData) => {
      const p = pendingPostings(data);
      return { drafts: ofClaims(p.drafts).map((d) => d.date), exceptions: claimExceptions(p.exceptions) };
    };

    it("a closed November holds the money of 30 November with the reason; 1 December still posts", async () => {
      await postNewEvents(finance); // November has entries, so it is not opening history
      const data = await loadPostingData();
      const periods = data.periods.map((p) => (p.id === "co-sg-2026-08" ? { ...p, status: "closed" as const } : p));
      const out = split({ ...data, periods, claims: [row(1, "2026-11-30"), row(2, "2026-12-01")] });
      expect(out.drafts).toEqual(["2026-12-01"]);
      expect(out.exceptions).toHaveLength(1);
      expect(out.exceptions[0]).toMatchObject({ sourceId: "clm-000001", href: "/money/claims", reason: "co-sg-2026-08 is closed; nothing can be posted on 2026-11-30." });
    });

    it("the Money lock covers claims up to and including its date; the Buying lock does not", async () => {
      const data = await loadPostingData();
      const claims = [row(1, "2026-11-30"), row(2, "2026-12-01")];
      const lock = (module: "money" | "buying") => [{ companyId: "co-sg", module, through: "2026-11-30", history: [] }];
      const money = split({ ...data, claims, locks: lock("money") });
      expect(money.drafts).toEqual(["2026-12-01"]);
      expect(money.exceptions).toHaveLength(1);
      expect(money.exceptions[0]).toHaveProperty("reason", expect.stringContaining("Money is locked to 2026-11-30"));
      const buying = split({ ...data, claims, locks: lock("buying") });
      expect([...buying.drafts].sort()).toEqual(["2026-11-30", "2026-12-01"]);
      expect(buying.exceptions).toEqual([]);
    });
  });
});
