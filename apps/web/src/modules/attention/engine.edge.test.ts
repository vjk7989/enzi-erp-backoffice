import type { AttentionItem } from "@enzi/domain/activity";
import { contractAttention, type Contract } from "@enzi/domain/procurement/contract";
import type { PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import type { Requisition } from "@enzi/domain/procurement/requisition";
import { canRaiseReturn } from "@enzi/domain/procurement/return-note";
import type { Rfq } from "@enzi/domain/procurement/quote-request";
import type { Sample } from "@enzi/domain/procurement/sample";
import { afterEach, describe, expect, it, vi } from "vitest";

import { addDays, buildAttention, deadlineText, itemsFor, type Attention, type AttentionData, type Person } from "./engine";

const TODAY = "2026-12-10"; // a Thursday
const founder: Person = { id: "u-f", name: "Sujith", role: "founder" };
const aditi: Person = { id: "u-a", name: "Aditi Rao", role: "sourcing" };
const kabir: Person = { id: "u-k", name: "Kabir Menon", role: "designer" };
const meera: Person = { id: "u-m", name: "Meera Iyer", role: "qc" };
const farah: Person = { id: "u-fa", name: "Farah Khan", role: "finance" };
const rajesh: Person = { id: "u-r", name: "Rajesh Patil", role: "warehouse" };
const users = [founder, aditi, kabir, meera, farah, rajesh];

type Line = PurchaseOrder["lines"][number];
const po = (over: Partial<PurchaseOrder> & { line?: Partial<Line> } = {}): PurchaseOrder => {
  const { line, ...rest } = over;
  return {
    id: "po1",
    createdAt: "t",
    updatedAt: "t",
    number: "PO-IN-000001",
    status: "confirmed",
    companyId: "co-in",
    supplierId: "s1",
    deliverToId: "l1",
    currency: "INR",
    fxRate: 1,
    paymentTerms: "",
    purpose: "Pace Tee",
    ownerId: aditi.id,
    orderDate: "2026-11-01",
    lines: [{ id: "l1", materialId: "m1", qty: 1200, uom: "m", rate: 312, taxPct: 5, tolerancePct: 5, dueDate: "2026-12-20", receivedQty: 0, invoicedQty: 0, ...line }],
    charges: { freight: 0, insurance: 0, duty: 0, other: 0 },
    notes: "",
    history: [],
    ...rest,
  } as PurchaseOrder;
};

const data = (over: Partial<AttentionData> = {}): AttentionData => ({
  pos: [],
  rfqs: [],
  samples: [],
  requisitions: [],
  contractItems: [],
  users,
  supplierName: () => "Shree Textiles",
  materialName: () => "Core jersey",
  ...over,
});

const sample = (over: Partial<Sample> = {}): Sample =>
  ({ id: "s1", createdAt: "t", updatedAt: "t", number: "SMP-000001", materialId: "m1", supplierId: "s1", round: 1, requestedAt: "2026-12-01", status: "received", approvals: {}, history: [{ at: "2026-12-08T10:00:00.000Z", by: "A", text: "x" }], ...over }) as Sample;

const rfq = (over: Partial<Rfq> = {}): Rfq =>
  ({ id: "q1", number: "RFQ-1", title: "Terry", status: "quotes-in", supplierIds: ["a", "b"], quotes: [{}], dueDate: "2026-12-12", ...over }) as unknown as Rfq;

const req = (over: Partial<Requisition> = {}): Requisition =>
  ({ id: "r1", number: "REQ-1", reason: "Jersey", status: "submitted", requestedBy: kabir.id, lines: [{}], neededBy: "2027-01-05", history: [{ at: "2026-12-09T09:00:00Z", by: "K", text: "x" }], ...over }) as unknown as Requisition;

const contract = (over: Partial<Contract> = {}): Contract => ({
  id: "c1",
  createdAt: "t",
  updatedAt: "t",
  title: "Jersey supply",
  supplierId: "s1",
  ownerId: aditi.id,
  startDate: "2026-01-01",
  endDate: "2026-12-31",
  ...over,
});
const contractItem = (c: Contract, today = TODAY) => contractAttention(c, "Shree Textiles", today);

/** One of every kind of item, for checks that must hold across all of them. */
const everything = (): AttentionData =>
  data({
    pos: [
      po({ id: "short", status: "partly-received", line: { receivedQty: 1080 } }),
      po({ id: "over", status: "received", line: { receivedQty: 1300 } }),
      po({ id: "late", line: { dueDate: "2026-12-01" } }),
    ],
    rfqs: [rfq()],
    samples: [sample(), sample({ id: "s2", status: "designer-approved" })],
    requisitions: [req()],
    contractItems: [contractItem(contract())!],
  });

afterEach(() => vi.useRealTimers());

describe("buildAttention: empty and ownership (discovery §11.2: owner and deadline)", () => {
  it("empty data gives no items for every role, and itemsFor of nothing is nothing", () => {
    for (const u of users) {
      const items = buildAttention(data(), u, TODAY);
      expect(items).toEqual([]);
      expect(itemsFor(items, u)).toEqual([]);
    }
  });

  it("no users at all does not crash", () => {
    expect(() => buildAttention(data({ users: [], samples: [sample()], requisitions: [req()], rfqs: [rfq()] }), aditi, TODAY)).not.toThrow();
  });

  it("every item names an owner who is a real user, a dueAt and a deadline sentence", () => {
    const items = buildAttention(everything(), founder, TODAY);
    expect(items.length).toBe(8);
    const ids = new Set(users.map((u) => u.id));
    for (const i of items) {
      expect(ids.has(i.ownerId), `${i.id} owner ${i.ownerId}`).toBe(true);
      expect(i.dueAt).toMatch(/^\d{4}-\d{2}-\d{2}/);
      expect(i.deadline).toMatch(/^(Decide by \d\d:\d\d today|Overdue since \d{1,2} \w{3}|Due .+)$/);
    }
  });

  it("an owner missing from the record (not a known user) falls back to the role owner", () => {
    const [i] = buildAttention(data({ pos: [po({ ownerId: "usr-who-left", line: { dueDate: "2026-12-01" } })] }), founder, TODAY);
    expect(i.ownerId).toBe(aditi.id);
  });

  it("a contract item whose owner is not a known user falls back to the role owner", () => {
    const c = contractItem(contract({ ownerId: "usr-who-left" }))!;
    const [i] = buildAttention(data({ contractItems: [c] }), founder, TODAY);
    expect(i.ownerId).toBe(aditi.id);
  });

  it("role-owned items go to the first user with that role", () => {
    const items = buildAttention(everything(), founder, TODAY);
    expect(items.find((i) => i.id === "rfq-q1")!.ownerId).toBe(aditi.id);
    expect(items.find((i) => i.id === "req-r1")!.ownerId).toBe(aditi.id);
    expect(items.find((i) => i.id === "sample-s1-designer")!.ownerId).toBe(kabir.id);
    expect(items.find((i) => i.id === "sample-s2-founder")!.ownerId).toBe(founder.id);
  });
});

describe("itemsFor: who sees what", () => {
  const all = buildAttention(everything(), founder, TODAY);

  it("the founder sees every item, including ones owned by others", () => {
    expect(itemsFor(all, founder)).toEqual(all);
    expect(itemsFor(all, founder).some((i) => i.ownerId !== founder.id)).toBe(true);
  });

  it("every other user sees exactly their own, and the union is everything", () => {
    const others = users.filter((u) => u.role !== "founder");
    for (const u of others) expect(itemsFor(all, u).every((i) => i.ownerId === u.id)).toBe(true);
    const seen = [founder, ...others].flatMap((u) => itemsFor(all, { ...u, role: u.role === "founder" ? "sourcing" : u.role }));
    expect(new Set(seen.map((i) => i.id))).toEqual(new Set(all.map((i) => i.id)));
  });

  it("users with no items see none", () => {
    expect(itemsFor(all, meera)).toEqual([]);
    expect(itemsFor(all, farah)).toEqual([]);
    expect(itemsFor(all, rajesh)).toEqual([]);
  });

  it("matching is by id, not by name or role", () => {
    expect(itemsFor(all, { id: "someone-else", role: "sourcing" })).toEqual([]);
  });
});

describe("buildAttention: sort by deadline, then severity, ties", () => {
  it("date-only and timestamp deadlines sort chronologically", () => {
    const items = buildAttention(
      data({
        pos: [po({ id: "short", status: "partly-received", line: { receivedQty: 10, dueDate: "2026-12-20" } })], // today 18:00
        rfqs: [rfq({ id: "today", dueDate: TODAY }), rfq({ id: "tomorrow", dueDate: "2026-12-11" }), rfq({ id: "yday", dueDate: "2026-12-09" })],
      }),
      aditi,
      TODAY,
    );
    expect(items.map((i) => i.recordId)).toEqual(["yday", "today", "short", "tomorrow"]);
  });

  it("same deadline: critical before warning before info", () => {
    const due = "2026-12-01";
    const c = { id: "contract-x", kind: "contract-expiring", title: "T", detail: "D", recordHref: "/buying/contracts/view?id=x", ownerId: aditi.id, dueAt: due, severity: "info" } as AttentionItem;
    const items = buildAttention(
      data({
        pos: [po({ id: "crit", line: { dueDate: due } })], // 9 days late: critical
        rfqs: [rfq({ id: "warn", dueDate: due })], // overdue quotes: warning
        contractItems: [c],
      }),
      aditi,
      TODAY,
    );
    expect(items.map((i) => i.severity)).toEqual(["critical", "warning", "info"]);
  });

  it("full ties (same deadline and severity) are broken the same way whatever the input order", () => {
    const a = rfq({ id: "a", dueDate: "2026-12-12" });
    const b = rfq({ id: "b", dueDate: "2026-12-12" });
    const c = rfq({ id: "c", dueDate: "2026-12-12" });
    const one = buildAttention(data({ rfqs: [a, b, c] }), aditi, TODAY).map((i) => i.id);
    const two = buildAttention(data({ rfqs: [c, a, b] }), aditi, TODAY).map((i) => i.id);
    expect(one).toEqual(two);
    expect(one).toEqual(["rfq-a", "rfq-b", "rfq-c"]);
  });

  it("invoice items join the same sort", () => {
    const inv = { ...buildAttention(data({ rfqs: [rfq({ id: "inv", dueDate: "2026-11-01" })] }), aditi, TODAY)[0], id: "inv-1", kind: "invoice-difference" } as Attention;
    const items = buildAttention(data({ rfqs: [rfq({ dueDate: "2026-12-05" })], invoiceItems: [inv] }), aditi, TODAY);
    expect(items[0].id).toBe("inv-1");
  });
});

describe("samples: awaiting the designer vs the founder", () => {
  const d = data({ samples: [sample({ id: "d" }), sample({ id: "f", status: "designer-approved" })] });
  const runs = (u: Person, id: string) => buildAttention(d, u, TODAY).find((i) => i.recordId === id)!.actions.filter((a) => a.run);

  it("a sample awaiting the designer is not actionable for the founder", () => {
    expect(runs(founder, "d")).toEqual([]);
    expect(itemsFor(buildAttention(d, founder, TODAY), founder).map((i) => i.recordId)).toContain("d");
  });

  it("a sample awaiting the founder is not actionable for the designer", () => {
    expect(runs(kabir, "f")).toEqual([]);
    expect(itemsFor(buildAttention(d, kabir, TODAY), kabir).map((i) => i.recordId)).toEqual(["d"]);
  });

  it("each slot's own role gets the approve action, named for the slot", () => {
    expect(runs(kabir, "d")).toEqual([expect.objectContaining({ run: "approve-sample", label: "Approve as designer" })]);
    expect(runs(founder, "f")).toEqual([expect.objectContaining({ run: "approve-sample", label: "Approve as founder" })]);
  });

  it("requested, approved and rejected samples give no item", () => {
    const quiet = data({ samples: ["requested", "approved", "rejected"].map((status, n) => sample({ id: `x${n}`, status: status as Sample["status"] })) });
    expect(buildAttention(quiet, founder, TODAY)).toEqual([]);
  });

  it("a sample with no history is due three days from today", () => {
    const [i] = buildAttention(data({ samples: [sample({ history: [] })] }), kabir, TODAY);
    expect(i.dueAt).toBe("2026-12-13");
  });
});

describe("contracts: renewed or not expiring gives no item", () => {
  const items = (c: Contract) => {
    const a = contractItem(c);
    return buildAttention(data({ contractItems: a ? [a] : [] }), aditi, TODAY);
  };

  it("renewed, even if ended, gives no item", () => {
    expect(items(contract({ endDate: "2026-11-30", renewedToId: "c2" }))).toEqual([]);
    expect(items(contract({ endDate: "2026-12-20", renewedToId: "c2" }))).toEqual([]);
  });

  it("61 days left gives no item; 60 days left gives one (boundary)", () => {
    expect(items(contract({ endDate: addDays(TODAY, 61) }))).toEqual([]);
    expect(items(contract({ endDate: addDays(TODAY, 60) }))).toHaveLength(1);
  });

  it("ended yesterday and not renewed is still an item, overdue", () => {
    const [i] = items(contract({ endDate: "2026-12-09" }));
    expect(i).toMatchObject({ severity: "critical", deadline: "Overdue since 9 Dec", recordId: "c1" });
  });
});

describe("purchase orders: cancelled or closed give no item", () => {
  const states = [
    { line: { dueDate: "2026-01-01" } },
    { line: { receivedQty: 10 } },
    { line: { receivedQty: 5000 } },
  ];
  it.each(["cancelled", "closed", "draft"] as const)("%s orders give no item whether late, short or over", (status) => {
    for (const s of states) expect(buildAttention(data({ pos: [po({ status, ...s })] }), founder, TODAY)).toEqual([]);
  });

  it("due today is not late; due yesterday is 1 day late (singular)", () => {
    expect(buildAttention(data({ pos: [po({ line: { dueDate: TODAY } })] }), aditi, TODAY)).toEqual([]);
    const [i] = buildAttention(data({ pos: [po({ line: { dueDate: "2026-12-09" } })] }), aditi, TODAY);
    expect(i.title).toMatch(/is 1 day late$/);
  });

  it("6 days late is a warning; 7 days late turns critical", () => {
    expect(buildAttention(data({ pos: [po({ line: { dueDate: "2026-12-04" } })] }), aditi, TODAY)[0].severity).toBe("warning");
    expect(buildAttention(data({ pos: [po({ line: { dueDate: "2026-12-03" } })] }), aditi, TODAY)[0].severity).toBe("critical");
  });

  it("a fully received line that was due earlier does not set the late date", () => {
    const p = po({ line: {} });
    p.lines = [
      { ...p.lines[0], id: "a", dueDate: "2026-11-01", receivedQty: 1200 },
      { ...p.lines[0], id: "b", dueDate: "2026-12-08", receivedQty: 0 },
    ];
    const [i] = buildAttention(data({ pos: [p] }), aditi, TODAY);
    expect(i.dueAt).toBe("2026-12-08");
  });
});

describe("actions are filtered by permission", () => {
  const short = po({ status: "partly-received", line: { receivedQty: 1080 } });
  const late = po({ id: "late", line: { dueDate: "2026-12-01" } });
  const runsOf = (d: AttentionData, u: Person) => buildAttention(d, u, TODAY).flatMap((i) => i.actions.map((a) => a.run).filter(Boolean));

  it("short delivery: only sourcing and founder may accept it; asking for a credit note is a link, not a run", () => {
    for (const u of [founder, aditi]) expect(runsOf(data({ pos: [short] }), u)).toEqual(["accept-short"]);
    for (const u of [kabir, meera, farah, rajesh]) expect(runsOf(data({ pos: [short] }), u)).toEqual([]);
    for (const u of users) for (const i of buildAttention(data({ pos: [short] }), u, TODAY)) expect(i.actions.map((a) => a.run)).not.toContain("credit-note");
  });

  it("short delivery: the credit note link to the returns form is offered exactly to users who can raise notes", () => {
    const link = "/buying/returns/new?po=po1&kind=short";
    for (const u of users) {
      const [i] = buildAttention(data({ pos: [short] }), u, TODAY);
      const credit = i.actions.filter((a) => a.href === link);
      if (canRaiseReturn(u)) {
        expect(credit, u.role).toEqual([expect.objectContaining({ label: "Ask Shree Textiles for a credit note", variant: "primary" })]);
        expect(credit[0].run, u.role).toBeUndefined();
      } else {
        expect(credit, u.role).toEqual([]);
      }
    }
  });

  it("short delivery: qc and design never get the credit note link", () => {
    for (const u of [kabir, meera]) expect(buildAttention(data({ pos: [short] }), u, TODAY)[0].actions.map((a) => a.href)).not.toContain("/buying/returns/new?po=po1&kind=short");
  });

  it("the warehouse may record a delivery; qc, finance and design may not", () => {
    const hrefs = (u: Person) => buildAttention(data({ pos: [late] }), u, TODAY)[0].actions.map((a) => a.href);
    expect(hrefs(rajesh)).toContain("/buying/receipts/new?po=late");
    for (const u of [kabir, meera, farah]) expect(hrefs(u)).not.toContain("/buying/receipts/new?po=late");
  });

  it("only buyers may approve a requisition from the card", () => {
    for (const u of [kabir, meera, farah, rajesh]) expect(runsOf(data({ requisitions: [req()] }), u)).toEqual([]);
    expect(runsOf(data({ requisitions: [req()] }), aditi)).toEqual(["approve-requisition"]);
  });

  it("every card a user sees as theirs has at least one action and exactly one primary", () => {
    for (const u of users) {
      for (const i of itemsFor(buildAttention(everything(), u, TODAY), u)) {
        expect(i.actions.length, `${u.role} ${i.id}`).toBeGreaterThan(0);
        expect(i.actions.filter((a) => a.variant === "primary"), `${u.role} ${i.id}`).toHaveLength(1);
      }
    }
  });

  it("no action is labelled Submit, OK or Confirm (design-system §6.2)", () => {
    for (const u of users) for (const i of buildAttention(everything(), u, TODAY)) for (const a of i.actions) expect(a.label).not.toMatch(/^(Submit|OK|Confirm)$/i);
  });
});

describe("deadlineText", () => {
  it("today: a timestamp reads 'Decide by HH:MM today'; a date reads 'Due today'", () => {
    expect(deadlineText(`${TODAY}T18:00:00`, TODAY)).toBe("Decide by 18:00 today");
    expect(deadlineText(TODAY, TODAY)).toBe("Due today");
  });

  it("local midnight is 00:00 today, and 23:59 is still today", () => {
    expect(deadlineText(`${TODAY}T00:00:00`, TODAY)).toBe("Decide by 00:00 today");
    expect(deadlineText(`${TODAY}T23:59:00`, TODAY)).toBe("Decide by 23:59 today");
  });

  it("past: yesterday's date or timestamp is overdue", () => {
    expect(deadlineText("2026-12-09", TODAY)).toBe("Overdue since 9 Dec");
    expect(deadlineText("2026-12-09T18:00:00", TODAY)).toBe("Overdue since 9 Dec");
  });

  it("later this week: +1 to +6 days read as a weekday; +7 reads as a date", () => {
    expect(deadlineText("2026-12-11", TODAY)).toBe("Due Friday");
    expect(deadlineText("2026-12-16", TODAY)).toBe("Due Wednesday");
    expect(deadlineText("2026-12-17", TODAY)).toBe("Due 17 Dec");
  });

  it("a later-day timestamp reads as a day, not 'Decide by'", () => {
    expect(deadlineText("2026-12-11T18:00:00", TODAY)).toBe("Due Friday");
  });

  it("across a month boundary", () => {
    expect(deadlineText("2026-12-01", "2026-11-30")).toBe("Due Tuesday");
    expect(deadlineText("2026-11-30", "2026-12-01")).toBe("Overdue since 30 Nov");
    expect(deadlineText("2026-12-07", "2026-11-30")).toBe("Due 7 Dec");
  });

  it("across a year boundary", () => {
    expect(deadlineText("2027-01-01", "2026-12-31")).toBe("Due Friday");
    expect(deadlineText("2027-01-06", "2026-12-31")).toBe("Due Wednesday");
    expect(deadlineText("2027-01-07", "2026-12-31")).toBe("Due 7 Jan");
    expect(deadlineText("2026-12-31", "2027-01-01")).toBe("Overdue since 31 Dec");
  });

  it("a leap day", () => {
    expect(deadlineText("2028-02-29", "2028-02-28")).toBe("Due Tuesday");
    expect(deadlineText("2028-02-29", "2028-03-01")).toBe("Overdue since 29 Feb");
  });
});

describe("addDays", () => {
  it("crosses month, year and leap-day boundaries, and goes backwards", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2027-01-01", -1)).toBe("2026-12-31");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2027-02-28", 1)).toBe("2027-03-01");
    expect(addDays("2026-12-10", 0)).toBe("2026-12-10");
  });

  it("takes a timestamp and keeps its calendar date", () => {
    expect(addDays("2026-12-10T23:30:00", 1)).toBe("2026-12-11");
  });
});

describe("the default 'today' follows the local clock at midnight", () => {
  it("an order due today is not late at 23:59 and is late at 00:00 the next day", () => {
    const d = data({ pos: [po({ line: { dueDate: "2026-12-10" } })] });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 10, 23, 59, 59));
    expect(buildAttention(d, aditi)).toEqual([]);
    vi.setSystemTime(new Date(2026, 11, 11, 0, 0, 0));
    const [i] = buildAttention(d, aditi);
    expect(i).toMatchObject({ kind: "late-po", deadline: "Overdue since 10 Dec" });
  });

  it("a short delivery's 18:00 deadline is for the local day", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 31, 0, 0, 0));
    const [i] = buildAttention(data({ pos: [po({ status: "partly-received", line: { receivedQty: 1 } })] }), aditi);
    expect(i.dueAt).toBe("2026-12-31T18:00:00");
    expect(i.deadline).toBe("Decide by 18:00 today");
  });
});

describe("requisitions", () => {
  it("one line reads singular, several plural; no history is due two days from today", () => {
    const [one] = buildAttention(data({ requisitions: [req({ history: [] })] }), aditi, TODAY);
    expect(one.detail).toMatch(/· 1 line$/);
    expect(one.dueAt).toBe("2026-12-12");
    const [two] = buildAttention(data({ requisitions: [req({ lines: [{}, {}] as never })] }), aditi, TODAY);
    expect(two.detail).toMatch(/· 2 lines$/);
  });

  it("a requester who is not a known user reads 'Someone', not an id", () => {
    const [i] = buildAttention(data({ requisitions: [req({ requestedBy: "usr-gone" })] }), aditi, TODAY);
    expect(i.detail).not.toContain("usr-gone");
  });
});
