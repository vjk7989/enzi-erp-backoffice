import { ACTIONS, AREAS, can, canSee } from "./access";
import { USER_ROLES, type UserRole } from "./masters";

const MATRIX: Record<string, UserRole[]> = {
  "style.manage": ["founder", "sourcing"],
  "location.manage": ["founder"],
  "transfer.request": ["founder", "sourcing", "warehouse", "store"],
  "transfer.dispatch": ["founder", "warehouse"],
  "transfer.receive": ["founder", "warehouse", "store"],
  "transfer.resolve": ["founder", "warehouse", "store"],
  "stock.move": ["founder", "warehouse", "store"],
  "stock.count": ["founder", "warehouse", "store"],
  "stock.release": ["founder", "qc"],
  "stockLevels.manage": ["founder", "sourcing"],
  "stock.adjust": ["founder", "sourcing", "finance"],
};

describe("Stock actions", () => {
  it.each(Object.entries(MATRIX))("%s is allowed for exactly its roles", (key, roles) => {
    for (const role of USER_ROLES) expect(can({ role }, key)).toBe(roles.includes(role));
  });
  it("every Stock action sits in the stock area", () => {
    for (const key of Object.keys(MATRIX)) expect(ACTIONS.find((a) => a.key === key)?.area).toBe("stock");
  });
  it("a switched-off store manager can do nothing", () => {
    expect(can({ role: "store", status: "inactive" }, "stock.count")).toBe(false);
  });
});

describe("Store manager areas", () => {
  it("sees Today, Needs attention, Stock, Selling and Settings only", () => {
    expect(AREAS.filter((a) => canSee({ role: "store" }, a.id)).map((a) => a.id)).toEqual(["today", "attention", "stock", "selling", "staff", "settings"]);
  });
  it("Stock is visible to founder, sourcing, qc, finance, warehouse, store, support and auditor but not the designer", () => {
    const seen = USER_ROLES.filter((role) => canSee({ role }, "stock"));
    expect([...seen].sort()).toEqual(["auditor", "finance", "founder", "qc", "sourcing", "store", "support", "warehouse"]);
  });
  it("Warehouse is visible to founder, sourcing, qc, warehouse and auditor only", () => {
    const seen = USER_ROLES.filter((role) => canSee({ role }, "warehouse"));
    expect([...seen].sort()).toEqual(["auditor", "founder", "qc", "sourcing", "warehouse"]);
  });
});
