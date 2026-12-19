import { reverseJournal } from "@enzi/domain/finance/journal";
import type { OpeningRow } from "@enzi/domain/finance/opening";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { journalRepo, periodRepo, postJournals } from "../data";
import { postOpening } from "./data";

const AT = "2026-12-14T10:00:00.000Z";
const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: AT };
const store: Ctx = { user: { id: "usr-store", name: "Store", role: "store" } as Ctx["user"], at: AT };
const row = (account: string, debit = "", credit = ""): OpeningRow => ({ account, debit, credit });
const balanced = [row("1100", "100"), row("3000", "", "100")];

beforeEach(() => localStorage.clear());

describe("postOpening", () => {
  it("posts one journal dated on go-live, then refuses a second with the journal number", async () => {
    const res = await postOpening("co-in", balanced, finance);
    expect(res.ok).toBe(true);
    const journals = (await journalRepo.list({ pageSize: 100 })).items;
    expect(journals).toHaveLength(1);
    expect(journals[0]).toMatchObject({ date: "2026-11-01", memo: "Opening balances", companyId: "co-in" });
    expect(journals[0]!.lines).toHaveLength(2);
    const again = await postOpening("co-in", balanced, finance);
    expect(again).toEqual({
      ok: false,
      error: `Opening balances are already posted as ${journals[0]!.number}. Reverse that journal to enter them again.`,
    });
  });

  it("opens again after a reversal, with n = 2 in the source key", async () => {
    await postOpening("co-in", balanced, finance);
    const first = (await journalRepo.list({ pageSize: 100 })).items[0]!;
    const rev = reverseJournal(first, "2026-11-02", "usr-farah", "typo", [first], AT);
    if (!rev.ok) throw new Error(rev.error);
    expect((await postJournals([rev.patch.journal], finance)).ok).toBe(true);
    expect((await postOpening("co-in", balanced, finance)).ok).toBe(true);
    const keys = (await journalRepo.list({ pageSize: 100 })).items.map((j) => (j.source === "manual" ? "manual" : j.source.key));
    expect(keys).toContain("opening-balance:co-in:2");
  });

  it("turns domain problems into one sentence and writes nothing", async () => {
    const res = await postOpening("co-in", [row("1100", "100")], finance);
    expect(res).toEqual({ ok: false, error: "Debits \u20b9100.00 and credits \u20b90.00 differ by \u20b9100.00. Opening balances must balance." });
    expect((await journalRepo.list({})).items).toHaveLength(0);
  });

  it("refuses a user who cannot post", async () => {
    expect(await postOpening("co-in", balanced, store)).toEqual({ ok: false, error: "Only finance or the founder can post journals." });
  });

  it("says there is no date when every period of the book is closed", async () => {
    for (const p of (await periodRepo.list({ pageSize: 100 })).items) if (p.companyId === "co-in") await periodRepo.update(p.id, { status: "closed" });
    expect(await postOpening("co-in", balanced, finance)).toEqual({ ok: false, error: "This book has no open period, so opening balances have no date." });
  });
});
