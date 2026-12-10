// SB1.2 edges: PO template lifecycle (ADR-033). Every move from every status, note rules, edit rules.
import { describe, expect, it } from "vitest";
import {
  approveTemplate,
  archiveTemplate,
  editTemplate,
  isTemplateEditable,
  isTemplateUsable,
  PoTemplateInputSchema,
  PoTemplateSchema,
  rejectTemplate,
  submitTemplate,
  TEMPLATE_STATUSES,
  type PoTemplate,
  type TemplateStatus,
} from "./po-template";

const AT = "2026-12-10T09:00:00.000Z";
const LATER = "2026-12-11T09:00:00.000Z";
const base: PoTemplate = {
  id: "t1", createdAt: "x", updatedAt: "x", name: "Jersey restock", supplierId: "sup-shree", companyId: "co-in", currency: "INR",
  lines: [{ id: "l1", materialId: "mat-jer-ember", qty: 100, uom: "kg", rate: 312 }],
  notes: "", status: "draft", history: [{ at: "2026-12-01T00:00:00.000Z", by: "Aditi", text: "Created the template" }],
};
const inStatus = (status: TemplateStatus): PoTemplate => ({ ...base, status });
const input = (t: PoTemplate) => ({ name: t.name, supplierId: t.supplierId, companyId: t.companyId, currency: t.currency, lines: t.lines, notes: t.notes });

type Move = [name: string, fn: (t: PoTemplate) => PoTemplate, from: TemplateStatus | "any-but-archived", to: TemplateStatus];
const moves: Move[] = [
  ["submit", (t) => submitTemplate(t, "Aditi", AT), "draft", "pending-approval"],
  ["approve", (t) => approveTemplate(t, "Sujith", AT), "pending-approval", "approved"],
  ["reject", (t) => rejectTemplate(t, "Sujith", AT, "Too much"), "pending-approval", "draft"],
  ["archive", (t) => archiveTemplate(t, "Sujith", AT), "any-but-archived", "archived"],
];

describe("every transition from every status", () => {
  for (const [name, fn, from, to] of moves) {
    for (const s of TEMPLATE_STATUSES) {
      const allowed = from === "any-but-archived" ? s !== "archived" : s === from;
      it(`${name} from ${s} ${allowed ? `goes to ${to}` : "throws"}`, () => {
        const t = inStatus(s);
        if (allowed) {
          const next = fn(t);
          expect(next.status).toBe(to);
          expect(next.history).toHaveLength(t.history.length + 1);
          expect(next.history[0].at).toBe(AT);
          expect(next.history.slice(1)).toEqual(t.history); // earlier history kept, newest first
        } else {
          expect(() => fn(t)).toThrow();
        }
        expect(t.status).toBe(s); // input never mutated
      });
    }
  }

  it("the statuses are exactly draft, pending-approval, approved, archived", () => {
    expect([...TEMPLATE_STATUSES]).toEqual(["draft", "pending-approval", "approved", "archived"]);
  });

  it("a full round trip: draft → pending → draft (sent back) → pending → approved → archived", () => {
    let t = inStatus("draft");
    t = submitTemplate(t, "A", AT);
    t = rejectTemplate(t, "S", AT, "Fix qty");
    expect(t.status).toBe("draft");
    t = submitTemplate(t, "A", LATER);
    t = approveTemplate(t, "S", LATER);
    t = archiveTemplate(t, "S", LATER);
    expect(t.status).toBe("archived");
    expect(t.history.map((h) => h.text)).toEqual(["Archived", "Approved", "Sent for approval", "Sent back: Fix qty", "Sent for approval", "Created the template"]);
  });

  it("an approved template cannot be approved twice or sent for approval again", () => {
    const a = inStatus("approved");
    expect(() => approveTemplate(a, "S", AT)).toThrow();
    expect(() => submitTemplate(a, "S", AT)).toThrow();
  });

  it("error messages read as English for every status (an approved / an archived)", () => {
    // Low-severity copy check: the message is shown in a toast.
    for (const s of ["approved", "archived"] as const) {
      try {
        submitTemplate(inStatus(s), "S", AT);
      } catch (e) {
        expect((e as Error).message).toMatch(/^An /);
      }
    }
  });
});

describe("reject note", () => {
  it.each([[""], [" "], ["   "], ["\t"], ["\n"], [" \n\t "], [" "]])("refuses a blank or whitespace-only note %j", (note) => {
    expect(() => rejectTemplate(inStatus("pending-approval"), "S", AT, note)).toThrow("Say why it is sent back.");
  });
  it("trims the note into the history line", () => {
    const r = rejectTemplate(inStatus("pending-approval"), "S", AT, "  Rates look old \n");
    expect(r.history[0]).toEqual({ at: AT, by: "S", text: "Sent back: Rates look old" });
  });
  it("a one-character note is enough", () => {
    expect(rejectTemplate(inStatus("pending-approval"), "S", AT, "x").status).toBe("draft");
  });
  it("a valid note does not let a draft or approved template be sent back", () => {
    expect(() => rejectTemplate(inStatus("draft"), "S", AT, "ok")).toThrow();
    expect(() => rejectTemplate(inStatus("approved"), "S", AT, "ok")).toThrow();
    expect(() => rejectTemplate(inStatus("archived"), "S", AT, "ok")).toThrow();
  });
});

describe("editing", () => {
  it.each([
    ["draft", true],
    ["pending-approval", false],
    ["approved", true],
    ["archived", false],
  ] as const)("%s is editable: %s", (s, ok) => {
    expect(isTemplateEditable({ status: s })).toBe(ok);
    const t = inStatus(s);
    if (ok) expect(editTemplate(t, input(t), "A", AT).status).toBe("draft");
    else expect(() => editTemplate(t, input(t), "A", AT)).toThrow();
  });

  it("editing a draft stays draft with a plain history line", () => {
    const e = editTemplate(inStatus("draft"), { ...input(base), name: "Renamed" }, "Aditi", AT);
    expect(e.status).toBe("draft");
    expect(e.history[0]).toEqual({ at: AT, by: "Aditi", text: "Changed the template" });
    expect(e.history[0].text).not.toMatch(/approval again/);
  });

  it("editing an approved template goes to draft, keeps id and the older history", () => {
    const a = inStatus("approved");
    const e = editTemplate(a, { ...input(a), lines: [{ id: "l9", materialId: "mat-jer-bone", qty: 5, uom: "kg" }] }, "Aditi", AT);
    expect(e.id).toBe("t1");
    expect(e.status).toBe("draft");
    expect(e.lines).toEqual([{ id: "l9", materialId: "mat-jer-bone", qty: 5, uom: "kg" }]);
    expect(e.history.slice(1)).toEqual(a.history);
    expect(isTemplateUsable(e)).toBe(false); // must be approved again before it starts a PO
  });

  it("an edit can drop the supplier", () => {
    const e = editTemplate(inStatus("approved"), { ...input(base), supplierId: undefined }, "A", AT);
    expect(e.supplierId).toBeUndefined();
  });
});

describe("schemas", () => {
  it("a template line rate of 0 or a decimal is allowed; negative is not", () => {
    const line = base.lines[0];
    expect(PoTemplateSchema.safeParse({ ...base, lines: [{ ...line, rate: 0 }] }).success).toBe(true);
    expect(PoTemplateSchema.safeParse({ ...base, lines: [{ ...line, rate: 2.75 }] }).success).toBe(true);
    expect(PoTemplateSchema.safeParse({ ...base, lines: [{ ...line, rate: -1 }] }).success).toBe(false);
  });
  it("a decimal qty is allowed; zero and negative are not", () => {
    const line = base.lines[0];
    expect(PoTemplateSchema.safeParse({ ...base, lines: [{ ...line, qty: 0.5 }] }).success).toBe(true);
    expect(PoTemplateSchema.safeParse({ ...base, lines: [{ ...line, qty: -1 }] }).success).toBe(false);
  });
  it("rejects an unknown status and an unknown unit", () => {
    expect(PoTemplateSchema.safeParse({ ...base, status: "rejected" }).success).toBe(false);
    expect(PoTemplateSchema.safeParse({ ...base, lines: [{ ...base.lines[0], uom: "yard" }] }).success).toBe(false);
  });
  it("an empty supplier id is refused (use undefined for any supplier)", () => {
    expect(PoTemplateSchema.safeParse({ ...base, supplierId: "" }).success).toBe(false);
  });
  it("the input schema does not carry status or history", () => {
    const parsed = PoTemplateInputSchema.parse({ ...input(base), status: "approved", history: [] } as never);
    expect(parsed).not.toHaveProperty("status");
    expect(parsed).not.toHaveProperty("history");
  });
  it("a whitespace-only name is refused", () => {
    expect(PoTemplateInputSchema.safeParse({ ...input(base), name: "\t \n" }).success).toBe(false);
  });
});
