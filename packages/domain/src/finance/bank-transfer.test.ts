import { describe, expect, it } from "vitest";

import type { BankAccount } from "./bank-account";
import { transferDrafts, type TransferContext, type TransferInput } from "./bank-transfer";
import { STARTER_CHART, type Book, type ChartAccount } from "./books";
import { validateJournal } from "./journal";

const bank = (id: string, companyId: string, ledgerCode: string): BankAccount => ({
  id, createdAt: "2026-11-01", updatedAt: "2026-11-01", name: id, companyId, kind: "bank", ledgerCode, last4: "", startOn: "2026-11-01",
});
const book = (companyId: string, currency: string): Book => ({ companyId, currency, fiscalStartMonth: 4, status: "active", settings: [] }) as unknown as Book;
const chart: ChartAccount[] = [...STARTER_CHART, { code: "1150", name: "Savings", type: "asset", subType: "cash", normal: "debit", status: "active" }];
const ctx: TransferContext = {
  today: "2026-12-24",
  number: "TRF-000001",
  accounts: [bank("in-main", "co-in", "1100"), bank("in-savings", "co-in", "1150"), bank("sg-main", "co-sg", "1100")],
  books: [book("co-in", "INR"), book("co-sg", "SGD")],
  by: "u-finance",
  at: "2026-12-24T10:00:00.000Z",
};
const run = (over: Partial<TransferInput> = {}) => transferDrafts({ date: "2026-12-24", fromId: "in-main", toId: "in-savings", amount: 100.5, ...over }, ctx);

/** [company, key, debit account, credit account, minor units] per draft, each draft checked against the journal rules. */
function posted(over: Partial<TransferInput>) {
  const out = run(over);
  if (!out.ok) throw new Error(out.error);
  return out.drafts.map((d) => {
    expect(validateJournal(d, ctx.books.find((b) => b.companyId === d.companyId)!, chart)).toBeUndefined();
    const [dr, cr] = d.lines;
    expect(cr!.credit).toBe(dr!.debit);
    return [d.companyId, d.source === "manual" ? "" : d.source.key, dr!.account, cr!.account, dr!.debit];
  });
}

describe("transferDrafts (§4)", () => {
  it("posts one journal within a company", () => {
    expect(posted({})).toEqual([["co-in", "bank-transfer:TRF-000001", "1150", "1100", 10050]]);
  });
  it("settles SG to IN through 1250 and 2500", () => {
    expect(posted({ fromId: "sg-main", toId: "in-main", amount: 1000, received: 63500.25 })).toEqual([
      ["co-sg", "bank-transfer:TRF-000001:sg", "1250", "1100", 100000],
      ["co-in", "bank-transfer:TRF-000001:in", "1100", "2500", 6350025],
    ]);
  });
  it("mirrors IN to SG", () => {
    expect(posted({ fromId: "in-savings", toId: "sg-main", amount: 63500, received: 1000 })).toEqual([
      ["co-in", "bank-transfer:TRF-000001:in", "2500", "1150", 6350000],
      ["co-sg", "bank-transfer:TRF-000001:sg", "1100", "1250", 100000],
    ]);
  });
  it("refuses with a sentence", () => {
    const error = (over: Partial<TransferInput>) => {
      const out = run(over);
      return out.ok ? undefined : out.error;
    };
    expect(error({ toId: "in-main" })).toBe("Choose two different accounts.");
    expect(error({ amount: 0 })).toBe("Enter an amount above zero.");
    expect(error({ amount: -1 })).toBe("Enter an amount above zero.");
    expect(error({ amount: 1.005 })).toBe("Use at most 2 decimals.");
    expect(error({ date: "2026-12-25" })).toBe("A transfer cannot be dated after today.");
    expect(error({ toId: "sg-main" })).toBe("Enter the amount received.");
    expect(error({ toId: "sg-main", received: 0 })).toBe("Enter an amount above zero.");
  });
});
