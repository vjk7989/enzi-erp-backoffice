import { describe, expect, it } from "vitest";
import type { PurchaseOrder } from "../procurement/purchase-order";
import type { ReturnNote } from "../procurement/return-note";
import type { Book } from "./books";
import type { RateRow } from "./money";
import { appliedCreditMinor, isOpenCredit, openCredits, type PayableNote } from "./payables";
import { postDebitNote, type PostResult } from "./post-buying";

// E13.2 edge tests (R3 posting, ADR-178, AC3, AC5): credited CNR posts like a DN, the DN path is unchanged, open credits.

const book = (companyId: string, currency: string): Book => ({ companyId, currency, fiscalStartMonth: 4, status: "active", settings: [] });
const books = [book("co-sg", "SGD"), book("co-in", "INR")];
const rates: RateRow[] = [{ from: "SGD", to: "INR", date: "2026-12-01", rate: 62 }, { from: "INR", to: "SGD", date: "2026-12-01", rate: 1 / 62 }];
const env = { rates, books };
const poIn = { id: "po-in", number: "PO-IN-1", companyId: "co-in", currency: "INR" } as PurchaseOrder;
const poSg = { id: "po-sg", number: "PO-SG-1", companyId: "co-sg", currency: "INR" } as PurchaseOrder;
const note = (o: Partial<ReturnNote> = {}): ReturnNote =>
  ({
    id: "n1", number: "CNR-000001", type: "credit-note-request", supplierId: "sup-packcraft", poId: "po-in", currency: "INR", fxRate: 1, status: "acknowledged",
    lines: [{ poLineId: "l1", description: "Film", qty: 200, uom: "pcs", rate: 4.2, taxPct: 18 }], ...o,
  }) as ReturnNote;
const credit = { ref: "PC-CN-0077", date: "2026-12-19", amount: 991.2 };
const run = (n: ReturnNote, po = poIn, date = "2026-12-19"): PostResult => postDebitNote({ ...env, note: n, po, date, garmentIds: new Set() });
const CNR_REFUSAL = { refusal: "A credit note request does not post; the supplier's credit note does." };

describe("postDebitNote on credit note requests (AC3)", () => {
  it("an uncredited CNR is refused whether acknowledged or settled", () => {
    expect(run(note())).toEqual(CNR_REFUSAL);
    expect(run(note({ status: "settled" }))).toEqual(CNR_REFUSAL);
  });
  it("a raised uncredited CNR still gives the CNR sentence first", () => {
    expect(run(note({ status: "raised" }))).toEqual(CNR_REFUSAL);
  });
  it("a credited CNR posts the same lines as the same note as a DN, on the given date, balanced", () => {
    const c = run(note({ supplierCredit: credit }));
    const d = run(note({ type: "debit-note" }));
    if ("refusal" in c || "refusal" in d) throw new Error("refused");
    expect(c.drafts.map((x) => x.lines)).toEqual(d.drafts.map((x) => x.lines));
    expect(c.drafts.map((x) => x.source.key)).toEqual(["debit-note:n1:in", "debit-note:n1:sg"]);
    for (const x of c.drafts) {
      expect(x.date).toBe("2026-12-19");
      expect(x.lines.reduce((s, l) => s + l.debit, 0)).toBe(x.lines.reduce((s, l) => s + l.credit, 0));
    }
  });
  it("a credited settled CNR still posts (the runner sends acknowledged and settled notes)", () => {
    expect("drafts" in run(note({ supplierCredit: credit, status: "settled" }))).toBe(true);
  });
  it("a credited CNR on a Singapore PO posts one SG draft: Dr 2000, Cr 5100 / 1400", () => {
    const r = run(note({ supplierCredit: credit }), poSg);
    if ("refusal" in r) throw new Error(r.refusal);
    expect(r.drafts).toHaveLength(1);
    expect(r.drafts[0]!.companyId).toBe("co-sg");
    expect(r.drafts[0]!.lines.map((l) => l.account)).toEqual(["2000", "5100", "1400"]);
  });
});

describe("the DN path is byte-for-byte the same (ADR-178)", () => {
  const dn = note({ id: "dn1", number: "DN-000001", type: "debit-note", supplierId: "sup-shree", lines: [{ poLineId: "l1", description: "Twill", qty: 600, uom: "m", rate: 310, taxPct: 5 }] });
  it("a DN with supplierCredit and appliedTo posts exactly what the plain DN posts (IN and SG POs)", () => {
    const extra = { supplierCredit: { ref: "ST-CN-0045", date: "2026-12-18", amount: 195300 }, appliedTo: "inv-5" };
    for (const po of [poIn, poSg]) expect(JSON.stringify(run({ ...dn, ...extra }, po))).toBe(JSON.stringify(run(dn, po)));
  });
  it("a raised DN is still refused with the not-acknowledged sentence", () => {
    expect(run({ ...dn, status: "raised" })).toEqual({ refusal: "The note is not acknowledged yet." });
  });
});

const pn = (o: Partial<PayableNote>): PayableNote => ({ id: "n", number: "N", supplierId: "s", type: "debit-note", status: "acknowledged", raisedOn: "2026-12-01", currency: "INR", totalMinor: 100, ...o });

describe("isOpenCredit for every type and status (R3, AC5)", () => {
  const rows: [PayableNote["type"], PayableNote["status"], boolean | undefined, boolean][] = [
    ["debit-note", "raised", undefined, false],
    ["debit-note", "acknowledged", undefined, true],
    ["debit-note", "settled", undefined, false],
    ["credit-note-request", "raised", true, false],
    ["credit-note-request", "acknowledged", undefined, false],
    ["credit-note-request", "acknowledged", false, false],
    ["credit-note-request", "acknowledged", true, true],
    ["credit-note-request", "settled", true, false],
    ["goods-return", "acknowledged", true, false],
    ["advance", "acknowledged", undefined, true],
    ["advance", "settled", undefined, false],
  ];
  it.each(rows)("%s %s credited=%s -> %s", (type, status, credited, want) => {
    expect(isOpenCredit(pn({ type, status, credited }))).toBe(want);
  });
});

describe("openCredits and appliedCreditMinor", () => {
  it("leaves out applied credits, uncredited CNRs and credits held by a live run; keeps an open advance", () => {
    const notes = [
      pn({ id: "dn" }),
      pn({ id: "dn-applied", appliedTo: "inv1" }),
      pn({ id: "cnr", type: "credit-note-request" }),
      pn({ id: "cnr-ok", type: "credit-note-request", credited: true }),
      pn({ id: "adv", type: "advance" }),
      pn({ id: "adv-applied", type: "advance", appliedTo: "inv2" }),
      pn({ id: "in-run" }),
    ];
    const runs = [{ id: "r1", status: "draft", items: [{ creditNoteIds: ["in-run"] }] }] as unknown as Parameters<typeof openCredits>[1];
    expect(openCredits(notes, runs).map((n) => n.id)).toEqual(["dn", "cnr-ok", "adv"]);
    expect(openCredits([], [])).toEqual([]);
  });
  it("sums several credits applied to one invoice in minor units, and nothing for an unknown invoice", () => {
    const notes = [pn({ id: "a", appliedTo: "inv1", totalMinor: 19530000 }), pn({ id: "b", type: "advance", appliedTo: "inv1", totalMinor: 99120 }), pn({ id: "c", appliedTo: "inv2", totalMinor: 1 }), pn({ id: "d", totalMinor: 5 })];
    expect(appliedCreditMinor("inv1", notes)).toBe(19629120);
    expect(appliedCreditMinor("inv-x", notes)).toBe(0);
    expect(appliedCreditMinor("inv1", [])).toBe(0);
  });
});
