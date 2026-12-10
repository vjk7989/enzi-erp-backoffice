import type { Requisition } from "@enzi/domain/procurement/requisition";
import type { Rfq } from "@enzi/domain/procurement/quote-request";
import type { Sample } from "@enzi/domain/procurement/sample";
import { describe, expect, it } from "vitest";

import { buildAttention, itemsFor, seesEveryonesItems, type AttentionData, type Person } from "./engine";
import { comingUp } from "./coming-up";

const TODAY = "2026-12-10";
const p = (id: string, role: Person["role"]): Person => ({ id, name: id, role });
const founder = p("f", "founder");
const aditi = p("a", "sourcing");
const kabir = p("k", "designer");
const meera = p("m", "qc");
const anil = p("n", "auditor");
const users = [founder, aditi, kabir, meera, anil];

const data = (): AttentionData => ({
  pos: [],
  rfqs: [{ id: "q1", number: "RFQ-1", title: "T", status: "quotes-in", supplierIds: ["a"], quotes: [{}], dueDate: "2026-12-12" }] as unknown as Rfq[],
  samples: [{ id: "s1", number: "SMP-1", materialId: "m", supplierId: "s", round: 1, status: "received", approvals: {}, history: [] }] as unknown as Sample[],
  requisitions: [{ id: "r1", number: "REQ-1", reason: "J", status: "submitted", requestedBy: kabir.id, lines: [{}], neededBy: "2027-01-05", history: [] }] as unknown as Requisition[],
  contractItems: [],
  users,
  supplierName: () => "Shree",
  materialName: () => "Jersey",
});

const runs = (who: Person) => buildAttention(data(), who, TODAY).flatMap((i) => i.actions.filter((a) => a.run).map((a) => a.run));

describe("actions follow can()", () => {
  it("the auditor sees every item but gets no action that changes anything", () => {
    const items = buildAttention(data(), anil, TODAY);
    expect(itemsFor(items, anil)).toHaveLength(3);
    expect(runs(anil)).toEqual([]);
    const quote = items.find((i) => i.kind === "quotes-to-award")!;
    expect(quote.actions.map((a) => a.label)).toEqual(["Open the request"]);
  });

  it("a denied role (quality control) gets links only", () => {
    expect(runs(meera)).toEqual([]);
    expect(buildAttention(data(), meera, TODAY).find((i) => i.kind === "requisition-awaiting")!.actions.map((a) => a.label)).toEqual(["Open the requisition"]);
  });

  it("only the right person gets each approval", () => {
    expect(runs(aditi)).toEqual(["approve-requisition"]);
    expect(runs(kabir)).toEqual(["approve-sample"]);
    expect(runs(founder).sort()).toEqual(["approve-requisition"]);
  });
});

describe("who sees whose items", () => {
  it("the founder and the auditor see everyone's; others only their own", () => {
    expect(seesEveryonesItems(founder)).toBe(true);
    expect(seesEveryonesItems(anil)).toBe(true);
    for (const u of [aditi, kabir, meera]) expect(seesEveryonesItems(u)).toBe(false);
    expect(itemsFor(buildAttention(data(), meera, TODAY), meera)).toEqual([]);
  });

  it("the auditor's week ahead covers everyone's orders too", () => {
    const po = { id: "p1", status: "confirmed", ownerId: aditi.id, supplierId: "s", lines: [{ id: "l", materialId: "m", qty: 10, uom: "m", dueDate: "2026-12-12", receivedQty: 0 }] };
    const d = { pos: [po] as never, contracts: [], supplierName: () => "S", materialName: () => "M" };
    expect(comingUp(d, anil, TODAY)).toHaveLength(1);
    expect(comingUp(d, meera, TODAY)).toHaveLength(0);
  });
});
