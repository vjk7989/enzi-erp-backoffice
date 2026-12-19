import { describe, expect, it } from "vitest";
import { localToday } from "../dates";
import { ReturnNoteSchema, proposeNotes, recordSupplierCredit, returnTotals, type ReturnNote } from "./return-note";
import type { Actor } from "./requisition";

const sourcing: Actor = { id: "u", name: "Aditi", role: "sourcing" };
const designer: Actor = { id: "d", name: "Dev", role: "designer" };
const ctx = (user = sourcing) => ({ user, at: "2026-12-19T09:00:00.000Z" });

const mk = (o: Partial<ReturnNote> = {}): ReturnNote =>
  ({
    id: "ret-dn-1", number: "DN-000001", type: "debit-note", supplierId: "sup-shree", poId: "po1", reason: "short", currency: "INR", fxRate: 1,
    status: "raised", raisedOn: "2026-12-05", createdAt: "x", updatedAt: "x",
    lines: [{ poLineId: "l1", description: "Twill", qty: 600, uom: "m", rate: 310, taxPct: 5 }],
    history: [{ at: "2026-12-05T00:00:00.000Z", by: "Aditi", text: "raised" }],
    ...o,
  }) as ReturnNote;
const cnr = (o: Partial<ReturnNote> = {}) =>
  mk({ id: "ret-cnr-1", number: "CNR-000001", type: "credit-note-request", supplierId: "sup-packcraft", status: "acknowledged", raisedOn: "2026-11-20", lines: [{ poLineId: "l1", description: "Film", qty: 200, uom: "pcs", rate: 4.2, taxPct: 18 }], ...o });
const input = { ref: "ST-CN-0045", date: "2026-12-19", amount: 195300 };
const err = (r: { ok: boolean }) => (r as unknown as { error: string }).error;

describe("recordSupplierCredit", () => {
  it("credits DN-000001 at the exact amount: acknowledged, history written", () => {
    const r = recordSupplierCredit(mk(), input, [], ctx());
    expect(r).toMatchObject({ ok: true, patch: { status: "acknowledged", supplierCredit: { ref: "ST-CN-0045", date: "2026-12-19", amount: 195300 } } });
    const h = (r as { patch: { history: { text: string }[] } }).patch.history;
    expect(h).toHaveLength(2);
    expect(h[1]!.text).toBe("Aditi recorded the supplier's credit note ST-CN-0045 for ₹1,95,300.00.");
  });
  it("an acknowledged CNR stays acknowledged", () => {
    expect(recordSupplierCredit(cnr(), { ref: "PC-CN-0077", date: "2026-12-19", amount: 991.2 }, [], ctx())).toMatchObject({ ok: true, patch: { status: "acknowledged" } });
  });
  it("refuses in order: role, goods return, settled, already credited, blank ref, duplicate, date, amount", () => {
    expect(err(recordSupplierCredit(mk(), input, [], ctx(designer)))).toBe("You cannot record the supplier's credit note.");
    expect(err(recordSupplierCredit(mk({ type: "goods-return" }), input, [], ctx()))).toBe("A goods return is not settled by a credit note here.");
    expect(err(recordSupplierCredit(mk({ status: "settled" }), input, [], ctx()))).toBe("DN-000001 is settled; nothing is left to credit.");
    const credited = mk({ supplierCredit: { ref: "X-1", date: "2026-12-10", amount: 195300 } });
    expect(err(recordSupplierCredit(credited, input, [], ctx()))).toBe("DN-000001 already has the supplier's credit note X-1.");
    expect(err(recordSupplierCredit(mk(), { ...input, ref: "  " }, [], ctx()))).toBe("Enter the number on the supplier's credit note.");
    const other = mk({ id: "o", supplierCredit: { ref: "ST-CN-0045", date: "2026-12-10", amount: 1 } });
    expect(err(recordSupplierCredit(mk(), { ...input, ref: "st cn 0045", date: "2099-01-01", amount: 1 }, [other], ctx()))).toBe("This supplier credit note number is already recorded.");
    expect(err(recordSupplierCredit(mk(), { ...input, date: "2099-01-01", amount: 1 }, [], ctx()))).toBe("The credit note date cannot be after today.");
    expect(err(recordSupplierCredit(mk(), { ...input, amount: 195000 }, [], ctx()))).toBe(
      "ST-CN-0045 is for ₹1,95,000.00; DN-000001 asks for ₹1,95,300.00. Record it only when the amounts agree.",
    );
  });
  it("the same number from another supplier is allowed; today and a bad date", () => {
    const other = mk({ id: "o", supplierId: "sup-other", supplierCredit: { ref: "ST-CN-0045", date: "2026-12-10", amount: 1 } });
    expect(recordSupplierCredit(mk(), input, [other], ctx()).ok).toBe(true);
    expect(recordSupplierCredit(mk(), { ...input, date: localToday() }, [], ctx()).ok).toBe(true);
    expect(err(recordSupplierCredit(mk(), { ...input, date: "2026-02-30" }, [], ctx()))).toBe("The credit note date cannot be after today.");
  });
  it("amounts compare to the paisa and a euro note formats in euros", () => {
    expect(err(recordSupplierCredit(mk(), { ...input, amount: 195300.01 }, [], ctx()))).toContain("Record it only when the amounts agree.");
    const eur = mk({ currency: "EUR", fxRate: 90.4, lines: [{ description: "x", qty: 200, uom: "m", rate: 31, taxPct: 5 }] });
    expect(err(recordSupplierCredit(eur, { ...input, amount: 1 }, [], ctx()))).toBe("ST-CN-0045 is for €1.00; DN-000001 asks for €6,510.00. Record it only when the amounts agree.");
  });
});

describe("proposeNotes", () => {
  const dn = mk();
  it("Shree ₹1,95,300 proposes DN-000001; PackCraft ₹991.20 proposes CNR-000001", () => {
    expect(returnTotals(dn).total).toBe(195300);
    expect(proposeNotes("sup-shree", "INR", 195300, [dn, cnr()]).map((n) => n.number)).toEqual(["DN-000001"]);
    expect(proposeNotes("sup-packcraft", "INR", 991.2, [dn, cnr()]).map((n) => n.number)).toEqual(["CNR-000001"]);
  });
  it("leaves out settled, credited, goods returns, other currency; equal totals first, then oldest", () => {
    const a = cnr({ id: "a", number: "CNR-A", raisedOn: "2026-10-01", lines: [{ description: "x", qty: 1, uom: "pcs", rate: 5, taxPct: 0 }] });
    const b = cnr({ id: "b", number: "CNR-B", raisedOn: "2026-11-01" });
    const c = cnr({ id: "c", number: "CNR-C", raisedOn: "2026-09-01", status: "settled" });
    const d = cnr({ id: "d", number: "CNR-D", supplierCredit: { ref: "r", date: "2026-12-01", amount: 991.2 } });
    const e = cnr({ id: "e", number: "GRT-E", type: "goods-return" });
    const f = cnr({ id: "f", number: "CNR-F", currency: "USD" });
    const g = cnr({ id: "g", number: "CNR-G", status: "raised", raisedOn: "2026-10-15" });
    expect(proposeNotes("sup-packcraft", "INR", 991.2, [a, b, c, d, e, f, g]).map((n) => n.number)).toEqual(["CNR-G", "CNR-B", "CNR-A"]);
  });
});

describe("ReturnNoteSchema optional fields", () => {
  const { id: _i, ...base } = mk();
  it("parses with and without supplierCredit / appliedTo", () => {
    expect(ReturnNoteSchema.safeParse({ id: "n", ...base }).success).toBe(true);
    const r = ReturnNoteSchema.safeParse({ id: "n", ...base, appliedTo: "inv-1", supplierCredit: { ref: "A", date: "2026-12-19", amount: 5 } });
    expect(r.success).toBe(true);
  });
  it("refuses a blank credit ref or a zero amount", () => {
    expect(ReturnNoteSchema.safeParse({ id: "n", ...base, supplierCredit: { ref: " ", date: "2026-12-19", amount: 5 } }).success).toBe(false);
    expect(ReturnNoteSchema.safeParse({ id: "n", ...base, supplierCredit: { ref: "A", date: "2026-12-19", amount: 0 } }).success).toBe(false);
  });
});
