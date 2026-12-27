import { describe, expect, it } from "vitest";
import type { Actor, PurchaseOrder } from "../procurement/purchase-order";
import { issueMaterials, issueMovements } from "../procurement/work-order";
import { rollsProblem, type Receipt } from "../procurement/receipt";
import type { Movement, NewMovement } from "./ledger";
import { lineQcFromStock, receiptMovements, receiptStock } from "./receipt-stock";
import { receiptRolls, rollCode, rollDecision, rollIssueProblem, rollRows, shadeNote } from "./roll";

const actor = (role: Actor["role"]): Actor => ({ id: `u-${role}`, name: role, role });
const fabric = { id: "mat-fab", name: "Jersey", kind: "fabric" as const };
const AT = "2026-12-10T00:00:00.000Z";

const receipt = (rolls: { qty: number; dyeLot: string; shade?: string }[] = [{ qty: 100, dyeLot: "DL-118", shade: "A" }, { qty: 100, dyeLot: "DL-118", shade: "A" }, { qty: 100, dyeLot: "DL-121", shade: "B" }]): Receipt => ({
  id: "rcp-20",
  createdAt: "t",
  updatedAt: "t",
  number: "GRN-000020",
  status: "posted",
  poId: "po1",
  locationId: "loc-bhiwandi",
  receivedOn: "2026-12-10",
  receivedBy: "x",
  notes: "",
  lines: [{ poLineId: "a", materialId: "mat-fab", uom: "m", qty: 300, qc: "awaiting-inspection", rolls }],
  history: [],
});

const stamp = (m: NewMovement, i: number): Movement => ({ ...m, id: `m${i}`, createdAt: "t", updatedAt: "t" });
const ledgerOf = (...batches: NewMovement[][]): Movement[] => batches.flat().map(stamp);
const posted = () => receiptMovements(receipt(), "co-in", [fabric], "Rajesh", AT);

describe("rolls on a receipt", () => {
  it("posts one awaiting-inspection movement per roll with the roll code as lot", () => {
    const out = posted();
    expect(out.map((m) => [m.skuId, m.qty, m.state, m.lotId, m.refId])).toEqual([
      ["mat-fab", 100, "awaiting-inspection", "GRN-000020-01", "rcp-20"],
      ["mat-fab", 100, "awaiting-inspection", "GRN-000020-02", "rcp-20"],
      ["mat-fab", 100, "awaiting-inspection", "GRN-000020-03", "rcp-20"],
    ]);
  });

  it("keeps a fabric line without rolls as one ready movement with no lot", () => {
    const r = receipt([]);
    const out = receiptMovements({ id: r.id, lines: r.lines, locationId: r.locationId }, "co-in", [fabric], "R", AT);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ state: "ready", qty: 300 });
    expect(out[0]!.lotId).toBeUndefined();
  });

  it("pads roll codes and numbers across lines", () => {
    expect(rollCode("GRN-1", 3)).toBe("GRN-1-03");
    expect(rollCode("GRN-1", 100)).toBe("GRN-1-100");
    const r = receipt();
    r.lines.push({ poLineId: "b", materialId: "mat-fab", uom: "m", qty: 50, qc: "awaiting-inspection", rolls: [{ qty: 50, dyeLot: "X" }] });
    expect(receiptRolls(r).map((x) => x.code).at(-1)).toBe("GRN-000020-04");
  });

  it("refuses roll totals and quantities with the exact sentences", () => {
    const line = receipt().lines[0]!;
    expect(rollsProblem({ ...line, rolls: [{ qty: 100, dyeLot: "a" }, { qty: 100, dyeLot: "a" }, { qty: 50, dyeLot: "a" }] })).toBe("The rolls add up to 250 m, not the 300 m received.");
    expect(rollsProblem({ ...line, rolls: [{ qty: 40.0005, dyeLot: "a" }] })).toBe("Enter a quantity above 0 for roll 1, with at most 3 decimals.");
    expect(rollsProblem({ ...line, uom: "roll", rolls: [] })).toBeNull();
    expect(rollsProblem({ ...line, uom: "roll", rolls: [{ qty: 300, dyeLot: "a" }] })).toBe("Count this line in m or kg to record its rolls.");
    expect(rollsProblem({ ...line, rolls: [{ qty: 300, dyeLot: " " }] })).toBe("Enter the dye lot of roll 1.");
  });
});

describe("roll quality check and view", () => {
  it("passes, holds and passes again; refuses a repeat and a warehouse user", () => {
    let ledger = ledgerOf(posted());
    const rows = () => rollRows({ receipts: [receipt()], ledger, pos: [] });
    const decide = (code: string, to: "ready" | "held" | "rejected", role: Actor["role"] = "qc") => {
      const row = rows().find((r) => r.code === code)!;
      ledger = ledgerOf(ledger, rollDecision(row, to, actor(role), AT, ledger, { defectTypeId: "def-stain" }));
    };
    const qc = () => lineQcFromStock(receiptStock(ledger, "rcp-20"), ["mat-fab"]);
    decide("GRN-000020-01", "ready");
    decide("GRN-000020-03", "ready");
    decide("GRN-000020-02", "held");
    expect(qc()).toBe("held");
    decide("GRN-000020-02", "ready");
    expect(qc()).toBe("passed");
    expect(() => decide("GRN-000020-01", "ready")).toThrow("Roll GRN-000020-01 is ready, so it cannot be passed.");
    expect(() => decide("GRN-000020-01", "held", "warehouse")).toThrow("Only quality control or the founder can pass, hold or reject a roll.");
  });
});

describe("issue by roll", () => {
  const po = (): PurchaseOrder =>
    ({
      id: "po2",
      number: "PO-IN-000222",
      companyId: "co-in",
      kind: "job-work",
      status: "sent",
      lines: [{ id: "l", qty: 1200 }],
      components: [{ materialId: "mat-fab", qtyPerUnit: 0.22, uom: "m" }],
      issues: [],
      history: [],
    }) as unknown as PurchaseOrder;

  it("writes the lot on the out-leg only, keeps it on the record and sums the 5% rule per material", () => {
    const lines = [{ materialId: "mat-fab", qty: 100, lotId: "GRN-000020-01" }, { materialId: "mat-fab", qty: 70, lotId: "GRN-000020-03" }, { materialId: "mat-fab", qty: 70 }];
    const moves = issueMovements(po(), lines.slice(0, 1), "loc-bhiwandi", "loc-factory", "R", AT);
    expect(moves[0]!.lotId).toBe("GRN-000020-01");
    expect(moves[1]!.lotId).toBe("GRN-000020-01"); // the roll keeps its number at the factory (ADR-252)
    const next = issueMaterials(po(), lines, actor("warehouse"), AT);
    expect(next.issues![0]!.lines.map((l) => l.lotId)).toEqual(["GRN-000020-01", "GRN-000020-03", undefined]);
    expect(() => issueMaterials(po(), [{ materialId: "mat-fab", qty: 280, lotId: "GRN-000020-01" }], actor("warehouse"), AT)).toThrow("5%");
  });

  it("shows used-up and issued-to, and refuses by state and quantity", () => {
    let ledger = ledgerOf(posted());
    const row = (c: string) => rollRows({ receipts: [receipt()], ledger, pos: [] }).find((r) => r.code === c)!;
    ledger = ledgerOf(ledger, rollDecision(row("GRN-000020-01"), "ready", actor("qc"), AT, ledger), rollDecision(row("GRN-000020-03"), "ready", actor("qc"), AT, ledger));
    ledger = ledgerOf(ledger, issueMovements(po(), [{ materialId: "mat-fab", qty: 100, lotId: "GRN-000020-01" }, { materialId: "mat-fab", qty: 70, lotId: "GRN-000020-03" }], "loc-bhiwandi", "loc-factory", "R", AT));
    const issued = issueMaterials(po(), [{ materialId: "mat-fab", qty: 100, lotId: "GRN-000020-01" }], actor("warehouse"), AT);
    const rows = rollRows({ receipts: [receipt()], ledger, pos: [issued] });
    expect(rows.find((r) => r.code === "GRN-000020-01")).toMatchObject({ state: "used-up", left: 0 });
    expect(rows.find((r) => r.code === "GRN-000020-01")!.issuedTo[0]).toMatchObject({ poId: "po2", qty: 100, by: "warehouse" });
    expect(rows.find((r) => r.code === "GRN-000020-03")).toMatchObject({ state: "ready", left: 30 });
    expect(rollIssueProblem(rows[2], "GRN-000020-03", 40)).toBe("Roll GRN-000020-03 has 30 m left; issue at most that.");
    expect(rollIssueProblem(rows[0], "GRN-000020-01", 1)).toBe("Roll GRN-000020-01 has no stock left.");
    expect(rollIssueProblem(rows[1], "GRN-000020-02", 1)).toBe("Roll GRN-000020-02 is waiting for inspection, so it cannot be issued.");
  });

  it("notes 2 shades and nothing for 1", () => {
    expect(shadeNote([{ shade: "B", dyeLot: "x" }, { dyeLot: "A1" }])).toBe("Rolls of 2 shades: A1, B. Ask the factory to cut each shade separately.");
    expect(shadeNote([{ dyeLot: "x" }, { dyeLot: "x" }])).toBeNull();
  });
});

describe("rolls kept in another unit", () => {
  it("reads in the stock unit, keeps the metres measured, and refuses in that unit", () => {
    const r = receipt([{ qty: 100, dyeLot: "A" }]);
    r.lines = [{ ...r.lines[0]!, qty: 100, stock: { qty: 21.739, uom: "kg" }, rolls: [{ qty: 100, stockQty: 21.739, dyeLot: "A" }] }];
    const posted = ledgerOf(receiptMovements(r, "co-in", [fabric], "R", AT));
    const ledger = ledgerOf(posted, rollDecision(rollRows({ receipts: [r], ledger: posted, pos: [] })[0]!, "ready", actor("qc"), AT, posted));
    const [row] = rollRows({ receipts: [r], ledger, pos: [] });
    expect(row).toMatchObject({ received: 21.739, uom: "kg", left: 21.739, measured: { qty: 100, uom: "m" } });
    expect(rollIssueProblem(row, row!.code, 30)).toBe("Roll GRN-000020-01 has 21.739 kg left; issue at most that.");
  });

  it("has no measured figure when nothing was converted", () => {
    expect(rollRows({ receipts: [receipt()], ledger: ledgerOf(posted()), pos: [] })[0]).not.toHaveProperty("measured");
  });
});
