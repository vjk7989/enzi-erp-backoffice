import { reverseJournal } from "@enzi/domain/finance/journal";
import type { OpeningRow } from "@enzi/domain/finance/opening";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { ledgerRepo } from "../../stock/ledger/data";
import { journalRepo, postJournals } from "../data";
import { postOpening } from "../opening/data";
import { loadPostingData } from "../posting";
import { closeCheck } from "./data";

const AT = "2026-12-14T10:00:00.000Z";
const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: AT };
const row = (account: string, debit = "", credit = ""): OpeningRow => ({ account, debit, credit });
const balanced = [row("1100", "1000"), row("3000", "", "1000")];
const NOV = "co-in-2026-08";

beforeEach(() => localStorage.clear());

const opening = async () => (await closeCheck(NOV)).items.find((i) => i.key === "opening")!;

describe("closeCheck rows", () => {
  it("gives 7 items on the seed with the opening row to do, and a blocker for it", async () => {
    const check = await closeCheck(NOV);
    expect(check.items.map((i) => i.key)).toEqual(["order", "ended", "posted", "drafts", "exceptions", "settings", "opening"]);
    expect(check.items.find((i) => i.key === "opening")).toMatchObject({ label: "Opening balances are posted", done: false, problems: ["The opening balances are not posted yet."] });
    expect(check.blockers).toContain("The opening balances are not posted yet.");
  });

  it("marks opening done after postOpening and to do again once that journal is reversed", async () => {
    expect((await postOpening("co-in", balanced, finance)).ok).toBe(true);
    expect((await opening()).done).toBe(true);
    const first = (await journalRepo.list({ pageSize: 100 })).items.find((j) => j.memo === "Opening balances")!;
    const rev = reverseJournal(first, "2026-11-02", "usr-farah", "typo", [first], AT);
    if (!rev.ok) throw new Error(rev.error);
    expect((await postJournals([rev.patch.journal], finance)).ok).toBe(true);
    expect((await opening()).done).toBe(false);
  });

  it("returns no items for an unknown period", async () => {
    expect((await closeCheck("nope")).items).toEqual([]);
  });

  it("counts an unposted stock adjustment in the posted row", async () => {
    const before = (await closeCheck(NOV)).items.find((i) => i.key === "posted")!;
    const data = await loadPostingData();
    const sale = data.movements.find((m) => m.kind === "sale" && m.refType === "pos-sale" && m.ownerId === "co-in")!;
    const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = sale;
    await ledgerRepo.append([{ ...rest, kind: "adjustment", refType: "adjustment", refId: "adj-close-1", qty: 2, at: "2026-11-20T04:30:00.000Z" }]);
    const after = (await closeCheck(NOV)).items.find((i) => i.key === "posted")!;
    expect(after.done).toBe(false);
    expect(after.problems.length).toBe(1);
    expect(after.problems[0]).toMatch(/source events? (is|are) not posted yet\./);
    expect(before.problems.length).toBeLessThan(Number(after.problems[0]!.split(" ")[0]));
  });
});
