import { describe, expect, it } from "vitest";

import type { Actor } from "../procurement/requisition";
import { addStageReport, createProductionOrder, defaultPlan, type ProductionOrder } from "./order";
import { closeOut } from "./close-out";
import { closeJobShort, jobsOut, lastJobRate, receiveFromJobber, sendToJobber, stageBoard, type Jobber } from "./stage-jobs";
import type { StageDef } from "./stages";

const user: Actor = { id: "u1", name: "Asha", role: "sourcing" };
const ctx = { user, at: "2026-12-10T10:00:00.000Z" };
const TODAY = "2026-12-19";
const TOL = 0.05;

const LIST: StageDef[] = [
  { name: "cut", mode: "in-house" },
  { name: "embroidery", mode: "job-work" },
  { name: "stitch", mode: "in-house" },
  { name: "finish", mode: "in-house" },
  { name: "pack", mode: "in-house" },
];
const jobbers: Jobber[] = [
  { id: "th", name: "Threadline Embroidery Tiruppur", kind: "factory", currency: "INR", status: "active" },
  { id: "kv", name: "Kavya Apparels Tiruppur", kind: "factory", currency: "INR", status: "active" },
  { id: "pd", name: "Padma Garments Dhaka", kind: "factory", currency: "INR", status: "on-hold" },
  { id: "bd", name: "Dhaka Co", kind: "factory", currency: "BDT", status: "active" },
  { id: "tx", name: "A Mill", kind: "mill", currency: "INR", status: "active" } as Jobber,
];

function make(stages: StageDef[] = LIST, qty = 1200): ProductionOrder {
  const r = createProductionOrder(
    {
      po: {
        id: "po1",
        number: "PO-IN-000222",
        kind: "job-work",
        status: "confirmed",
        components: [{ materialId: "fab", qtyPerUnit: 1.2, uom: "m" }],
        lines: [{ id: "l1", materialId: "gar", qty, uom: "pcs", rate: 10, taxPct: 5, tolerancePct: 5, dueDate: "2027-01-31", receivedQty: 0, invoicedQty: 0 }],
      },
      poLineId: "l1",
      material: { kind: "garment", styleCode: "pace-tee", colourCode: "ember" },
      style: { id: "st1", code: "pace-tee", sizes: ["S", "M"], altStages: { name: "With embroidery", stages } },
      stageList: "alternate",
      techPack: { id: "tp1", version: 2, status: "approved" },
      bulkSampleApproved: true,
      fabricBy: "enzi",
      sizeRatio: [
        { size: "S", qty: qty / 2 },
        { size: "M", qty: qty / 2 },
      ],
      plan: defaultPlan("2027-01-31", stages),
      existing: [],
    },
    ctx,
  );
  if (!r.ok) throw new Error(r.error);
  return { id: "prd5", createdAt: "t", updatedAt: "t", ...r.patch, number: "PRD-000005" };
}

const apply = (o: ProductionOrder, p: object): ProductionOrder => ({ ...o, ...p });
const cut = (o: ProductionOrder) => {
  const r = addStageReport(o, { stage: "cut", on: "2026-12-05", in: 1200, good: 1190, rejected: 10 }, ctx, TODAY, TOL);
  if (!r.ok) throw new Error(r.error);
  return apply(o, r.patch);
};
const send = (o: ProductionOrder, jobberId: string, qty: number, rate: number, over: object = {}, challans: string[] = []) =>
  sendToJobber(o, { stage: "embroidery", jobberId, qty, rate, on: "2026-12-06", ...over }, { jobbers, challans, ctx, today: TODAY, tolerance: TOL });
const sent = (o: ProductionOrder, jobberId: string, qty: number, rate: number) => {
  const r = send(o, jobberId, qty, rate);
  if (!r.ok) throw new Error(r.error);
  return apply(o, r.patch);
};
const err = (r: { ok: boolean; error?: string }) => (r.ok ? null : r.error);
const board = (o: ProductionOrder, stage: string) => stageBoard(o, TOL).find((s) => s.name === stage)!;

describe("worked example (spec 2.3)", () => {
  it("runs end to end", () => {
    let o = cut(make());
    expect(board(o, "embroidery").ready).toBe(1190);
    o = sent(o, "th", 700, 6);
    expect(o.jobs![0].challan).toBe("JWC-000001");
    expect(err(send(o, "kv", 491, 6.5))).toBe("Only 490 pieces are ready for embroidery, so 491 cannot be sent.");
    o = sent(o, "kv", 490, 6.5);
    expect(o.jobs![1].challan).toBe("JWC-000002");
    expect(board(o, "embroidery").ready).toBe(0);

    const rec = receiveFromJobber(o, "job-1", { on: "2026-12-12", good: 690, rejected: 8 }, ctx, TODAY, TOL, jobbers);
    if (!rec.ok) throw new Error(rec.error);
    o = apply(o, rec.patch);
    expect(rec.patch.reports.at(-1)).toMatchObject({ stage: "embroidery", in: 698, good: 690, rejected: 8, note: "Received from Threadline Embroidery Tiruppur on JWC-000001" });
    expect(o.jobs![0].receipts).toHaveLength(1);

    const closed = closeJobShort(o, "job-1", "Lost in transit", ctx, TODAY, TOL, jobbers);
    if (!closed.ok) throw new Error(closed.error);
    o = apply(o, closed.patch);
    expect(closed.patch.history.at(-1)!.text).toBe("Asha closed JWC-000001 short: 2 pieces lost (Lost in transit).");
    const e = board(o, "embroidery");
    expect([e.in, e.good, e.rejected, e.out]).toEqual([700, 690, 10, 490]);
    expect(e.jobs[0]).toMatchObject({ good: 690, rejected: 8, lost: 2, out: 0 });
    expect(board(o, "stitch").ready).toBe(690);
  });
});

describe("sendToJobber", () => {
  it("writes the history text and keeps reports untouched", () => {
    const r = send(cut(make()), "th", 700, 6);
    if (!r.ok) throw new Error(r.error);
    expect(r.patch.history.at(-1)!.text).toBe("Asha sent 700 embroidery pieces to Threadline Embroidery Tiruppur on JWC-000001 at ₹6 a piece.");
    expect(r.patch.movePoToInProduction).toBe(false);
  });
  it("refuses an in-house stage", () => {
    expect(err(send(cut(make()), "th", 5, 6, { stage: "cut" }))).toBe("Cut is done in-house; only job-work stages are sent to jobbers.");
  });
  it("caps a first job-work stage at planned x tolerance", () => {
    const o = make([{ name: "embroidery", mode: "job-work" }, { name: "stitch", mode: "in-house" }], 100);
    expect(err(send(o, "th", 106, 6))).toBe("Only 105 pieces are ready for embroidery, so 106 cannot be sent.");
    expect(send(o, "th", 105, 6).ok).toBe(true);
  });
  it("splits 700 + 490 across two jobbers", () => {
    const o = sent(sent(cut(make()), "th", 700, 6), "kv", 490, 6.5);
    expect(board(o, "embroidery").out).toBe(1190);
  });
  it("continues challan numbers across orders", () => {
    const r = send(cut(make()), "th", 10, 6, {}, ["JWC-000007", "JWC-000003"]);
    if (!r.ok) throw new Error(r.error);
    expect(r.patch.jobs[0].challan).toBe("JWC-000008");
  });
  it("refuses a bad jobber, a jobber on hold, bad numbers and dates", () => {
    const o = cut(make());
    expect(err(send(o, "bd", 5, 6))).toBe("Choose a jobber.");
    expect(err(send(o, "tx", 5, 6))).toBe("Choose a jobber.");
    expect(err(send(o, "nope", 5, 6))).toBe("Choose a jobber.");
    expect(err(send(o, "pd", 5, 6))).toBe("Padma Garments Dhaka is on hold, so nothing can be sent to them.");
    expect(err(send(o, "th", 0, 6))).toBe("Enter the pieces to send, a whole number above zero.");
    expect(err(send(o, "th", 1.5, 6))).toBe("Enter the pieces to send, a whole number above zero.");
    expect(err(send(o, "th", 5, 0))).toBe("Enter the rate per piece in rupees, above zero.");
    expect(err(send(o, "th", 5, 6, { on: "2026-02-31" }))).toBe("Give the day as a real date, YYYY-MM-DD.");
    expect(err(send(o, "th", 5, 6, { on: "2026-12-20" }))).toBe("A challan cannot be dated in the future.");
    expect(err(send(o, "th", 5, 6, { stage: "dye" }))).toBe("Choose cut, embroidery, stitch, finish or pack.");
  });
  it("refuses a stage that is done", () => {
    let o = cut(make());
    const r = addStageReport(o, { stage: "embroidery", on: "2026-12-06", in: 10, good: 10, rejected: 0, done: true }, ctx, TODAY, TOL);
    if (!r.ok) throw new Error(r.error);
    o = apply(o, r.patch);
    expect(err(send(o, "th", 5, 6))).toBe("The embroidery stage is already marked done.");
  });
  it("refuses everything on a closed order and for other roles", () => {
    const o = cut(make());
    expect(err(send({ ...o, status: "closed" }, "th", 5, 6))).toBe("PRD-000005 is closed, so nothing more can be sent.");
    const viewer = { user: { id: "u2", name: "V", role: "store" as const }, at: ctx.at };
    expect(err(sendToJobber(o, { stage: "embroidery", jobberId: "th", qty: 5, rate: 6, on: "2026-12-06" }, { jobbers, challans: [], ctx: viewer, today: TODAY }))).toBe("Only sourcing or the founder can do that.");
  });
});

describe("receiveFromJobber and closeJobShort", () => {
  const two = () => sent(sent(cut(make()), "th", 700, 6), "kv", 490, 6.5);
  const recv = (o: ProductionOrder, id: string, good: number, rejected: number, over: object = {}) =>
    receiveFromJobber(o, id, { on: "2026-12-12", good, rejected, ...over }, ctx, TODAY, TOL, jobbers);

  it("refuses over-receive", () => {
    expect(err(recv(two(), "job-1", 700, 1))).toBe("Only 700 pieces are still out on JWC-000001, so 701 cannot come back.");
  });
  it("refuses a receipt dated before the send", () => {
    expect(err(recv(two(), "job-1", 5, 0, { on: "2026-12-01" }))).toBe("Pieces cannot come back before they were sent on 6 Dec 2026.");
  });
  it("refuses bad quantities, dates, unknown and closed jobs", () => {
    const o = two();
    expect(err(recv(o, "job-9", 1, 0))).toBe("That job is not on this order.");
    expect(err(recv(o, "job-1", -1, 0))).toBe("Quantities must be whole numbers, zero or more.");
    expect(err(recv(o, "job-1", 0, 0))).toBe("Enter the good or rejected pieces received.");
    expect(err(recv(o, "job-1", 1, 0, { on: "2026-12-20" }))).toBe("A report cannot be dated in the future.");
    expect(err(recv({ ...o, status: "closed" }, "job-1", 1, 0))).toBe("PRD-000005 is closed, so nothing more can be received.");
    const c = closeJobShort(o, "job-1", "Lost", ctx, TODAY, TOL, jobbers);
    if (!c.ok) throw new Error(c.error);
    expect(err(recv(apply(o, c.patch), "job-1", 1, 0))).toBe("JWC-000001 is closed.");
  });
  it("refuses done while another job is out", () => {
    const o = two();
    expect(err(recv(o, "job-1", 700, 0, { done: true }))).toBe("JWC-000002 is still out with Kavya Apparels Tiruppur; receive it before marking embroidery done.");
  });
  it("marks the stage done when the last job is in", () => {
    const o = sent(cut(make()), "th", 10, 6);
    const r = recv(o, "job-1", 10, 0, { done: true });
    expect(r.ok && r.patch.reports.at(-1)!.done).toBe(true);
  });
  it("closing short refuses no reason and nothing out", () => {
    const o = two();
    expect(err(closeJobShort(o, "job-1", "  ", ctx, TODAY, TOL, jobbers))).toBe("Say why the pieces are missing.");
    const full = apply(o, recv(o, "job-1", 700, 0).ok ? (recv(o, "job-1", 700, 0) as { patch: object }).patch : {});
    expect(err(closeJobShort(full, "job-1", "x", ctx, TODAY, TOL, jobbers))).toBe("Nothing is out on JWC-000001, so there is nothing to close.");
    expect(err(closeJobShort({ ...o, status: "closed" }, "job-1", "x", ctx, TODAY, TOL, jobbers))).toMatch(/is closed/);
  });
  it("a manual done is refused while pieces are out", () => {
    const o = sent(cut(make()), "th", 700, 6);
    const r = addStageReport(o, { stage: "embroidery", on: "2026-12-06", in: 0, good: 0, rejected: 0, done: true }, ctx, TODAY, TOL);
    expect(err(r)).toBe("700 embroidery pieces are still out with jobbers; receive them or close the jobs short before marking embroidery done.");
  });
  it("a receipt that clears the last pieces can mark the stage done", () => {
    const o = sent(cut(make()), "th", 700, 6);
    const r = receiveFromJobber(o, "job-1", { on: "2026-12-12", good: 690, rejected: 10, done: true }, ctx, TODAY, TOL, jobbers);
    expect(r.ok && r.patch.reports.at(-1)!.done).toBe(true);
  });
  it("a manual report is capped while pieces are out", () => {
    const o = sent(cut(make()), "th", 700, 6);
    const r = addStageReport(o, { stage: "embroidery", on: "2026-12-06", in: 600, good: 600, rejected: 0 }, ctx, TODAY, TOL);
    expect(err(r)).toBe("Only 1,190 good pieces came out of cut and 700 are out with jobbers, so embroidery cannot take in 600.");
    expect(addStageReport(o, { stage: "embroidery", on: "2026-12-06", in: 490, good: 490, rejected: 0 }, ctx, TODAY, TOL).ok).toBe(true);
  });
});

describe("close-out, jobsOut, lastJobRate", () => {
  it("close-out refuses while pieces are out, before the inspection check", () => {
    const o = { ...sent(cut(make()), "th", 700, 6), status: "in-production" as const };
    expect(jobsOut(o).map((j) => j.challan)).toEqual(["JWC-000001"]);
    const r = closeOut({ order: o, rows: [], finalPassedQty: 0, receivedGood: 0, plan: [], onHandAtFactory: {}, factoryLocationId: "l", ownerId: "o", ctx });
    expect(err(r)).toBe("Pieces are still out with jobbers on JWC-000001: receive them or close the job short first.");
  });
  it("lastJobRate picks the latest job for the jobber and stage", () => {
    const a = sent(cut(make()), "th", 100, 6);
    const b = { ...a, jobs: [{ ...a.jobs![0], sentOn: "2026-12-08", rate: 7 }, { ...a.jobs![0], id: "job-2", sentOn: "2026-12-07", rate: 9 }] };
    expect(lastJobRate([a, b], "th", "embroidery")).toBe(7);
    expect(lastJobRate([a], "kv", "embroidery")).toBeUndefined();
    expect(lastJobRate([make()], "th", "embroidery")).toBeUndefined();
  });
});
