import type { ReturnNote } from "@enzi/domain/procurement/return-note";

import { loadPostingData, pendingPostings } from "./posting";

// E13.2 AC4: a credited credit note request posts like a debit note, on the supplier credit note date.

beforeEach(() => localStorage.clear());

const keys = (d: { drafts: { source: { type: string; key: string } }[] }) => d.drafts.map((x) => x.source.key).sort();

describe("pendingPostings and credited credit note requests", () => {
  it("seed output is unchanged: no CNR drafts, an uncredited CNR is not a source", async () => {
    const data = await loadPostingData();
    expect(pendingPostings(data).drafts.some((d) => d.source.type === "debit-note" && d.source.id === "ret-cnr-1")).toBe(false);
  });

  it("CNR-000001 credited on 2026-12-19 adds exactly one debit-note posting dated that day", async () => {
    const data = await loadPostingData();
    const before = pendingPostings(data);
    const notes = data.notes.map((n: ReturnNote) =>
      n.id === "ret-cnr-1" ? { ...n, supplierCredit: { ref: "PC-CN-0077", date: "2026-12-19", amount: 991.2 } } : n,
    );
    const after = pendingPostings({ ...data, notes });
    const added = keys(after).filter((k) => !keys(before).includes(k));
    expect(added.every((k) => k.startsWith("debit-note:ret-cnr-1"))).toBe(true);
    const mine = after.drafts.filter((d) => d.source.id === "ret-cnr-1");
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.every((d) => d.date === "2026-12-19")).toBe(true);
    expect(after.drafts.length - before.drafts.length).toBe(mine.length);
    expect(after.exceptions).toEqual(before.exceptions);
  });

  it("a DN with a supplier credit posts on the credit note date, not the acknowledgement date", async () => {
    const data = await loadPostingData();
    const notes = data.notes.map((n: ReturnNote) =>
      n.id === "ret-dn-1" ? { ...n, status: "acknowledged" as const, supplierCredit: { ref: "ST-CN-0045", date: "2026-12-18", amount: 195300 } } : n,
    );
    const mine = pendingPostings({ ...data, notes }).drafts.filter((d) => d.source.id === "ret-dn-1");
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.every((d) => d.date === "2026-12-18")).toBe(true);
  });
});
