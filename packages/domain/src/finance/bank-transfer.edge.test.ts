import { describe, expect, it } from "vitest";

import type { BankAccount } from "./bank-account";
import { transferDrafts, type TransferContext, type TransferInput } from "./bank-transfer";
import { STARTER_CHART, type Book, type ChartAccount } from "./books";
import { validateJournal, type NewJournal } from "./journal";

const bank = (id: string, companyId: string, ledgerCode: string): BankAccount => ({
  id, createdAt: "2026-11-01", updatedAt: "2026-11-01", name: id, companyId, kind: "bank", ledgerCode, last4: "", startOn: "2026-11-01",
});
const book = (companyId: string, currency: string): Book => ({ companyId, currency, fiscalStartMonth: 4, status: "active", settings: [] });
const chart: ChartAccount[] = [
  ...STARTER_CHART,
  { code: "1150", name: "IN savings", type: "asset", subType: "cash", normal: "debit", status: "active" },
  { code: "1151", name: "SG savings", type: "asset", subType: "cash", normal: "debit", status: "active" },
];
const ctx: TransferContext = {
  today: "2026-12-24",
  number: "TRF-000042",
  accounts: [bank("in-main", "co-in", "1100"), bank("in-sav", "co-in", "1150"), bank("sg-main", "co-sg", "1100"), bank("sg-sav", "co-sg", "1151")],
  books: [book("co-in", "INR"), book("co-sg", "SGD")],
  by: "u-finance",
  at: "2026-12-24T10:00:00.000Z",
};
const run = (over: Partial<TransferInput> = {}) =>
  transferDrafts({ date: "2026-12-24", fromId: "in-main", toId: "in-sav", amount: 100, ...over }, ctx);
const error = (over: Partial<TransferInput>) => {
  const out = run(over);
  return out.ok ? undefined : out.error;
};
/** The drafts, each checked against validateJournal in its own book (AC5) and balanced. */
function drafts(over: Partial<TransferInput>): NewJournal[] {
  const out = run(over);
  if (!out.ok) throw new Error(out.error);
  for (const d of out.drafts) {
    const b = ctx.books.find((x) => x.companyId === d.companyId)!;
    expect(validateJournal(d, b, chart)).toBeUndefined();
    const dr = d.lines.reduce((s, l) => s + l.debit, 0);
    const cr = d.lines.reduce((s, l) => s + l.credit, 0);
    expect(dr).toBe(cr);
    expect(dr).toBeGreaterThan(0);
  }
  return out.drafts;
}
const shape = (d: NewJournal) => ({
  companyId: d.companyId,
  key: d.source === "manual" ? "" : d.source.key,
  lines: d.lines.map((l) => [l.account, l.debit, l.credit]),
});

describe("transferDrafts within a company (AC4)", () => {
  it("posts Dr to / Cr from in minor units, ignoring received", () => {
    const out = drafts({ fromId: "sg-sav", toId: "sg-main", amount: 0.01, received: 999 });
    expect(out.map(shape)).toEqual([
      { companyId: "co-sg", key: "bank-transfer:TRF-000042", lines: [["1100", 1, 0], ["1151", 0, 1]] },
    ]);
  });
  it("is not refused when received is 0 or has 3 decimals", () => {
    expect(run({ received: 0 }).ok).toBe(true);
    expect(run({ received: 1.234 }).ok).toBe(true);
  });
  it("carries source type bank-transfer, id = TRF number, date, by and at", () => {
    const [d] = drafts({ date: "2026-12-01" });
    expect(d!.source).toEqual({ type: "bank-transfer", id: "TRF-000042", key: "bank-transfer:TRF-000042" });
    expect(d).toMatchObject({ date: "2026-12-01", by: "u-finance", at: "2026-12-24T10:00:00.000Z" });
    expect(d!.memo).toContain("TRF-000042");
  });
});

describe("transferDrafts across companies (AC4, R1, §4)", () => {
  it("SG to IN: sender (SG) first, Dr 1250 / Cr SG account sent, then IN Dr IN account / Cr 2500 received", () => {
    const out = drafts({ fromId: "sg-sav", toId: "in-sav", amount: 1000.1, received: 63507.33 });
    expect(out.map(shape)).toEqual([
      { companyId: "co-sg", key: "bank-transfer:TRF-000042:sg", lines: [["1250", 100010, 0], ["1151", 0, 100010]] },
      { companyId: "co-in", key: "bank-transfer:TRF-000042:in", lines: [["1150", 6350733, 0], ["2500", 0, 6350733]] },
    ]);
    for (const d of out) expect(d.source).toMatchObject({ type: "bank-transfer", id: "TRF-000042" });
  });
  it("IN to SG: the mirror, sender (IN) first", () => {
    const out = drafts({ fromId: "in-main", toId: "sg-main", amount: 63500, received: 999.99 });
    expect(out.map(shape)).toEqual([
      { companyId: "co-in", key: "bank-transfer:TRF-000042:in", lines: [["2500", 6350000, 0], ["1100", 0, 6350000]] },
      { companyId: "co-sg", key: "bank-transfer:TRF-000042:sg", lines: [["1100", 99999, 0], ["1250", 0, 99999]] },
    ]);
  });
  it("refuses a missing or zero received amount, and received with 3 decimals", () => {
    expect(error({ toId: "sg-main" })).toBe("Enter the amount received.");
    expect(error({ toId: "sg-main", received: 0 })).toBe("Enter an amount above zero.");
    expect(error({ toId: "sg-main", received: -5 })).toBe("Enter an amount above zero.");
    expect(error({ toId: "sg-main", received: 10.005 })).toBe("Use at most 2 decimals.");
  });
});

describe("transferDrafts refusals (AC4)", () => {
  it("amount: 0.01 accepted, 0.001, 0 and -1 refused", () => {
    expect(run({ amount: 0.01 }).ok).toBe(true);
    expect(error({ amount: 0.001 })).toBe("Use at most 2 decimals.");
    expect(error({ amount: 0 })).toBe("Enter an amount above zero.");
    expect(error({ amount: -1 })).toBe("Enter an amount above zero.");
    expect(error({ amount: Number.NaN })).toBe("Enter an amount above zero.");
  });
  it("accepts float-noisy 2-decimal sums (0.1 + 0.2) as 30 minor units", () => {
    const [d] = drafts({ amount: 0.1 + 0.2 });
    expect(d!.lines[0]!.debit).toBe(30);
  });
  it("date: today accepted, tomorrow refused, a non-date refused", () => {
    expect(run({ date: "2026-12-24" }).ok).toBe(true);
    expect(error({ date: "2026-12-25" })).toBe("A transfer cannot be dated after today.");
    expect(error({ date: "2026-02-30" })).toBe("Choose the date.");
    expect(error({ date: "" })).toBe("Choose the date.");
  });
  it("same account and an unknown account are refused", () => {
    expect(error({ toId: "in-main" })).toBe("Choose two different accounts.");
    expect(error({ toId: "nope" })).toBe("Choose both accounts.");
    expect(error({ fromId: "" })).toBe("Choose both accounts.");
  });
});
