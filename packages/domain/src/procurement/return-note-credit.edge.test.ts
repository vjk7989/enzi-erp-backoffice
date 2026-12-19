import { describe, expect, it } from "vitest";
import { localToday } from "../dates";
import { ReturnNoteSchema, proposeNotes, recordSupplierCredit, type ReturnNote } from "./return-note";
import type { Actor } from "./requisition";

// E13.2 edge tests (R3, ADR-178, AC1, AC2, AC6): refusal order, paisa boundaries, dates against localToday(), refKey duplicates.

const sourcing: Actor = { id: "u-s", name: "Buyer One", role: "sourcing" };
const finance: Actor = { id: "u-f", name: "Finance One", role: "finance" };
const auditor: Actor = { id: "u-a", name: "Auditor One", role: "auditor" };
const ctx = (user = sourcing) => ({ user, at: "2026-12-19T09:00:00.000Z" });

const mk = (o: Partial<ReturnNote> = {}): ReturnNote =>
  ({
    id: "ret-dn-1", number: "DN-000001", type: "debit-note", supplierId: "sup-shree", poId: "po1", reason: "short", currency: "INR", fxRate: 1,
    status: "raised", raisedOn: "2026-12-05", createdAt: "x", updatedAt: "x",
    lines: [{ poLineId: "l1", description: "Twill", qty: 600, uom: "m", rate: 310, taxPct: 5 }],
    history: [{ at: "2026-12-05T00:00:00.000Z", by: "Buyer One", text: "raised" }],
    ...o,
  }) as ReturnNote;
const cnr = (o: Partial<ReturnNote> = {}) =>
  mk({ id: "ret-cnr-1", number: "CNR-000001", type: "credit-note-request", supplierId: "sup-packcraft", status: "acknowledged", raisedOn: "2026-11-20", lines: [{ poLineId: "l1", description: "Film", qty: 200, uom: "pcs", rate: 4.2, taxPct: 18 }], ...o });
const good = { ref: "ST-CN-0045", date: "2026-12-19", amount: 195300 };
const cnrGood = { ref: "PC-CN-0077", date: "2026-12-19", amount: 991.2 };
const err = (r: { ok: boolean }) => (r.ok ? "ok" : (r as unknown as { error: string }).error);
const tomorrow = () => {
  const t = new Date();
  t.setDate(t.getDate() + 1);
  return localToday(t);
};
const S = {
  role: "You cannot record the supplier's credit note.",
  grt: "A goods return is not settled by a credit note here.",
  settled: "DN-000001 is settled; nothing is left to credit.",
  credited: "DN-000001 already has the supplier's credit note X-1.",
  blank: "Enter the number on the supplier's credit note.",
  dup: "This supplier credit note number is already recorded.",
  date: "The credit note date cannot be after today.",
};

describe("R3 refusal order: each check wins over every later one", () => {
  const dupOther = mk({ id: "o", supplierCredit: { ref: "st cn 0045", date: "2026-12-01", amount: 1 } });
  const allBad = { ref: "ST-CN-0045", date: tomorrow(), amount: 1 };
  it("role beats goods return, settled and credited", () => {
    expect(err(recordSupplierCredit(mk({ type: "goods-return", status: "settled" }), allBad, [dupOther], ctx(auditor)))).toBe(S.role);
  });
  it("goods return beats settled and credited", () => {
    expect(err(recordSupplierCredit(mk({ type: "goods-return", status: "settled", supplierCredit: { ref: "X-1", date: "2026-12-01", amount: 1 } }), allBad, [], ctx()))).toBe(S.grt);
  });
  it("settled beats already credited (a settled credited CNR says settled)", () => {
    const n = mk({ status: "settled", supplierCredit: { ref: "X-1", date: "2026-12-01", amount: 195300 } });
    expect(err(recordSupplierCredit(n, allBad, [], ctx()))).toBe(S.settled);
  });
  it("already credited beats a blank ref; blank beats duplicate; duplicate beats a future date; future date beats a wrong amount", () => {
    expect(err(recordSupplierCredit(mk({ supplierCredit: { ref: "X-1", date: "2026-12-01", amount: 195300 } }), { ...allBad, ref: "" }, [], ctx()))).toBe(S.credited);
    expect(err(recordSupplierCredit(mk(), { ...allBad, ref: "   " }, [dupOther], ctx()))).toBe(S.blank);
    expect(err(recordSupplierCredit(mk(), allBad, [dupOther], ctx()))).toBe(S.dup);
    expect(err(recordSupplierCredit(mk(), allBad, [], ctx()))).toBe(S.date);
  });
});

describe("R3 role: return.settle", () => {
  it("finance may record; an auditor may not", () => {
    expect(recordSupplierCredit(mk(), good, [], ctx(finance)).ok).toBe(true);
    expect(err(recordSupplierCredit(mk(), good, [], ctx(auditor)))).toBe(S.role);
  });
});

describe("R3 amount to the paisa (both sides of the limit)", () => {
  it("CNR-000001 ₹991.20: one paisa under and over are refused, the exact amount is accepted", () => {
    expect(err(recordSupplierCredit(cnr(), { ...cnrGood, amount: 991.19 }, [], ctx()))).toBe(
      "PC-CN-0077 is for ₹991.19; CNR-000001 asks for ₹991.20. Record it only when the amounts agree.",
    );
    expect(err(recordSupplierCredit(cnr(), { ...cnrGood, amount: 991.21 }, [], ctx()))).toContain("Record it only when the amounts agree.");
    expect(recordSupplierCredit(cnr(), cnrGood, [], ctx()).ok).toBe(true);
  });
  it("a zero amount is refused with the amount sentence", () => {
    expect(err(recordSupplierCredit(cnr(), { ...cnrGood, amount: 0 }, [], ctx()))).toContain("asks for ₹991.20");
  });
});

describe("R3 dates against localToday()", () => {
  it("today is accepted, tomorrow is refused", () => {
    expect(recordSupplierCredit(mk(), { ...good, date: localToday() }, [], ctx()).ok).toBe(true);
    expect(err(recordSupplierCredit(mk(), { ...good, date: tomorrow() }, [], ctx()))).toBe(S.date);
  });
  it("an empty date and a malformed date are refused", () => {
    expect(err(recordSupplierCredit(mk(), { ...good, date: "" }, [], ctx()))).toBe(S.date);
    expect(err(recordSupplierCredit(mk(), { ...good, date: "19/12/2026" }, [], ctx()))).toBe(S.date);
  });
});

describe("R3 duplicate supplier credit note number (refKey)", () => {
  it("refKey folds case, spaces, slash, dot, dash and underscore for the same supplier", () => {
    for (const ref of ["st/cn.0045", "ST_CN_0045", "st cn-0045"]) {
      const other = mk({ id: "o", supplierCredit: { ref, date: "2026-12-01", amount: 1 } });
      expect(err(recordSupplierCredit(mk(), good, [other], ctx()))).toBe(S.dup);
    }
  });
  it("the same number from another supplier, or a different number from this supplier, is allowed", () => {
    const otherSupplier = mk({ id: "o", supplierId: "sup-other", supplierCredit: { ref: "ST-CN-0045", date: "2026-12-01", amount: 1 } });
    const otherRef = mk({ id: "p", supplierCredit: { ref: "ST-CN-0046", date: "2026-12-01", amount: 1 } });
    expect(recordSupplierCredit(mk(), good, [otherSupplier, otherRef], ctx()).ok).toBe(true);
  });
  it("this note's own row in allNotes does not count as a duplicate", () => {
    expect(recordSupplierCredit(mk(), good, [mk()], ctx()).ok).toBe(true);
  });
});

describe("R3 effect", () => {
  it("raised DN becomes acknowledged; the ref is stored trimmed; the original note is not changed", () => {
    const note = mk();
    const r = recordSupplierCredit(note, { ...good, ref: "  ST-CN-0045  " }, [], ctx());
    expect(r).toMatchObject({ ok: true, patch: { status: "acknowledged", supplierCredit: { ref: "ST-CN-0045", date: "2026-12-19", amount: 195300 } } });
    const h = (r as { patch: { history: { text: string }[] } }).patch.history;
    expect(h.at(-1)!.text).toBe("Buyer One recorded the supplier's credit note ST-CN-0045 for ₹1,95,300.00.");
    expect(note.status).toBe("raised");
    expect(note.history).toHaveLength(1);
    expect(note.supplierCredit).toBeUndefined();
  });
});

describe("proposeNotes (AC2)", () => {
  it("nothing matching gives []", () => {
    expect(proposeNotes("sup-none", "INR", 1, [mk(), cnr()])).toEqual([]);
    expect(proposeNotes("sup-shree", "INR", 1, [])).toEqual([]);
  });
  it("filters by supplier and currency; non-equal totals still come, after the equal ones", () => {
    const eq = cnr({ id: "eq", number: "CNR-EQ", raisedOn: "2026-12-10" });
    const older = cnr({ id: "old", number: "CNR-OLD", raisedOn: "2026-09-01", lines: [{ description: "x", qty: 1, uom: "pcs", rate: 7, taxPct: 0 }] });
    const otherSup = cnr({ id: "os", number: "CNR-OS", supplierId: "sup-shree" });
    expect(proposeNotes("sup-packcraft", "INR", 991.2, [older, eq, otherSup]).map((n) => n.number)).toEqual(["CNR-EQ", "CNR-OLD"]);
  });
  it("among several equal totals the oldest raisedOn comes first", () => {
    const a = cnr({ id: "a", number: "CNR-A", raisedOn: "2026-12-01" });
    const b = cnr({ id: "b", number: "CNR-B", raisedOn: "2026-10-01" });
    expect(proposeNotes("sup-packcraft", "INR", 991.2, [a, b]).map((n) => n.number)).toEqual(["CNR-B", "CNR-A"]);
  });
});

describe("ReturnNoteSchema: supplierCredit and appliedTo are optional (AC6)", () => {
  const { id: _i, ...base } = mk();
  it("an old stored note with neither field parses and gains no keys", () => {
    const r = ReturnNoteSchema.safeParse({ id: "n", ...base });
    expect(r.success).toBe(true);
    if (r.success) {
      expect("supplierCredit" in r.data).toBe(false);
      expect("appliedTo" in r.data).toBe(false);
    }
  });
  it("appliedTo alone parses; a negative amount or a non-ISO date on supplierCredit is refused", () => {
    expect(ReturnNoteSchema.safeParse({ id: "n", ...base, appliedTo: "inv-1" }).success).toBe(true);
    expect(ReturnNoteSchema.safeParse({ id: "n", ...base, supplierCredit: { ref: "A", date: "2026-12-19", amount: -1 } }).success).toBe(false);
    expect(ReturnNoteSchema.safeParse({ id: "n", ...base, supplierCredit: { ref: "A", date: "19-12-2026", amount: 1 } }).success).toBe(false);
  });
});
