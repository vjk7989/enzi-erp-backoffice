// E32.5 edges: the corrective action seed fits its schema and points only at records that exist.
import { canOwnAction, CorrectiveActionSchema } from "@enzi/domain/production/corrective-action";

import inspections from "./making/inspections.json";
import orders from "./making/production-orders.json";
import seed from "./making/corrective-actions.json";
import pos from "./buying/purchase-orders.json";
import suppliers from "./suppliers.json";
import users from "./users.json";

const STAMP = "2026-01-01T00:00:00.000Z";
const rows = seed.map((s) => CorrectiveActionSchema.parse({ ...s, createdAt: STAMP, updatedAt: STAMP }));

describe("corrective action seed", () => {
  it("ids and numbers are unique, and suppliers and owners exist and may own one", () => {
    expect(rows.length).toBeGreaterThan(0);
    expect(new Set(rows.map((a) => a.number)).size).toBe(rows.length);
    for (const a of rows) {
      expect(a.number.toLowerCase(), a.id).toBe(a.id);
      expect(suppliers.some((s) => s.id === a.supplierId), a.id).toBe(true);
      expect(canOwnAction(users.find((u) => u.id === a.ownerId) as Parameters<typeof canOwnAction>[0]), a.id).toBe(true);
    }
  });

  it("every source is a failed inspection of the same supplier", () => {
    const sourced = rows.filter((a) => a.source);
    expect(sourced.length).toBeGreaterThan(0);
    for (const a of sourced) {
      expect(a.source!.type, a.id).toBe("inspection");
      const insp = inspections.find((i) => i.id === a.source!.id)!;
      expect(insp.status, a.id).toBe("failed");
      const poId = insp.poId ?? orders.find((o) => o.id === insp.productionOrderId)!.poId;
      expect(pos.find((p) => p.id === poId)!.supplierId, a.id).toBe(a.supplierId);
    }
  });

  it("what is done or closed says what was fixed, and history is in time order", () => {
    for (const a of rows) {
      expect(!!a.fix, a.id).toBe(a.status !== "open");
      const at = a.history.map((h) => h.at);
      expect(at, a.id).toEqual([...at].sort());
    }
  });
});
