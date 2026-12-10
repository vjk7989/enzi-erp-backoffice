import { describe, expect, it } from "vitest";
import { approveTemplate, archiveTemplate, editTemplate, isTemplateEditable, isTemplateUsable, PoTemplateSchema, rejectTemplate, submitTemplate, type PoTemplate } from "./po-template";

const draft: PoTemplate = {
  id: "t1", createdAt: "x", updatedAt: "x", name: "Jersey restock", supplierId: "sup-shree", companyId: "co-in", currency: "INR",
  lines: [{ id: "l1", materialId: "mat-jer-ember", qty: 100, uom: "kg", rate: 312 }], notes: "", status: "draft", history: [],
};
const AT = "2026-12-10T09:00:00.000Z";
const pending = submitTemplate(draft, "Aditi", AT);
const approved = approveTemplate(pending, "Sujith", AT);

describe("template transitions", () => {
  it("submit moves a draft to pending approval and logs it", () => {
    expect(pending.status).toBe("pending-approval");
    expect(pending.history[0]).toEqual({ at: AT, by: "Aditi", text: "Sent for approval" });
  });
  it("approve moves pending to approved; newest history first", () => {
    expect(approved.status).toBe("approved");
    expect(approved.history.map((h) => h.text)).toEqual(["Approved", "Sent for approval"]);
  });
  it("reject needs a note and returns to draft with the note in the history", () => {
    expect(() => rejectTemplate(pending, "Sujith", AT, "  ")).toThrow();
    const r = rejectTemplate(pending, "Sujith", AT, "Rates look old");
    expect(r.status).toBe("draft");
    expect(r.history[0].text).toBe("Sent back: Rates look old");
  });
  it("rejects moves from the wrong state", () => {
    expect(() => approveTemplate(draft, "S", AT)).toThrow();
    expect(() => submitTemplate(pending, "S", AT)).toThrow();
    expect(() => rejectTemplate(draft, "S", AT, "no")).toThrow();
  });
  it("archives from any state but archived", () => {
    for (const t of [draft, pending, approved]) expect(archiveTemplate(t, "S", AT).status).toBe("archived");
    expect(() => archiveTemplate(archiveTemplate(draft, "S", AT), "S", AT)).toThrow();
  });
  it("editing an approved template makes it a draft needing approval again", () => {
    const e = editTemplate(approved, { ...draft, name: "New name" }, "Aditi", AT);
    expect(e.status).toBe("draft");
    expect(e.name).toBe("New name");
    expect(e.history[0].text).toMatch(/approval again/);
    expect(e.history).toHaveLength(approved.history.length + 1);
  });
  it("pending and archived templates cannot be edited", () => {
    expect(() => editTemplate(pending, draft, "A", AT)).toThrow();
    expect(() => editTemplate(archiveTemplate(draft, "S", AT), draft, "A", AT)).toThrow();
    expect([draft, approved, pending].map(isTemplateEditable)).toEqual([true, true, false]);
  });
  it("only an approved template can start a PO", () => {
    expect([draft, pending, approved, archiveTemplate(approved, "S", AT)].map(isTemplateUsable)).toEqual([false, false, true, false]);
  });
  it("does not mutate its input", () => {
    expect(draft.status).toBe("draft");
    expect(draft.history).toEqual([]);
  });
});

describe("PoTemplateSchema", () => {
  it("allows no supplier and an empty rate, but needs a line and a name", () => {
    expect(PoTemplateSchema.safeParse({ ...draft, supplierId: undefined, lines: [{ ...draft.lines[0], rate: undefined }] }).success).toBe(true);
    expect(PoTemplateSchema.safeParse({ ...draft, lines: [] }).success).toBe(false);
    expect(PoTemplateSchema.safeParse({ ...draft, name: " " }).success).toBe(false);
    expect(PoTemplateSchema.safeParse({ ...draft, lines: [{ ...draft.lines[0], qty: 0 }] }).success).toBe(false);
  });
});
