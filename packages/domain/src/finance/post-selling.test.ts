import { describe, expect, it } from "vitest";

import type { Order } from "../sales/order";
import type { CreditNote, TaxInvoice } from "../sales/invoice";
import type { Sale } from "../sales/pos-sale";
import type { TillSession } from "../sales/till";
import type { Book } from "./books";
import { validateJournal } from "./journal";
import { tagStore } from "./statements";
import {
  postCreditIssueWithoutNote,
  postCreditNote,
  postDeposit,
  postPoints,
  postPosInvoice,
  postSettlementRow,
  postTillClose,
  postWebInvoice,
  postWebPayment,
  type Posting,
} from "./post-selling";

const book: Book = { companyId: "co-in", currency: "INR", fiscalStartMonth: 4, status: "active", settings: [] };
const draftOf = (p: Posting | undefined) => {
  if (!p || !("draft" in p)) throw new Error(`expected a draft, got ${JSON.stringify(p)}`);
  expect(validateJournal(p.draft, book)).toBeUndefined();
  return p.draft;
};
const refusal = (p: Posting | undefined) => (p && "refusal" in p ? p.refusal : undefined);
const amounts = (d: { lines: { account: string; debit: number; credit: number }[] }) => d.lines.map((l) => `${l.account}:${(l.debit || -l.credit) / 100}`);

const line = { description: "Kurta", hsn: "6104", qty: 1, taxable: 1000, rate: 18, cgst: 90, sgst: 90, igst: 0, total: 1180 };
const inv = (over: Partial<TaxInvoice> = {}): TaxInvoice => ({
  id: "inv-1",
  number: "IN/2627/0001",
  date: "2026-11-05",
  supplierGstin: "27AAAAA0000A1Z5",
  supplierAddress: "x",
  recipient: { name: "A", address: "x" },
  placeOfSupply: { name: "Maharashtra", stateCode: "27" },
  lines: [line],
  totals: { taxable: 1000, cgst: 90, sgst: 90, igst: 0, total: 1180 },
  ...over,
});
const sale = (over: Partial<Sale> = {}): Sale => ({
  id: "s1",
  number: "S1",
  storeId: "st",
  sessionId: "ses",
  at: "2026-11-05T10:00:00Z",
  lines: [],
  tenders: [
    { method: "cash", amount: 700 },
    { method: "card", amount: 300 },
    { method: "upi", amount: 100 },
    { method: "store-credit", amount: 50 },
    { method: "points", amount: 50 },
  ],
  changeGiven: 20,
  ...over,
});

describe("postPosInvoice", () => {
  it("maps tenders, cash net of change", () => {
    const d = draftOf(postPosInvoice(inv(), sale()));
    expect(amounts(d)).toEqual(["1120:680", "1130:400", "2400:50", "2410:50", "4000:-1000", "2200:-90", "2210:-90"]);
    expect(d.source).toEqual({ type: "pos-invoice", id: "inv-1", key: "pos-invoice:inv-1" });
    expect(d.companyId).toBe("co-in");
  });
  it("refuses tenders that miss the total", () => {
    expect(refusal(postPosInvoice(inv(), sale({ changeGiven: 0 })))).toMatch(/not the invoice total/);
  });
});

describe("web", () => {
  const order = {
    id: "o1",
    number: "ENZ-100001",
    payment: { method: "upi", gatewayRef: "DEMO-PAY-1", paidAt: "2026-11-02T09:00:00Z", amount: 1000, storeCredit: 100, points: 80 },
  } as unknown as Order;
  it("payment goes to clearing, credit and points against advances", () => {
    const d = draftOf(postWebPayment(order));
    expect(amounts(d)).toEqual(["1140:1000", "2400:100", "2410:80", "2300:-1180"]);
    expect(d.date).toBe("2026-11-02");
  });
  it("invoice clears the advance", () => {
    expect(amounts(draftOf(postWebInvoice(inv())))).toEqual(["2300:1180", "4010:-1000", "2200:-90", "2210:-90"]);
  });
  it("credit issue without note", () => {
    const d = draftOf(postCreditIssueWithoutNote({ at: "2026-11-06", customerId: "c", kind: "issue", amount: 500, ref: "CAN-1" }));
    expect(amounts(d)).toEqual(["2300:500", "2400:-500"]);
    expect(refusal(postCreditIssueWithoutNote({ at: "2026-11-06", customerId: "c", kind: "spend", amount: 5, ref: "x" }))).toMatch(/only an issue/);
  });
  it("goodwill is an expense, not the advance", () => {
    const d = draftOf(postCreditIssueWithoutNote({ at: "2026-12-26", customerId: "c", kind: "issue", amount: 500, ref: "GW-000001", goodwill: { reason: "Late", by: "Asha" } }));
    expect(amounts(d)).toEqual(["6010:500", "2400:-500"]);
  });
});

describe("postCreditNote", () => {
  const note = { ...inv({ id: "cn-1", number: "CN/1" }), originalInvoiceNumber: "IN/1", originalInvoiceDate: "2026-11-01" } as CreditNote;
  it("balances credit and restored points", () => {
    expect(amounts(draftOf(postCreditNote(note, 1100, 80)))).toEqual(["4050:1000", "2200:90", "2210:90", "2400:-1100", "2410:-80"]);
  });
  it("refuses a mismatch", () => {
    expect(refusal(postCreditNote(note, 1000, 0))).toMatch(/does not balance/);
  });
});

describe("postPoints", () => {
  const e = (kind: "earn" | "redeem" | "reverse" | "restore") => ({ at: "2026-11-05", customerId: "c", kind, points: 12, ref: "s1" });
  it("earn and reverse mirror each other", () => {
    expect(amounts(draftOf(postPoints(e("earn"))))).toEqual(["6000:12", "2410:-12"]);
    expect(amounts(draftOf(postPoints(e("reverse"))))).toEqual(["2410:12", "6000:-12"]);
  });
  it("redeem and restore give no draft", () => {
    expect(postPoints(e("redeem"))).toBeUndefined();
    expect(postPoints(e("restore"))).toBeUndefined();
  });
});

describe("till and deposit", () => {
  const zero = { cash: 0, card: 0, upi: 0, "store-credit": 0, points: 0 };
  const ses = (counted: Partial<typeof zero>, expected: Partial<typeof zero>): TillSession => ({
    id: "ses",
    storeId: "st",
    openedAt: "2026-11-05T08:00:00Z",
    openedBy: "u",
    float: 2000,
    status: "closed",
    closedAt: "2026-11-05T20:00:00Z",
    closedBy: "u",
    counted: { ...zero, ...counted },
    expected: { ...zero, ...expected },
  });
  it("short cash debits 6200", () => {
    expect(amounts(draftOf(postTillClose(ses({ cash: 5990, card: 300 }, { cash: 6000, card: 300 }))))).toEqual(["1110:3990", "6200:10", "1120:-4000"]);
  });
  it("over cash credits 6200", () => {
    expect(amounts(draftOf(postTillClose(ses({ cash: 6010 }, { cash: 6000 }))))).toEqual(["1110:4010", "1120:-4000", "6200:-10"]);
  });
  it("card difference goes against 1130", () => {
    expect(amounts(draftOf(postTillClose(ses({ cash: 6000, card: 290 }, { cash: 6000, card: 300 }))))).toEqual(["1110:4000", "6200:10", "1120:-4000", "1130:-10"]);
  });
  it("zero difference has no 6200", () => {
    const d = draftOf(postTillClose(ses({ cash: 6000 }, { cash: 6000 })));
    expect(amounts(d)).toEqual(["1110:4000", "1120:-4000"]);
  });
  const moves = (...list: [("expense" | "to-bank" | "change" | "expense-returned"), number][]) => list.map(([reason, amount]) => ({ at: "t", by: "A", reason, amount, note: "n" }));
  it("posts the worked example with its movements", () => {
    // float 2000: sales 12600, change in 1000, courier 350, to bank 8000; expected 7250, counted 7240
    const s = { ...ses({ cash: 7240 }, { cash: 7250 }), cashMoves: moves(["change", 1000], ["expense", 350], ["to-bank", 8000]) };
    const d = draftOf(postTillClose(s));
    expect(amounts(d)).toEqual(["1110:12240", "6210:350", "6200:10", "1120:-12600"]);
    expect(tagStore(d, "st").lines.find((l) => l.account === "6210")?.locationId).toBe("st");
  });
  it("credits 1110 when more change was brought in than is left", () => {
    const s = { ...ses({ cash: 2200 }, { cash: 2200 }), cashMoves: moves(["change", 1000], ["expense", 800]) };
    expect(amounts(draftOf(postTillClose(s)))).toEqual(["6210:800", "1110:-800"]);
  });
  it("posts a session with movements when the count is below the float", () => {
    // float 2000: sales 1000, 1000 to the bank, counted 1990: 10 of the deposit tops the float up
    const s = { ...ses({ cash: 1990 }, { cash: 2000 }), cashMoves: moves(["to-bank", 1000]) };
    expect(amounts(draftOf(postTillClose(s)))).toEqual(["1110:990", "6200:10", "1120:-1000"]);
  });
  it("posts a shortage with a negative bank figure", () => {
    // change in 500, counted 2400 against 2500
    const s = { ...ses({ cash: 2400 }, { cash: 2500 }), cashMoves: moves(["change", 500]) };
    expect(amounts(draftOf(postTillClose(s)))).toEqual(["6200:100", "1110:-100"]);
  });
  it("refuses a count below the float without movements", () => {
    expect(refusal(postTillClose(ses({ cash: 1990 }, { cash: 2000 })))).toMatch(/below the float/);
  });
  it("float-only session has nothing to post", () => {
    expect(postTillClose(ses({ cash: 2000 }, { cash: 2000 }))).toBeUndefined();
  });
  it("open session is refused", () => {
    expect(refusal(postTillClose({ ...ses({}, {}), counted: undefined }))).toMatch(/not closed/);
    expect(refusal(postTillClose({ ...ses({ cash: 6000 }, { cash: 6000 }), status: "open" }))).toMatch(/not closed/);
  });
  it("deposit", () => {
    expect(amounts(draftOf(postDeposit({ id: "DEP-1", storeId: "st", amount: 4000, on: "2026-11-06" })))).toEqual(["1100:4000", "1110:-4000"]);
  });
});

describe("postSettlementRow", () => {
  const row = { ref: "DEMO-PAY-1", gross: 1000, fee: 20, feeGst: 3.6, net: 976.4, payoutOn: "2026-11-08" };
  it("splits gross into net, fee and fee GST", () => {
    expect(amounts(draftOf(postSettlementRow(row, "1140")))).toEqual(["1100:976.4", "6100:20", "1400:3.6", "1140:-1000"]);
  });
  it("refuses a mismatch", () => {
    expect(refusal(postSettlementRow({ ...row, net: 976 }, "1130"))).toMatch(/not the gross/);
  });
});

describe("local dates", () => {
  it("a payment at 20:00 UTC posts on the next IST day", () => {
    const tz = process.env.TZ;
    process.env.TZ = "Asia/Kolkata";
    try {
      const o = { id: "o2", number: "ENZ-100002", payment: { method: "upi", gatewayRef: "DEMO-PAY-2", paidAt: "2026-12-13T20:00:00Z", amount: 100, storeCredit: 0, points: 0 } } as unknown as Order;
      expect(draftOf(postWebPayment(o)).date).toBe("2026-12-14");
    } finally {
      if (tz === undefined) delete process.env.TZ;
      else process.env.TZ = tz;
    }
  });
});
