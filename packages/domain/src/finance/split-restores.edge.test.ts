import { describe, expect, it } from "vitest";
import { postCancelledPoints, postCreditNote, postPoints } from "./post-selling";
import { splitRestores } from "./posted-events";

// E38.16 edge tests: whose points an entry is (R3), and the part-point difference on a credit note (R5).
const DAY = "2026-12-05";
const time = (n: number) => `${DAY}T06:0${n}:00.000Z`;
type Who = { ref?: string; who?: string; day?: string };
const restore = (id: string, n: number, { ref = "W-1", who = "c", day = DAY }: Who = {}) => ({ id, createdAt: time(n), at: day, customerId: who, kind: "restore" as const, points: 10, ref });
const credit = (ref: string, n: number, who = "c") => ({ createdAt: time(n), at: DAY, customerId: who, kind: "issue" as const, amount: 90, ref });
const ret = (id: string, creditNoteId?: string, { ref = "W-1", who = "c" }: Who = {}) => ({ id, orderNumber: ref, customerId: who, creditNoteId });
const note = (id: string, n: number, day = DAY) => ({ id, date: day, createdAt: time(n) });
const split = (i: Partial<Parameters<typeof splitRestores>[0]>) => {
  const s = splitRestores({ restores: [], credits: [], cancelledOrders: new Set(["W-1", "W-2"]), returns: [], notes: [], ...i });
  return { byReturn: [...s.byReturn], cancels: s.cancels.map((e) => e.id), unfinished: s.unfinished.map((e) => e.id) };
};

describe("splitRestores", () => {
  it("no rows give nothing", () => {
    expect(split({})).toEqual({ byReturn: [], cancels: [], unfinished: [] });
  });

  it("all times equal, as in sample rows: two equal returns take one entry each and the cancel, first in the list, keeps its own", () => {
    expect(
      split({ restores: [restore("cancel", 0), restore("a", 0), restore("b", 0)], credits: [credit("W-1", 0), credit("r1", 0), credit("r2", 0)], returns: [ret("r1", "n1"), ret("r2", "n2")], notes: [note("n1", 0), note("n2", 0)] }),
    ).toEqual({ byReturn: [["r1", 10], ["r2", 10]], cancels: ["cancel"], unfinished: [] });
  });

  it("does not depend on the order of the rows when the times differ, and changes no input", () => {
    const i = {
      restores: [restore("two", 6), restore("cancel", 4), restore("one", 2)],
      credits: [credit("r2", 5), credit("r1", 1)],
      returns: [ret("r2", "n2"), ret("r1", "n1")],
      notes: [note("n2", 7), note("n1", 3)],
    };
    const before = structuredClone(i);
    expect(split(i)).toEqual({ byReturn: [["r1", 10], ["r2", 10]], cancels: ["cancel"], unfinished: [] });
    expect(i).toEqual(before);
  });

  it("an entry of another order, another customer or another day is not the return's", () => {
    const own = { credits: [credit("r1", 1)], returns: [ret("r1", "n1")], notes: [note("n1", 3)] };
    for (const other of [{ ref: "W-2" }, { who: "d" }, { day: "2026-12-04" }]) {
      expect(split({ ...own, restores: [restore("x", 2, other)] })).toEqual({ byReturn: [], cancels: ["x"], unfinished: [] });
    }
    expect(split({ ...own, restores: [restore("late", 4)] })).toEqual({ byReturn: [], cancels: ["late"], unfinished: [] }); // written after the note
  });

  it("points only, so no credit: the last entry before the note is the return's, the earlier one the cancel's", () => {
    expect(split({ restores: [restore("cancel", 1), restore("mine", 2), restore("later", 4)], returns: [ret("r1", "n1")], notes: [note("n1", 3)] })).toEqual({ byReturn: [["r1", 10]], cancels: ["cancel", "later"], unfinished: [] });
  });

  it("a half-saved till return next to a finished one: only the finished one gets its points", () => {
    const till = { ref: "S-1" };
    expect(
      split({ restores: [restore("half", 2, till), restore("done", 5, till)], credits: [credit("r1", 1), credit("r2", 4)], returns: [ret("r1", undefined, till), ret("r2", "n2", till)], notes: [note("n2", 6)] }),
    ).toEqual({ byReturn: [["r2", 10]], cancels: [], unfinished: ["half"] });
  });

  it("another customer's half-saved return does not hold back a cancel", () => {
    expect(split({ restores: [restore("cancel", 3)], credits: [credit("r9", 2, "d")], returns: [ret("r9", undefined, { ref: "W-2", who: "d" })] })).toEqual({ byReturn: [], cancels: ["cancel"], unfinished: [] });
  });
});

describe("the part-point difference (R5)", () => {
  // Rs 105 with GST: 100 + 2.50 + 2.50. The 6000 line is debit minus credit, in paise.
  const post = (creditIssued: number, points: number, paidWithPoints: boolean) => {
    const out = postCreditNote({ id: "n", number: "CN-1", date: DAY, totals: { taxable: 100, cgst: 2.5, sgst: 2.5, igst: 0, total: 105 } } as never, creditIssued, points, paidWithPoints);
    if ("refusal" in out) return "refused";
    expect(out.draft.lines.reduce((s, l) => s + l.debit - l.credit, 0)).toBe(0);
    return out.draft.lines.filter((l) => l.account === "6000").map((l) => l.debit - l.credit);
  };
  it.each([
    { credited: 95, points: 10, used: true, want: [] },
    { credited: 94.99, points: 10, used: true, want: [-1] },
    { credited: 95.01, points: 10, used: true, want: [1] },
    { credited: 93.99, points: 10, used: true, want: [-101] },
    { credited: 96.01, points: 10, used: true, want: [101] },
    { credited: 93.98, points: 10, used: true, want: "refused" },
    { credited: 96.02, points: 10, used: true, want: "refused" },
    { credited: 105, points: 0, used: false, want: [] },
    { credited: 104.99, points: 0, used: false, want: "refused" },
    { credited: 105.01, points: 0, used: false, want: "refused" },
  ])("$credited and $points points, points used: $used", ({ credited, points, used, want }) => {
    expect(post(credited, points, used)).toEqual(want);
  });
});

it("a cancel's points post Dr 2300 / Cr 2410 in the India book on the entry's day; no other kind does, and postPoints still skips a restore (R1, R2)", () => {
  const entry = { at: DAY, customerId: "c", kind: "restore" as const, points: 50, ref: "W-1" };
  expect(postCancelledPoints(entry)).toMatchObject({ draft: { companyId: "co-in", date: DAY, source: { type: "points", id: "W-1", key: "points:W-1:restore" }, lines: [{ account: "2300", debit: 5000, credit: 0 }, { account: "2410", debit: 0, credit: 5000 }] } });
  expect(postCancelledPoints({ ...entry, points: 0 })).toHaveProperty("refusal");
  for (const kind of ["earn", "redeem", "reverse"] as const) expect(postCancelledPoints({ ...entry, kind })).toHaveProperty("refusal");
  expect(postPoints(entry)).toBeUndefined();
});
