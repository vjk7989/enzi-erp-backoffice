import { describe, expect, it } from "vitest";
import { poTracking } from "./aggregate";

const f = { from: "2026-01-01", to: "2026-12-31", companyId: "" };
const po = (lines: object[]) => ({ id: "p", number: "P", status: "closed", companyId: "co-in", supplierId: "s", orderDate: "2026-11-01", lines }) as never;

describe("poTracking with cancelled quantity", () => {
  it("pending is ordered − received − cancelled and a cancelled line is never late", () => {
    const rows = poTracking(
      [po([{ id: "a", materialId: "m", qty: 100, receivedQty: 30, cancelledQty: 70, dueDate: "2026-01-05" }, { id: "b", materialId: "m", qty: 100, receivedQty: 30, cancelledQty: 20, dueDate: "2026-01-05" }])],
      "2026-12-10",
      f,
    );
    expect(rows.map((r) => [r.cancelled, r.pending, r.late])).toEqual([[70, 0, false], [20, 50, true]]);
  });
});
