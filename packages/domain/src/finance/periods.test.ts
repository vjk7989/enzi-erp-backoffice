import { describe, expect, it } from "vitest";

import { bookPeriods, type Period } from "./calendar";
import { closeBlockers, closeChecklist, postingRefusal, reopenProblem } from "./periods";

const facts = { today: "2026-12-14", pending: 0, drafts: 0, exceptions: 0, placeholders: 0 };
const mk = () => bookPeriods("co-in", 4, 2026);
const founder = { id: "u0", name: "Boss", role: "founder" } as const;
const close = (p: Period): Period => ({ ...p, status: "closed" });

describe("closeBlockers", () => {
  it("is empty for the first ended period with clean facts", () => {
    const all = mk();
    expect(closeBlockers(all[0], all, facts)).toEqual([]);
  });
  it("names an earlier open period and a period not ended", () => {
    const all = mk();
    const out = closeBlockers(all[9], all, facts);
    expect(out[0]).toContain("co-in-2026-01");
    expect(out.some((s) => s.includes("has not ended"))).toBe(true);
  });
  it("does not treat the last day itself as ended", () => {
    const all = mk();
    expect(closeBlockers(all[0], all, { ...facts, today: "2026-04-30" })).toHaveLength(1);
  });
  it("lists each count above zero", () => {
    const all = mk();
    expect(closeBlockers(all[0], all, { ...facts, pending: 2, drafts: 1, exceptions: 3, placeholders: 1 })).toHaveLength(4);
  });
  it("ignores other companies", () => {
    const all = [...mk(), ...bookPeriods("co-sg", 4, 2026)];
    expect(closeBlockers(all[0], all, facts)).toEqual([]);
  });
});

describe("reopenProblem", () => {
  it("refuses when a later period is closed", () => {
    const all = mk().map((p, i) => (i < 2 ? close(p) : p));
    expect(reopenProblem(all[0], all, "fix", founder)).toContain("co-in-2026-02");
    expect(reopenProblem(all[1], all, "fix", founder)).toBeUndefined();
  });
  it("refuses a blank reason, an open period, a non-founder", () => {
    const all = mk().map((p, i) => (i < 1 ? close(p) : p));
    expect(reopenProblem(all[0], all, " ", founder)).toBeTruthy();
    expect(reopenProblem(all[1], all, "x", founder)).toContain("not closed");
    expect(reopenProblem(all[0], all, "x", { id: "u", name: "F", role: "finance" })).toContain("founder");
  });
});

describe("postingRefusal", () => {
  const all = mk().map((p, i) => (i === 0 ? close(p) : p));
  it("names the closed period", () => {
    expect(postingRefusal(all, "co-in", "2026-04-15")).toContain("co-in-2026-01");
  });
  it("allows an open period", () => {
    expect(postingRefusal(all, "co-in", "2026-05-01")).toBeUndefined();
  });
  it("refuses a date with no period, a bad date, another company", () => {
    expect(postingRefusal(all, "co-in", "2025-01-01")).toContain("No period");
    expect(postingRefusal(all, "co-in", "2026-02-30")).toBeTruthy();
    expect(postingRefusal(all, "co-sg", "2026-05-01")).toContain("No period");
  });
});

describe("closeChecklist bank row (E23 R10)", () => {
  const all = mk();
  const nov = all.find((p) => p.id === "co-in-2026-08")!;
  const rows = (banks?: { name: string; reconciledTo?: string }[]) => closeChecklist(nov, all, { ...facts, openingPosted: true, banks });

  it("is left out when absent, and comes last when given", () => {
    expect(rows().some((r) => r.key === "bank")).toBe(false);
    expect(rows([{ name: "Main", reconciledTo: "2026-11-30" }]).at(-1)).toMatchObject({ key: "bank", done: true, problems: [] });
  });

  it("names each account reconciled to less than the period end", () => {
    const banks = [{ name: "Main", reconciledTo: "2026-11-29" }, { name: "Cash" }, { name: "Later", reconciledTo: "2026-12-31" }];
    expect(rows(banks).at(-1)!.problems).toEqual(["Main is not reconciled to 2026-11-30.", "Cash is not reconciled to 2026-11-30."]);
  });
});
