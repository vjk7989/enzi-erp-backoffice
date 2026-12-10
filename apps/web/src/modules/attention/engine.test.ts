import type { AttentionItem } from "@enzi/domain/activity";
import type { PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import type { Requisition } from "@enzi/domain/procurement/requisition";
import type { Rfq } from "@enzi/domain/procurement/quote-request";
import type { Sample } from "@enzi/domain/procurement/sample";
import { describe, expect, it } from "vitest";

import { addDays, buildAttention, deadlineText, itemsFor, type AttentionData, type Person } from "./engine";

const TODAY = "2026-12-10";
const founder: Person = { id: "u-f", name: "Sujith", role: "founder" };
const aditi: Person = { id: "u-a", name: "Aditi", role: "sourcing" };
const kabir: Person = { id: "u-k", name: "Kabir", role: "designer" };
const meera: Person = { id: "u-m", name: "Meera", role: "qc" };
const users = [founder, aditi, kabir, meera];

const po = (over: Partial<PurchaseOrder> & { line?: Partial<PurchaseOrder["lines"][number]> } = {}): PurchaseOrder => {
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

describe("deadlineText", () => {
  it("reads like an instruction", () => {
    expect(deadlineText(`${TODAY}T18:00:00`, TODAY)).toBe("Decide by 18:00 today");
    expect(deadlineText("2026-12-05", TODAY)).toBe("Overdue since 5 Dec");
    expect(deadlineText(TODAY, TODAY)).toBe("Due today");
    expect(deadlineText("2026-12-11", TODAY)).toBe("Due Friday");
    expect(deadlineText("2026-12-24", TODAY)).toBe("Due 24 Dec");
  });
  it("adds days across a month end", () => {
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
  });
});

describe("purchase order items", () => {
  const short = po({ status: "partly-received", line: { receivedQty: 1080 } });

  it("a short delivery is a decide-by-18:00 item for the PO owner with a credit note, accept and receive action", () => {
    const [i] = buildAttention(data({ pos: [short] }), aditi, TODAY);
    expect(i).toMatchObject({ kind: "short-delivery", ownerId: aditi.id, severity: "warning", deadline: "Decide by 18:00 today", recordHref: "/buying/purchase-orders/view?id=po1" });
    expect(i.title).toBe("The Core jersey from Shree Textiles arrived 120 m short");
    expect(i.facts.map((f) => f.label)).toEqual(["Ordered", "Received", "Short by"]);
    expect(i.actions.map((a) => a.run ?? a.href)).toEqual(["/buying/returns/new?po=po1&kind=short", "accept-short", "/buying/receipts/new?po=po1"]);
    expect(i.actions[0]).toMatchObject({ variant: "primary", label: "Ask Shree Textiles for a credit note" });
  });

  it("someone who cannot raise orders only gets a link", () => {
    const [i] = buildAttention(data({ pos: [short] }), meera, TODAY);
    expect(i.actions.map((a) => a.run)).toEqual([undefined]);
    expect(i.actions[0].href).toBe("/buying/purchase-orders/view?id=po1");
  });

  it("a late order carries its oldest due date and turns critical after a week", () => {
    const [a] = buildAttention(data({ pos: [po({ line: { dueDate: "2026-12-07" } })] }), aditi, TODAY);
    expect(a).toMatchObject({ kind: "late-po", severity: "warning", dueAt: "2026-12-07", deadline: "Overdue since 7 Dec" });
    expect(a.title).toContain("3 days late");
    const [b] = buildAttention(data({ pos: [po({ line: { dueDate: "2026-12-01" } })] }), aditi, TODAY);
    expect(b.severity).toBe("critical");
  });

  it("over-delivery is flagged; on-time, draft, cancelled and closed orders are not", () => {
    const over = buildAttention(data({ pos: [po({ line: { receivedQty: 1300 } })] }), aditi, TODAY);
    expect(over[0].pill).toBe("Delivered over");
    const quiet = [po(), po({ status: "draft", line: { dueDate: "2026-01-01" } }), po({ status: "cancelled", line: { dueDate: "2026-01-01" } }), po({ status: "closed", line: { dueDate: "2026-01-01" } })];
    expect(buildAttention(data({ pos: quiet }), aditi, TODAY)).toEqual([]);
  });
});

describe("other sources", () => {
  it("samples wait on the slot's role, and only that role can approve", () => {
    const d = data({ samples: [sample(), sample({ id: "s2", status: "designer-approved" }), sample({ id: "s3", status: "approved" })] });
    const items = buildAttention(d, kabir, TODAY);
    expect(items).toHaveLength(2);
    const designer = items.find((i) => i.recordId === "s1")!;
    const founderItem = items.find((i) => i.recordId === "s2")!;
    expect(designer.ownerId).toBe(kabir.id);
    expect(founderItem.ownerId).toBe(founder.id);
    expect(designer.actions[0]).toMatchObject({ run: "approve-sample", label: "Approve as designer" });
    expect(founderItem.actions.some((a) => a.run)).toBe(false);
    expect(designer.dueAt).toBe("2026-12-11");
  });

  it("quotes in and submitted requisitions are sourcing's", () => {
    const rfq = { id: "q1", number: "RFQ-1", title: "Terry", status: "quotes-in", supplierIds: ["a", "b"], quotes: [{}], dueDate: "2026-12-12" } as unknown as Rfq;
    const req = { id: "r1", number: "REQ-1", reason: "Jersey", status: "submitted", requestedBy: kabir.id, lines: [{}], neededBy: "2027-01-05", history: [{ at: "2026-12-09T09:00:00Z", by: "K", text: "x" }] } as unknown as Requisition;
    const items = buildAttention(data({ rfqs: [rfq, { ...rfq, id: "q2", status: "sent" } as Rfq], requisitions: [req, { ...req, id: "r2", status: "draft" } as Requisition] }), aditi, TODAY);
    expect(items.map((i) => i.kind).sort()).toEqual(["quotes-to-award", "requisition-awaiting"]);
    expect(items.every((i) => i.ownerId === aditi.id)).toBe(true);
    expect(items.find((i) => i.kind === "requisition-awaiting")!.actions[0].run).toBe("approve-requisition");
    expect(items.find((i) => i.kind === "quotes-to-award")!.actions[0].href).toBe("/buying/quotes/compare?id=q1");
  });

  it("contract items pass through with a link", () => {
    const c: AttentionItem = { id: "contract-c1", kind: "contract-expiring", title: "T", detail: "D", recordHref: "/buying/contracts/view?id=c1", ownerId: aditi.id, dueAt: "2026-12-20", severity: "warning" };
    const [i] = buildAttention(data({ contractItems: [c] }), aditi, TODAY);
    expect(i).toMatchObject({ pill: "Contract", recordId: "c1", deadline: "Due 20 Dec" });
    expect(i.actions[0].href).toBe("/buying/contracts/view?id=c1");
  });
});

describe("order and ownership", () => {
  it("sorts by deadline then severity", () => {
    const items = buildAttention(
      data({ pos: [po({ id: "a", line: { dueDate: "2026-12-08" } }), po({ id: "b", line: { dueDate: "2026-12-01" } }), po({ id: "c", status: "partly-received", line: { receivedQty: 10 } })] }),
      aditi,
      TODAY,
    );
    expect(items.map((i) => i.recordId)).toEqual(["b", "a", "c"]);
  });

  it("owners see their own; the founder sees everyone's", () => {
    const items = buildAttention(data({ pos: [po({ ownerId: aditi.id, line: { dueDate: "2026-12-01" } })], samples: [sample()] }), aditi, TODAY);
    expect(itemsFor(items, aditi)).toHaveLength(1);
    expect(itemsFor(items, kabir)).toHaveLength(1);
    expect(itemsFor(items, meera)).toHaveLength(0);
    expect(itemsFor(items, founder)).toHaveLength(2);
  });
});
