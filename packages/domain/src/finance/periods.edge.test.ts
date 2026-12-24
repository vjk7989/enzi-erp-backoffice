import { describe, expect, it } from "vitest";

import { bookPeriods } from "./calendar";
import { closeBlockers, closeChecklist, type CloseFacts } from "./periods";

// E23.11 edges (R10): the close-checklist row "Bank accounts are reconciled", from the diff and the AC only.
const IN = bookPeriods("co-in", 4, 2026);
const SG = bookPeriods("co-sg", 4, 2026);
const IN_NOV = IN.find((p) => p.id === "co-in-2026-08")!; // ends 2026-11-30
const SG_NOV = SG.find((p) => p.id === "co-sg-2026-08")!;
const facts: CloseFacts = { today: "2026-12-22", pending: 0, drafts: 0, exceptions: 0, placeholders: 0 };
const BASE = ["order", "ended", "posted", "drafts", "exceptions", "settings"];
const LABEL = "Bank accounts are reconciled";
const list = (over: Partial<CloseFacts>, period = IN_NOV, all = IN) => closeChecklist(period, all, { ...facts, ...over });
const bankRow = (banks: CloseFacts["banks"]) => list({ openingPosted: true, banks }).find((i) => i.key === "bank");

describe("AC1 the bank row comes last", () => {
  it("India: after the opening row", () => {
    expect(list({ openingPosted: true, banks: [{ name: "Main", reconciledTo: "2026-11-30" }] }).map((i) => i.key)).toEqual([...BASE, "opening", "bank"]);
  });

  it("Singapore: after the revaluation and opening rows, and its sentence blocks last", () => {
    const over = { revaluationProblems: ["Not yet."], openingPosted: false, banks: [{ name: "SG main" }] };
    expect(list(over, SG_NOV, SG).map((i) => i.key)).toEqual([...BASE, "revaluation", "opening", "bank"]);
    expect(list(over, SG_NOV, SG).at(-1)).toEqual({ key: "bank", label: LABEL, done: false, problems: ["SG main is not reconciled to 2026-11-30."] });
    expect(closeBlockers(SG_NOV, SG, { ...facts, ...over }).at(-1)).toBe("SG main is not reconciled to 2026-11-30.");
  });
});

describe("AC2 absent and empty facts", () => {
  it("absent or undefined leaves the row out; the other rows are unchanged", () => {
    expect(list({ openingPosted: true }).map((i) => i.key)).toEqual([...BASE, "opening"]);
    expect(list({ openingPosted: true, banks: undefined }).map((i) => i.key)).toEqual([...BASE, "opening"]);
  });

  it("an empty list (present) gives a Done row that blocks nothing", () => {
    expect(bankRow([])).toEqual({ key: "bank", label: LABEL, done: true, problems: [] });
    const without = closeBlockers(IN_NOV, IN, { ...facts, openingPosted: true });
    expect(closeBlockers(IN_NOV, IN, { ...facts, openingPosted: true, banks: [] })).toEqual(without);
  });
});

describe("AC1/AC4 which accounts are listed", () => {
  it("two accounts with one reconciled list only the other", () => {
    const row = bankRow([{ name: "Main", reconciledTo: "2026-11-30" }, { name: "Payroll", reconciledTo: "2026-10-31" }]);
    expect(row).toMatchObject({ done: false, problems: ["Payroll is not reconciled to 2026-11-30."] });
  });

  it("reconciled to exactly the period end is done; one day earlier is not", () => {
    expect(bankRow([{ name: "Main", reconciledTo: "2026-11-30" }])!.done).toBe(true);
    expect(bankRow([{ name: "Main", reconciledTo: "2026-11-29" }])!.problems).toEqual(["Main is not reconciled to 2026-11-30."]);
  });

  it("reconciled to a later month (and the day after the end) is done", () => {
    expect(bankRow([{ name: "Main", reconciledTo: "2026-12-01" }])!.done).toBe(true);
    expect(bankRow([{ name: "Main", reconciledTo: "2027-01-31" }])!.done).toBe(true);
  });

  it("never reconciled is listed, in the given order", () => {
    expect(bankRow([{ name: "B" }, { name: "A", reconciledTo: "2026-11-01" }])!.problems).toEqual([
      "B is not reconciled to 2026-11-30.",
      "A is not reconciled to 2026-11-30.",
    ]);
  });
});
