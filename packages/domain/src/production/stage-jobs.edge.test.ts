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
const FIRST_JW: StageDef[] = [
  { name: "embroidery", mode: "job-work" },
  { name: "stitch", mode: "in-house" },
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
const ok = <T>(r: { ok: true; patch: T } | { ok: false; error: string }): T => {
  if (!r.ok) throw new Error(r.error);
  return r.patch;
};
const err = (r: { ok: boolean; error?: string }) => (r.ok ? null : r.error);
const cut = (o: ProductionOrder) => apply(o, ok(addStageReport(o, { stage: "cut", on: "2026-12-05", in: 1200, good: 1190, rejected: 10 }, ctx, TODAY, TOL)));
const send = (o: ProductionOrder, jobberId: string, qty: number, rate: number, over: object = {}, challans: string[] = [], tolerance = TOL) =>
  sendToJobber(o, { stage: "embroidery", jobberId, qty, rate, on: "2026-12-06", ...over }, { jobbers, challans, ctx, today: TODAY, tolerance });
const sent = (o: ProductionOrder, jobberId: string, qty: number, rate = 6, tolerance = TOL) => apply(o, ok(send(o, jobberId, qty, rate, {}, [], tolerance)));
const recv = (o: ProductionOrder, id: string, good: number, rejected: number, over: object = {}, tolerance = TOL) =>
  receiveFromJobber(o, id, { on: "2026-12-12", good, rejected, ...over }, ctx, TODAY, tolerance, jobbers);
const board = (o: ProductionOrder, stage: string, tolerance = TOL) => stageBoard(o, tolerance).find((s) => s.name === stage)!;

describe("first-stage cap: floor(planned x (1 + tolerance))", () => {
  it("allows exactly the cap and refuses one over (float-safe: 100 x 1.15 = 115)", () => {
    const o = make(FIRST_JW, 100);
    expect(board(o, "embroidery", 0.15).ready).toBe(115);
    expect(err(send(o, "th", 116, 6, {}, [], 0.15))).toBe("Only 115 pieces are ready for embroidery, so 116 cannot be sent.");
    expect(send(o, "th", 115, 6, {}, [], 0.15).ok).toBe(true);
  });
  it("counts what is out: a second send and a manual report on the first stage hit the same cap", () => {
    const o = sent(make(FIRST_JW, 100), "th", 60);
    expect(board(o, "embroidery").ready).toBe(45);
    expect(err(send(o, "kv", 46, 6))).toBe("Only 45 pieces are ready for embroidery, so 46 cannot be sent.");
    expect(send(o, "kv", 45, 6).ok).toBe(true);
    const over = addStageReport(o, { stage: "embroidery", on: "2026-12-06", in: 46, good: 46, rejected: 0 }, ctx, TODAY, TOL);
    expect(err(over)).toBe("Embroidery taking in 106 pieces is more than the 105 allowed for this order.");
    expect(addStageReport(o, { stage: "embroidery", on: "2026-12-06", in: 45, good: 45, rejected: 0 }, ctx, TODAY, TOL).ok).toBe(true);
  });
  it("receiving all of a first-stage job at the cap passes the cap and moves the PO on the first report", () => {
    const o = sent(make(FIRST_JW, 100), "th", 105);
    const p = ok(recv(o, "job-1", 100, 5));
    expect(p.reports).toHaveLength(1);
    expect(p.status).toBe("in-production");
    expect(p.movePoToInProduction).toBe(true);
  });
});

describe("ready after receive and close short", () => {
  it("send leaves reports and status unchanged; ready never goes negative at 0", () => {
    const o = cut(make());
    const p = ok(send(o, "th", 1190, 6));
    expect(p.reports).toBe(o.reports);
    expect(p.status).toBe(o.status);
    const full = apply(o, p);
    expect(board(full, "embroidery").ready).toBe(0);
    expect(err(send(full, "kv", 1, 6))).toBe("Only 0 pieces are ready for embroidery, so 1 cannot be sent.");
  });
  it("receipt good raises next stage ready at once (R18); lost pieces after close short do not free embroidery ready", () => {
    let o = sent(cut(make()), "th", 700);
    o = apply(o, ok(recv(o, "job-1", 690, 8)));
    expect(board(o, "stitch").ready).toBe(690);
    expect(board(o, "embroidery").ready).toBe(490);
    o = apply(o, ok(closeJobShort(o, "job-1", "  Lost in transit  ", ctx, TODAY, TOL, jobbers)));
    const e = board(o, "embroidery");
    expect(e.ready).toBe(490);
    expect([e.in, e.good, e.rejected, e.out]).toEqual([700, 690, 10, 0]);
    expect(o.jobs![0].closed).toEqual({ lost: 2, reason: "Lost in transit" });
    expect(o.reports.at(-1)).toMatchObject({ stage: "embroidery", on: TODAY, in: 2, good: 0, rejected: 2, note: "Lost at Threadline Embroidery Tiruppur: Lost in transit" });
    expect(board(o, "stitch").ready).toBe(690);
  });
  it("a receipt of only rejected pieces leaves next stage ready unchanged", () => {
    let o = sent(cut(make()), "th", 10);
    o = apply(o, ok(recv(o, "job-1", 0, 4)));
    expect(board(o, "stitch").ready).toBe(0);
    expect(board(o, "embroidery").jobs[0]).toMatchObject({ good: 0, rejected: 4, lost: 0, out: 6 });
  });
});

describe("receiveFromJobber edges", () => {
  it("refuses good 0 and rejected 0, and non-integer good", () => {
    const o = sent(cut(make()), "th", 10);
    expect(err(recv(o, "job-1", 0, 0))).toBe("Enter the good or rejected pieces received.");
    expect(err(recv(o, "job-1", 1.5, 0))).toBe("Quantities must be whole numbers, zero or more.");
    expect(err(recv(o, "job-1", 1, -1))).toBe("Quantities must be whole numbers, zero or more.");
  });
  it("takes exactly what is out, then refuses one more", () => {
    let o = sent(cut(make()), "th", 10);
    o = apply(o, ok(recv(o, "job-1", 7, 3)));
    expect(board(o, "embroidery").out).toBe(0);
    expect(err(recv(o, "job-1", 1, 0))).toBe("Only 0 pieces are still out on JWC-000001, so 1 cannot come back.");
  });
  it("allows a receipt dated on the sent day, refuses the day before and tomorrow", () => {
    const o = sent(cut(make()), "th", 10);
    expect(err(recv(o, "job-1", 1, 0, { on: "2026-12-05" }))).toBe("Pieces cannot come back before they were sent on 6 Dec 2026.");
    expect(err(recv(o, "job-1", 1, 0, { on: "2026-12-20" }))).toBe("A report cannot be dated in the future.");
    expect(err(recv(o, "job-1", 1, 0, { on: "2026-13-01" }))).toBe("Give the day as a real date, YYYY-MM-DD.");
    expect(recv(o, "job-1", 1, 0, { on: "2026-12-06" }).ok).toBe(true);
    expect(recv(o, "job-1", 1, 0, { on: TODAY }).ok).toBe(true);
  });
  it("refuses done when this same job still has pieces out after the receipt", () => {
    const o = sent(cut(make()), "th", 10);
    expect(err(recv(o, "job-1", 6, 0, { done: true }))).toBe("JWC-000001 is still out with Threadline Embroidery Tiruppur; receive it before marking embroidery done.");
  });
});

describe("sendToJobber edges", () => {
  it("refuses a rate of 0, negative, NaN or Infinity and a non-integer or negative qty; accepts a fractional rate", () => {
    const o = cut(make());
    for (const rate of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) expect(err(send(o, "th", 5, rate))).toBe("Enter the rate per piece in rupees, above zero.");
    for (const qty of [-5, 2.5, Number.NaN]) expect(err(send(o, "th", qty, 6))).toBe("Enter the pieces to send, a whole number above zero.");
    const p = ok(send(o, "th", 5, 6.5));
    expect(p.history.at(-1)!.text).toBe("Asha sent 5 embroidery pieces to Threadline Embroidery Tiruppur on JWC-000001 at ₹6.50 a piece.");
  });
  it("refuses a jobber on hold, a non-factory and a non-INR one; a send dated today passes, tomorrow does not", () => {
    const o = cut(make());
    expect(err(send(o, "pd", 5, 6))).toBe("Padma Garments Dhaka is on hold, so nothing can be sent to them.");
    expect(err(send(o, "tx", 5, 6))).toBe("Choose a jobber.");
    expect(err(send(o, "bd", 5, 6))).toBe("Choose a jobber.");
    expect(err(send(o, "th", 5, 6, { on: "2026-12-20" }))).toBe("A challan cannot be dated in the future.");
    expect(send(o, "th", 5, 6, { on: TODAY }).ok).toBe(true);
  });
  it("continues challan numbers across orders past gaps, ignoring other prefixes, and names jobs job-N", () => {
    let o = cut(make());
    const p = ok(send(o, "th", 5, 6, {}, ["JWC-000001", "JWC-000004", "DC-000099", "JWC-abc"]));
    expect(p.jobs[0]).toMatchObject({ id: "job-1", challan: "JWC-000005" });
    o = apply(o, p);
    const q = ok(send(o, "kv", 5, 6, {}, ["JWC-000002"]));
    expect(q.jobs.map((j) => [j.id, j.challan])).toEqual([["job-1", "JWC-000005"], ["job-2", "JWC-000006"]]);
  });
});

describe("manual stage reports (R16)", () => {
  it("with pieces out, the cap counts them and the sentence names them", () => {
    const o = sent(cut(make()), "th", 700);
    expect(err(addStageReport(o, { stage: "embroidery", on: "2026-12-06", in: 491, good: 491, rejected: 0 }, ctx, TODAY, TOL))).toBe(
      "Only 1,190 good pieces came out of cut and 700 are out with jobbers, so embroidery cannot take in 491.",
    );
  });
  it("with nothing out (no jobs, or all jobs closed), the E16 sentence is unchanged", () => {
    const plain = cut(make());
    const e16 = "Only 1190 good pieces came out of cut, so embroidery cannot take in 1191.";
    expect(err(addStageReport(plain, { stage: "embroidery", on: "2026-12-06", in: 1191, good: 0, rejected: 0 }, ctx, TODAY, TOL))).toBe(e16);
    let o = sent(plain, "th", 10);
    o = apply(o, ok(recv(o, "job-1", 10, 0)));
    expect(err(addStageReport(o, { stage: "embroidery", on: "2026-12-06", in: 1181, good: 0, rejected: 0 }, ctx, TODAY, TOL))).toBe(
      "Only 1190 good pieces came out of cut, so embroidery cannot take in 1191.",
    );
  });
});

describe("close-out and jobsOut", () => {
  it("names both open challans; a received or closed-short job is not out", () => {
    let o = { ...sent(sent(sent(cut(make()), "th", 10), "kv", 20), "th", 30), status: "in-production" as const };
    o = apply(o, ok(recv(o, "job-2", 20, 0))) as typeof o;
    const r = closeOut({ order: o, rows: [], finalPassedQty: 0, receivedGood: 0, plan: [], onHandAtFactory: {}, factoryLocationId: "l", ownerId: "o", ctx });
    expect(err(r)).toBe("Pieces are still out with jobbers on JWC-000001, JWC-000003: receive them or close the job short first.");
    o = apply(o, ok(closeJobShort(o, "job-1", "Lost", ctx, TODAY, TOL, jobbers))) as typeof o;
    expect(jobsOut(o).map((j) => j.challan)).toEqual(["JWC-000003"]);
  });
  it("close short on a closed order is refused with the order sentence", () => {
    const o = sent(cut(make()), "th", 10);
    expect(err(closeJobShort({ ...o, status: "closed" }, "job-1", "x", ctx, TODAY, TOL, jobbers))).toBe("PRD-000005 is closed, so no job can be closed short.");
    expect(err(closeJobShort(o, "job-9", "x", ctx, TODAY, TOL, jobbers))).toBe("That job is not on this order.");
  });
  // Ruling on the deadlock: a manual "done" is refused while the stage still has pieces out, so the
  // out pieces stay closable short and close-out (R17) can pass.
  it("refuses a manual done while pieces are out; close short still works; done passes once nothing is out", () => {
    let o = sent(cut(make()), "th", 700);
    const before = JSON.stringify(o);
    const doneReport = { stage: "embroidery", on: "2026-12-07", in: 10, good: 10, rejected: 0, done: true };
    expect(err(addStageReport(o, doneReport, ctx, TODAY, TOL))).toBe(
      "700 embroidery pieces are still out with jobbers; receive them or close the jobs short before marking embroidery done.",
    );
    expect(JSON.stringify(o)).toBe(before);
    o = apply(o, ok(closeJobShort(o, "job-1", "Lost", ctx, TODAY, TOL, jobbers)));
    expect(board(o, "embroidery").out).toBe(0);
    const p = ok(addStageReport(o, doneReport, ctx, TODAY, TOL));
    expect(p.reports.at(-1)).toMatchObject({ stage: "embroidery", in: 10, done: true });
  });
});

describe("lastJobRate and orders without jobs", () => {
  it("picks the latest sent day across orders, breaks a tie by time, and ignores other stages and jobbers", () => {
    const base = sent(cut(make()), "th", 10).jobs![0];
    const a = { jobs: [{ ...base, sentOn: "2026-12-09", rate: 5 }, { ...base, id: "job-2", stage: "print", sentOn: "2026-12-15", rate: 99 }] };
    const b = { jobs: [{ ...base, sentOn: "2026-12-09", at: "2026-12-11T12:00:00.000Z", rate: 8 }, { ...base, id: "job-2", jobberId: "kv", sentOn: "2026-12-18", rate: 77 }] };
    const c = { jobs: [{ ...base, sentOn: "2026-12-01", rate: 3 }] };
    expect(lastJobRate([a, b, c], "th", "embroidery")).toBe(8);
    expect(lastJobRate([c, b, a], "th", "embroidery")).toBe(8);
    expect(lastJobRate([], "th", "embroidery")).toBeUndefined();
  });
  it("an order without jobs gives a board with out 0 and no jobs, and jobsOut is empty", () => {
    const o = cut(make());
    expect(o.jobs).toBeUndefined();
    expect(jobsOut(o)).toEqual([]);
    const rows = stageBoard(o, TOL);
    expect(rows.map((r) => r.name)).toEqual(["cut", "embroidery", "stitch", "finish", "pack"]);
    expect(rows[0]).toMatchObject({ label: "Cut", mode: "in-house", ready: 60, in: 1200, good: 1190, rejected: 10, out: 0, jobs: [] });
    expect(rows[1]).toMatchObject({ mode: "job-work", ready: 1190, out: 0, jobs: [] });
    const r = ok(addStageReport(o, { stage: "embroidery", on: "2026-12-06", in: 1190, good: 1190, rejected: 0 }, ctx, TODAY, TOL));
    expect(r.reports).toHaveLength(2);
    expect(r.movePoToInProduction).toBe(false);
  });
});
