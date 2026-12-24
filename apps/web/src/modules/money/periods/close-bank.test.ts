import type { Ctx } from "@enzi/domain/procurement/requisition";

import { bankRepo } from "../bank/data";
import { lineRepo } from "../bank/lines";
import { reconRepo } from "../bank/reconcile";
import { closeCheck, closePeriod } from "./data";

const AT = "2026-12-14T10:00:00.000Z";
const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: AT };
const NOV = "co-in-2026-08";
const SENTENCE = "India main account is not reconciled to 2026-11-30.";

beforeEach(() => localStorage.clear());

const line = (accountId: string) =>
  lineRepo.create({ accountId, importId: "imp-1", line: 2, date: "2026-11-10", description: "Fee", amountMinor: -100 });
const reconcile = (endDate: string) =>
  reconRepo.create({ accountId: "bank-in-main", endDate, closingMinor: 0, status: "finished", finishedBy: "usr-farah", finishedAt: AT });
const bank = async () => (await closeCheck(NOV)).items.find((i) => i.key === "bank");

describe("closeCheck bank row", () => {
  it("is absent without an imported statement, and ignores the other company's", async () => {
    expect(await bank()).toBeUndefined();
    await line("bank-sg-main");
    expect(await bank()).toBeUndefined();
  });

  it("skips an account opened after the month, and counts it from its start month", async () => {
    await bankRepo.createWithId("bank-new", { name: "New account", companyId: "co-in", kind: "bank", ledgerCode: "1150", last4: "", startOn: "2026-12-01" });
    await line("bank-new");
    expect(await bank()).toBeUndefined();
    const dec = (await closeCheck("co-in-2026-09")).items.find((i) => i.key === "bank");
    expect(dec?.problems).toEqual(["New account is not reconciled to 2026-12-31."]);
  });

  it("comes last, blocks the close, and is done only when reconciled to the period end", async () => {
    await line("bank-in-main");
    expect((await closeCheck(NOV)).items.at(-1)).toMatchObject({ key: "bank", label: "Bank accounts are reconciled", done: false, problems: [SENTENCE] });
    const res = await closePeriod(NOV, finance);
    expect(res.ok ? "" : res.error).toContain(SENTENCE);
    await reconcile("2026-11-29");
    expect((await bank())?.done).toBe(false);
    await reconcile("2026-11-30");
    expect((await bank())?.done).toBe(true);
  });
});
