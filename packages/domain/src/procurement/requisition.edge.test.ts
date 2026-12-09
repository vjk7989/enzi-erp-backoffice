import { describe, expect, it } from "vitest";

import {
  REQUISITION_STATUSES,
  RequisitionSchema,
  transitionRequisition,
  type Actor,
  type Requisition,
  type RequisitionStatus,
} from "./requisition";

const user = (role: Actor["role"], id = `u-${role}`): Actor => ({ id, name: `Name ${role}`, role });
const AT = "2026-12-10T10:00:00.000Z";
const ctx = (u: Actor) => ({ user: u, at: AT });
const founder = user("founder");
const sourcing = user("sourcing");
const requester = user("designer", "u-requester");

const req = (over: Partial<Requisition> = {}): Requisition => ({
  id: "r1",
  createdAt: "t",
  updatedAt: "t",
  number: "REQ-000001",
  requestedBy: "u-requester",
  reason: "Autumn drop",
  neededBy: "2026-12-30",
  lines: [{ description: "Jersey", qty: 10, uom: "kg" }],
  status: "draft",
  history: [],
  ...over,
});

// AC (plan, statuses): draft → submitted → approved | rejected | withdrawn → converted
const ALLOWED: Record<RequisitionStatus, RequisitionStatus[]> = {
  draft: ["submitted"],
  submitted: ["approved", "rejected", "withdrawn"],
  approved: ["converted"],
  rejected: [],
  withdrawn: [],
  converted: [],
};

describe("requisition transitions: full matrix (founder may do every role's step)", () => {
  for (const from of REQUISITION_STATUSES) {
    for (const to of REQUISITION_STATUSES) {
      const allowed = ALLOWED[from].includes(to);
      it(`${from} → ${to} is ${allowed ? "allowed" : "refused"}`, () => {
        const r = transitionRequisition(req({ status: from }), to, ctx(founder), { reason: "Over budget" });
        expect(r.ok).toBe(allowed);
        if (r.ok) expect(r.patch.status).toBe(to);
        else expect(r.error.length).toBeGreaterThan(0);
      });
    }
  }
});

describe("who may move a requisition", () => {
  it("the requester (not a buyer) submits and withdraws their own", () => {
    expect(transitionRequisition(req(), "submitted", ctx(requester)).ok).toBe(true);
    expect(transitionRequisition(req({ status: "submitted" }), "withdrawn", ctx(requester)).ok).toBe(true);
  });

  it("sourcing cannot submit or withdraw someone else's requisition", () => {
    expect(transitionRequisition(req(), "submitted", ctx(sourcing)).ok).toBe(false);
    expect(transitionRequisition(req({ status: "submitted" }), "withdrawn", ctx(sourcing)).ok).toBe(false);
  });

  it.each(["designer", "qc", "finance", "warehouse"] as const)("%s cannot approve, reject or convert", (role) => {
    const u = user(role);
    expect(transitionRequisition(req({ status: "submitted" }), "approved", ctx(u)).ok).toBe(false);
    expect(transitionRequisition(req({ status: "submitted" }), "rejected", ctx(u), { reason: "No" }).ok).toBe(false);
    expect(transitionRequisition(req({ status: "approved" }), "converted", ctx(u)).ok).toBe(false);
  });

  it("the requester who is not a buyer cannot approve their own requisition", () => {
    expect(transitionRequisition(req({ status: "submitted" }), "approved", ctx(requester)).ok).toBe(false);
  });

  it("sourcing and the founder approve, reject and convert", () => {
    for (const u of [sourcing, founder]) {
      expect(transitionRequisition(req({ status: "submitted" }), "approved", ctx(u)).ok).toBe(true);
      expect(transitionRequisition(req({ status: "submitted" }), "rejected", ctx(u), { reason: "No" }).ok).toBe(true);
      expect(transitionRequisition(req({ status: "approved" }), "converted", ctx(u)).ok).toBe(true);
    }
  });
});

describe("reject needs a reason", () => {
  it.each([undefined, "", " ", "   \n\t  "])("refuses the reason %j", (reason) => {
    const r = transitionRequisition(req({ status: "submitted" }), "rejected", ctx(sourcing), { reason });
    expect(r.ok).toBe(false);
  });

  it("stores the trimmed reason and writes it in the history", () => {
    const r = transitionRequisition(req({ status: "submitted" }), "rejected", ctx(sourcing), { reason: "  Over budget  " });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.patch.rejectionReason).toBe("Over budget");
    expect(r.patch.history.at(-1)?.text).toContain("Over budget");
  });

  it("a one-character reason is enough", () => {
    expect(transitionRequisition(req({ status: "submitted" }), "rejected", ctx(sourcing), { reason: "x" }).ok).toBe(true);
  });
});

describe("convert", () => {
  it("converting twice is refused", () => {
    const first = transitionRequisition(req({ status: "approved" }), "converted", ctx(sourcing), { via: "a purchase order" });
    expect(first.ok).toBe(true);
    const again = transitionRequisition(req({ status: "converted" }), "converted", ctx(sourcing), { via: "a quote request" });
    expect(again.ok).toBe(false);
  });

  it("cannot convert before approval", () => {
    expect(transitionRequisition(req({ status: "submitted" }), "converted", ctx(sourcing)).ok).toBe(false);
    expect(transitionRequisition(req({ status: "draft" }), "converted", ctx(founder)).ok).toBe(false);
  });
});

describe("every write adds an activity entry (who, when, sentence)", () => {
  it("appends one entry, keeps earlier ones, and does not change the input", () => {
    const earlier = { at: "2026-12-01T00:00:00.000Z", by: "X", text: "Started." };
    const r0 = req({ history: [earlier] });
    const r = transitionRequisition(r0, "submitted", ctx(requester));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.patch.history).toHaveLength(2);
    expect(r.patch.history[0]).toEqual(earlier);
    expect(r.patch.history[1]).toMatchObject({ at: AT, by: requester.name });
    expect(r.patch.history[1].text).toMatch(/\.$|:/);
    expect(r0.history).toHaveLength(1);
    expect(r0.status).toBe("draft");
  });

  it("a refused move writes nothing", () => {
    const r = transitionRequisition(req({ status: "rejected" }), "approved", ctx(founder));
    expect(r).toEqual({ ok: false, error: expect.any(String) });
  });
});

describe("requisition lines and fields", () => {
  const parse = (over: Partial<Requisition>) => RequisitionSchema.safeParse(req(over)).success;

  it.each([0, -1, -0.5, Number.NaN])("refuses quantity %s", (qty) => {
    expect(parse({ lines: [{ description: "Jersey", qty, uom: "kg" }] })).toBe(false);
  });

  it("accepts a tiny positive quantity", () => {
    expect(parse({ lines: [{ description: "Jersey", qty: 0.01, uom: "kg" }] })).toBe(true);
  });

  it("a free-text line needs words; a whitespace description is refused", () => {
    expect(parse({ lines: [{ description: "   ", qty: 1, uom: "pcs" }] })).toBe(false);
  });

  it("a material line needs a real material id (empty string is refused)", () => {
    expect(parse({ lines: [{ materialId: "", description: "Jersey", qty: 1, uom: "kg" }] })).toBe(false);
    expect(parse({ lines: [{ materialId: "mat-jer-ember", description: "Jersey", qty: 1, uom: "kg" }] })).toBe(true);
  });

  it("mixes material and free-text lines on one requisition", () => {
    expect(
      parse({
        lines: [
          { materialId: "mat-jer-ember", description: "Jersey", qty: 1, uom: "kg" },
          { description: "Brass buttons", qty: 100, uom: "pcs" },
        ],
      }),
    ).toBe(true);
  });

  it("refuses a unit outside the list", () => {
    expect(RequisitionSchema.safeParse({ ...req(), lines: [{ description: "x", qty: 1, uom: "yards" }] }).success).toBe(false);
  });

  it.each(["", "30/12/2026", "2026-1-5", "2026-12-30T00:00:00Z"])("refuses the needed-by date %j", (neededBy) => {
    expect(parse({ neededBy })).toBe(false);
  });

  it("the domain accepts a needed-by date in the past (format only; no AC limits it)", () => {
    expect(parse({ neededBy: "2020-01-01" })).toBe(true);
  });
});
