import { reverseJournal, type Journal } from "@enzi/domain/finance/journal";
import type { OpeningRow } from "@enzi/domain/finance/opening";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { journalRepo, periodRepo, postJournals } from "../data";
import { postOpening } from "./data";

const AT = "2026-12-14T10:00:00.000Z";
const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: AT };
const founder: Ctx = { user: { id: "usr-founder", name: "Founder", role: "founder" } as Ctx["user"], at: AT };
const store: Ctx = { user: { id: "usr-store", name: "Store", role: "store" } as Ctx["user"], at: AT };
const row = (account: string, debit = "", credit = ""): OpeningRow => ({ account, debit, credit });
const balanced = [row("1100", "100"), row("3000", "", "100")];
const alreadySentence = (n: string) => `Opening balances are already posted as ${n}. Reverse that journal to enter them again.`;
const NO_DATE = "This book has no open period, so opening balances have no date.";

const journals = async () => (await journalRepo.list({ pageSize: 1000 })).items;
const openings = async (companyId = "co-in") =>
  (await journals()).filter((j) => j.companyId === companyId && j.source !== "manual" && j.source.type === "opening-balance");
const reverse = async (j: Journal) => {
  const rev = reverseJournal(j, "2026-11-02", "usr-farah", "redo", await journals(), AT);
  if (!rev.ok) throw new Error(rev.error);
  const res = await postJournals([rev.patch.journal], finance);
  if (!res.ok) throw new Error(JSON.stringify(res.refusals));
};

beforeEach(() => localStorage.clear());

describe("postOpening once per book (R1.6)", () => {
  it("posts only once when two calls are made at the same time", async () => {
    const [a, b] = await Promise.all([postOpening("co-in", balanced, finance), postOpening("co-in", balanced, finance)]);
    const all = await openings();
    expect(all).toHaveLength(1);
    expect(a).toEqual({ ok: true, number: all[0]!.number });
    expect(b).toEqual({ ok: false, error: alreadySentence(all[0]!.number) });
  });

  it("keeps the queue going after a refused call", async () => {
    const [bad, good] = await Promise.all([postOpening("co-in", [row("1100", "12a")], finance), postOpening("co-in", balanced, finance)]);
    expect(bad).toEqual({ ok: false, error: "1100 Bank: enter an amount like 50000 or 50000.50." });
    expect(good.ok).toBe(true);
    expect(await openings()).toHaveLength(1);
  });

  it("returns the posted number and stamps the journal with the user and time", async () => {
    const res = await postOpening("co-in", balanced, finance);
    const [j] = await openings();
    expect(res).toEqual({ ok: true, number: j!.number });
    expect(j).toMatchObject({ by: "usr-farah", at: AT, date: "2026-11-01", source: { type: "opening-balance", id: "co-in", key: "opening-balance:co-in:1" } });
  });

  it("checks once-per-book before the rows, so bad rows on a posted book get the R1.6 sentence", async () => {
    await postOpening("co-in", balanced, finance);
    const [j] = await openings();
    expect(await postOpening("co-in", [row("4999", "5")], finance)).toEqual({ ok: false, error: alreadySentence(j!.number) });
  });

  it("counts reversed openings: after two reversals the key ends in 3, and the new one blocks again", async () => {
    await postOpening("co-in", balanced, finance);
    await reverse((await openings())[0]!);
    expect((await postOpening("co-in", balanced, finance)).ok).toBe(true);
    const second = (await openings()).find((j) => j.source !== "manual" && j.source.key === "opening-balance:co-in:2");
    expect(second).toBeDefined();
    expect(await postOpening("co-in", balanced, finance)).toEqual({ ok: false, error: alreadySentence(second!.number) });
    await reverse(second!);
    expect((await postOpening("co-in", balanced, finance)).ok).toBe(true);
    const keys = (await openings()).map((j) => (j.source === "manual" ? "" : j.source.key));
    expect(keys).toEqual(expect.arrayContaining(["opening-balance:co-in:1", "opening-balance:co-in:2", "opening-balance:co-in:3"]));
  });

  it("is per book: an India opening does not block Singapore", async () => {
    expect((await postOpening("co-in", balanced, finance)).ok).toBe(true);
    expect((await postOpening("co-sg", balanced, finance)).ok).toBe(true);
    expect(await openings("co-sg")).toHaveLength(1);
  });
});

describe("postOpening refusals (R1.5, R1.7, no date)", () => {
  it("joins several row problems with one space and writes nothing", async () => {
    const res = await postOpening("co-in", [row("2000", "", "1.234"), row("1100", "12a")], finance);
    expect(res).toEqual({
      ok: false,
      error: "1100 Bank: enter an amount like 50000 or 50000.50. 2000 Trade payables: enter an amount like 50000 or 50000.50.",
    });
    expect(await journals()).toHaveLength(0);
  });

  it("uses S$ for the SGD book when it does not balance", async () => {
    expect(await postOpening("co-sg", [row("1100", "1200"), row("3000", "", "200")], finance)).toEqual({
      ok: false,
      error: "Debits S$1,200.00 and credits S$200.00 differ by S$1,000.00. Opening balances must balance.",
    });
    expect(await journals()).toHaveLength(0);
  });

  it("refuses a store user and writes nothing, even when the book is already opened", async () => {
    expect(await postOpening("co-in", balanced, store)).toEqual({ ok: false, error: "Only finance or the founder can post journals." });
    expect(await journals()).toHaveLength(0);
    await postOpening("co-in", balanced, finance);
    expect(await postOpening("co-in", balanced, store)).toEqual({ ok: false, error: "Only finance or the founder can post journals." });
  });

  it("lets the founder post", async () => {
    expect((await postOpening("co-in", balanced, founder)).ok).toBe(true);
  });

  it("gives the no-date sentence when every period is closed, and writes nothing", async () => {
    for (const p of (await periodRepo.list({ pageSize: 1000 })).items) if (p.companyId === "co-in") await periodRepo.update(p.id, { status: "closed" });
    expect(await postOpening("co-in", balanced, finance)).toEqual({ ok: false, error: NO_DATE });
    expect(await journals()).toHaveLength(0);
    expect((await postOpening("co-sg", balanced, finance)).ok).toBe(true);
  });

  it("gives the no-date sentence for a company with no periods", async () => {
    expect(await postOpening("co-nope", balanced, finance)).toEqual({ ok: false, error: NO_DATE });
    expect(await journals()).toHaveLength(0);
  });
});
