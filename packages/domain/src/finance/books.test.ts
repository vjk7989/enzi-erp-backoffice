import { describe, expect, it } from "vitest";

import { account, bookProblem, confirmSetting, STARTER_CHART, type Book } from "./books";

const book: Book = {
  companyId: "co-in",
  currency: "INR",
  fiscalStartMonth: 4,
  status: "active",
  settings: [{ key: "transferMarkupPct", value: 10, status: "placeholder" }],
};
const fin = { id: "u1", name: "Fin", role: "finance" } as const;

describe("chart", () => {
  it("has 38 unique codes", () => {
    expect(STARTER_CHART).toHaveLength(42);
    expect(new Set(STARTER_CHART.map((c) => c.code)).size).toBe(42);
  });
  it("looks up and refuses", () => {
    expect(account("2100")).toMatchObject({ name: "GRNI", type: "liability", normal: "credit" });
    expect(account("5000").normal).toBe("debit");
    expect(account("4050")).toMatchObject({ type: "income", normal: "debit" });
    expect(Object.isFrozen(STARTER_CHART)).toBe(true);
    expect(Object.isFrozen(STARTER_CHART[0])).toBe(true);
    expect(() => account("9999")).toThrow("not in the chart");
  });
});

describe("bookProblem", () => {
  it("refuses a draft book only", () => {
    expect(bookProblem({ ...book, status: "draft" })).toBe("This book is not set up.");
    expect(bookProblem(book)).toBeUndefined();
  });
});

describe("confirmSetting", () => {
  it("confirms with by/on", () => {
    const r = confirmSetting(book, "transferMarkupPct", 12, fin, " per CA ", "2026-12-14");
    expect(r).toMatchObject({ ok: true });
    if (r.ok) expect(r.patch.settings[0]).toMatchObject({ value: 12, status: "confirmed", confirmedBy: "Fin", confirmedOn: "2026-12-14", note: "per CA" });
  });
  it("adds a missing key", () => {
    const r = confirmSetting(book, "importIgstRecoverable", true, fin, "ok", "2026-12-14");
    if (r.ok) expect(r.patch.settings).toHaveLength(2);
  });
  it("validates the value", () => {
    expect(confirmSetting(book, "transferMarkupPct", 101, fin, "n", "2026-12-14").ok).toBe(false);
    expect(confirmSetting(book, "transferMarkupPct", NaN, fin, "n", "2026-12-14").ok).toBe(false);
    expect(confirmSetting(book, "transferMarkupPct", true, fin, "n", "2026-12-14").ok).toBe(false);
    expect(confirmSetting(book, "importIgstRecoverable", 1, fin, "n", "2026-12-14").ok).toBe(false);
  });
  it("refuses other roles, blank note, bad date", () => {
    expect(confirmSetting(book, "transferMarkupPct", 12, { ...fin, role: "sourcing" }, "n", "2026-12-14").ok).toBe(false);
    expect(confirmSetting(book, "transferMarkupPct", 12, fin, "  ", "2026-12-14").ok).toBe(false);
    expect(confirmSetting(book, "transferMarkupPct", 12, fin, "n", "2026-02-30").ok).toBe(false);
  });
});
