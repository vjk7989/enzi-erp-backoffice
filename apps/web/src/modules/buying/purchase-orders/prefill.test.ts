import { describe, expect, it } from "vitest";
import quotes from "@/src/data/seed/buying/quote-requests.json";
import requisitions from "@/src/data/seed/buying/requisitions.json";
import { addDays, prefillFromQuote, prefillFromRequisition } from "./prefill";

const stamp = { createdAt: "t", updatedAt: "t" };

describe("addDays", () => {
  it("moves along the calendar across months and years", () => {
    expect(addDays("2026-12-10", 25)).toBe("2027-01-04");
    expect(addDays("2026-02-27", 2)).toBe("2026-03-01");
    expect(addDays("2026-12-10", 0)).toBe("2026-12-10");
  });
});

describe("prefillFromQuote", () => {
  const rfq = { ...quotes.find((q) => q.id === "rfq-004")!, ...stamp } as never;
  it("takes the awarded supplier's currency, rates and lead time", () => {
    const p = prefillFromQuote(rfq, "2026-12-10", "Net 30 days after delivery")!;
    expect(p).toMatchObject({ supplierId: "sup-kavya", currency: "INR", fxRate: 1, paymentTerms: "Net 30 days after delivery", skipped: 0 });
    expect(p.lines).toEqual([{ materialId: "mat-twl-stone", qty: 700, uom: "m", rate: 298, dueDate: "2027-01-04" }]);
  });
  it("is nothing without an awarded quote", () => {
    expect(prefillFromQuote({ ...(rfq as object), awardedSupplierId: undefined } as never, "2026-12-10")).toBeUndefined();
  });
});

describe("prefillFromRequisition", () => {
  it("copies material lines due on the needed-by date and counts free-text lines as skipped", () => {
    const req = { ...requisitions.find((r) => r.id === "req-001")!, ...stamp } as never;
    const p = prefillFromRequisition(req);
    expect(p.lines).toHaveLength(1);
    expect(p.skipped).toBe(1);
    expect(p.lines[0].dueDate).toBe((req as { neededBy: string }).neededBy);
  });
});
