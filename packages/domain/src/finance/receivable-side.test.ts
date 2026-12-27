import { describe, expect, it } from "vitest";

import { ageingOf } from "./payables";
import { runningStatement } from "./vendor-statement";

describe("ageing and statement for the customer side", () => {
  it("shows money received in advance as a negative amount under Not due", () => {
    const [inr] = ageingOf(
      [
        { partyId: "c1", currency: "INR", due: "2026-12-01", minor: 500 },
        { partyId: "c1", currency: "INR", due: "2026-12-27", minor: -200 },
      ],
      "2026-12-27",
    );
    expect(inr!.parties).toEqual([{ partyId: "c1", notDue: -200, d1to30: 500, d31to60: 0, d61to90: 0, d90plus: 0, total: 300 }]);
  });

  it("raises the balance on the debit side", () => {
    const s = runningStatement(
      [
        { date: "2026-11-30", debit: 100, credit: 0 },
        { date: "2026-12-01", debit: 50, credit: 0 },
        { date: "2026-12-02", debit: 0, credit: 120 },
      ],
      "2026-12-01",
      "2026-12-31",
      "debit",
    );
    expect([s.opening, ...s.rows.map((r) => r.balance), s.closing]).toEqual([100, 150, 30, 30]);
  });
});
