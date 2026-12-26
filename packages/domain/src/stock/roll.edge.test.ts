// E4.1 edge tests (fabric rolls domain): R1-R5 of docs/bmad/epics/e4-fabric-rolls.md, from the diff and the AC only.
import { describe, expect, it } from "vitest";
import type { Actor, PurchaseOrder } from "../procurement/purchase-order";
import { receiptProblems, rollsProblem, type Receipt, type ReceiptLine } from "../procurement/receipt";
import { issueMaterials, issueMovements } from "../procurement/work-order";
import type { Movement, NewMovement } from "./ledger";
import { receiptMovements } from "./receipt-stock";
import { receiptRolls, rollCode, rollDecision, rollIssueProblem, rollRows, shadeNote, type RollRow } from "./roll";

const AT = "2026-12-10T00:00:00.000Z";
const actor = (role: Actor["role"]): Actor => ({ id: `u-${role}`, name: `${role}-user`, role });
const fabric = { id: "mat-fab", name: "Ember jersey", kind: "fabric" as const };
const fabric2 = { id: "mat-fab2", name: "Rib", kind: "fabric" as const };
const trim = { id: "mat-trim", name: "Button", kind: "trim" as const };
const packaging = { id: "mat-pack", name: "Polybag", kind: "packaging" as const };
const materials = [fabric, fabric2, trim, packaging];

type Roll = { qty: number; dyeLot: string; shade?: string };
const line = (materialId: string, qty: number, rolls?: Roll[], uom: ReceiptLine["uom"] = "m", poLineId = "pl-1"): ReceiptLine => ({
  poLineId,
  materialId,
  uom,
  qty,
  qc: "awaiting-inspection",
  ...(rolls ? { rolls } : {}),
});
const EXAMPLE: Roll[] = [
  { qty: 100, dyeLot: "DL-118", shade: "A" },
  { qty: 100, dyeLot: "DL-118", shade: "A" },
  { qty: 100, dyeLot: "DL-121", shade: "B" },
];
const receipt = (lines: ReceiptLine[] = [line("mat-fab", 300, EXAMPLE)], status: Receipt["status"] = "posted"): Receipt => ({
  id: "rcp-20",
  createdAt: "t",
  updatedAt: "t",
  number: "GRN-000020",
  status,
  poId: "po-218",
  locationId: "loc-bhiwandi",
  receivedOn: "2026-12-10",
  receivedBy: "x",
  notes: "",
  lines,
  history: [],
});
let seq = 0;
const ledgerOf = (...batches: NewMovement[][]): Movement[] => batches.flat().map((m) => ({ id: `m${seq++}`, createdAt: "t", updatedAt: "t", ...m }) as Movement);
const post = (r: Receipt = receipt()) => receiptMovements(r, "co-in", materials, "Rajesh", AT);
const rowOf = (ledger: Movement[], code: string, pos: PurchaseOrder[] = [], r: Receipt = receipt()): RollRow => rollRows({ receipts: [r], ledger, pos }).find((x) => x.code === code)!;
const WO = (): PurchaseOrder =>
  ({
    id: "po-222",
    number: "PO-IN-000222",
    companyId: "co-in",
    kind: "job-work",
    status: "sent",
    lines: [{ id: "l", qty: 1200 }],
    components: [{ materialId: "mat-fab", qtyPerUnit: 0.22, uom: "m" }],
    issues: [],
    history: [],
  }) as unknown as PurchaseOrder;

describe("R1 rolls on a fabric receipt line", () => {
  const roll2 = (r: Roll, qty = 100 + r.qty) => rollsProblem(line("mat-fab", qty, [{ qty: 100, dyeLot: "DL-1" }, r]));

  it("checks the unit first: a roll or pcs line is refused even when its rolls are also bad", () => {
    expect(rollsProblem(line("mat-fab", 300, [{ qty: 0, dyeLot: "" }], "roll"))).toBe("Count this line in m or kg to record its rolls.");
    expect(rollsProblem(line("mat-fab", 300, [{ qty: 300, dyeLot: "a" }], "pcs"))).toBe("Count this line in m or kg to record its rolls.");
    expect(rollsProblem(line("mat-fab", 12.5, [{ qty: 12.5, dyeLot: "a" }], "kg"))).toBeNull();
  });

  it("refuses a roll quantity of 0, below 0 or with 4 decimals, naming its 1-based place; 3 decimals pass", () => {
    const qtySentence = "Enter a quantity above 0 for roll 2, with at most 3 decimals.";
    expect(roll2({ qty: 0, dyeLot: "DL-1" }, 100)).toBe(qtySentence);
    expect(roll2({ qty: -5, dyeLot: "DL-1" }, 95)).toBe(qtySentence);
    expect(roll2({ qty: 40.0005, dyeLot: "DL-1" })).toBe(qtySentence);
    expect(roll2({ qty: 0.001, dyeLot: "DL-1" })).toBeNull();
    // quantity is checked before the dye lot of the same roll
    expect(roll2({ qty: 0, dyeLot: "" }, 100)).toBe(qtySentence);
  });

  it("trims the dye lot: blank is refused, 20 characters pass, 21 are refused", () => {
    expect(roll2({ qty: 50, dyeLot: "   " })).toBe("Enter the dye lot of roll 2.");
    expect(roll2({ qty: 50, dyeLot: `  ${"D".repeat(20)}  ` })).toBeNull();
    expect(roll2({ qty: 50, dyeLot: "D".repeat(21) })).toBe("Use 20 characters or fewer for the dye lot of roll 2.");
  });

  it("trims the optional shade: 10 characters pass, 11 are refused, blank is fine", () => {
    expect(roll2({ qty: 50, dyeLot: "DL-2", shade: ` ${"S".repeat(10)} ` })).toBeNull();
    expect(roll2({ qty: 50, dyeLot: "DL-2", shade: "S".repeat(11) })).toBe("Use 10 characters or fewer for the shade of roll 2.");
    expect(roll2({ qty: 50, dyeLot: "DL-2", shade: "   " })).toBeNull();
  });

  it("gives the sum sentence with en-IN grouping, and accepts a 3-decimal split that adds up", () => {
    expect(rollsProblem(line("mat-fab", 300, [{ qty: 100, dyeLot: "a" }, { qty: 100, dyeLot: "a" }, { qty: 50, dyeLot: "a" }]))).toBe(
      "The rolls add up to 250 m, not the 300 m received.",
    );
    expect(rollsProblem(line("mat-fab", 150000, [{ qty: 120000.5, dyeLot: "a" }], "kg"))).toBe("The rolls add up to 1,20,000.5 kg, not the 1,50,000 kg received.");
    expect(rollsProblem(line("mat-fab", 100, [{ qty: 33.333, dyeLot: "a" }, { qty: 33.333, dyeLot: "a" }, { qty: 33.334, dyeLot: "a" }]))).toBeNull();
  });

  it("treats no rolls and [] as no rolls, and receiptProblems surfaces a roll sentence", () => {
    expect(rollsProblem(line("mat-fab", 300))).toBeNull();
    expect(rollsProblem(line("mat-fab", 300, []))).toBeNull();
    const po = { id: "po-218", number: "PO-IN-000218", status: "confirmed", lines: [{ id: "pl-1", qty: 800, uom: "m", tolerancePct: 0, receivedQty: 0 }] } as unknown as PurchaseOrder;
    const draft = receipt([line("mat-fab", 300, [{ qty: 100, dyeLot: "a" }, { qty: 150, dyeLot: "a" }])], "draft");
    expect(receiptProblems(draft, po, { role: "warehouse" })).toEqual(["The rolls add up to 250 m, not the 300 m received."]);
    expect(receiptProblems(receipt([line("mat-fab", 300, [])], "draft"), po, { role: "warehouse" })).toEqual([]);
  });
});

describe("R2 roll codes and posting", () => {
  it("pads codes to 2 digits and goes to 3 digits from 100", () => {
    expect([1, 9, 10, 99, 100, 101].map((n) => rollCode("GRN-000020", n))).toEqual([
      "GRN-000020-01",
      "GRN-000020-09",
      "GRN-000020-10",
      "GRN-000020-99",
      "GRN-000020-100",
      "GRN-000020-101",
    ]);
  });

  it("posts the worked example: one awaiting-inspection movement per roll, unbinned, owned by the PO company", () => {
    const out = post();
    expect(out).toHaveLength(3);
    for (const [i, m] of out.entries()) {
      expect(m).toMatchObject({ skuId: "mat-fab", qty: 100, state: "awaiting-inspection", kind: "receipt", lotId: `GRN-000020-0${i + 1}`, ownerId: "co-in", locationId: "loc-bhiwandi", refType: "receipt", refId: "rcp-20" });
      expect(m.binId).toBeUndefined();
    }
  });

  it("numbers rolls across lines and leaves fabric without rolls, trims and packaging as ready with no lot", () => {
    const r = receipt([
      line("mat-fab", 300, EXAMPLE, "m", "pl-1"),
      line("mat-fab2", 50, [], "m", "pl-2"),
      line("mat-trim", 200, undefined, "pcs", "pl-3"),
      line("mat-fab2", 80, [{ qty: 30, dyeLot: "R-1" }, { qty: 50, dyeLot: "R-2" }], "kg", "pl-4"),
      line("mat-pack", 500, undefined, "pcs", "pl-5"),
    ]);
    expect(receiptRolls(r).map((x) => [x.code, x.lineIndex])).toEqual([
      ["GRN-000020-01", 0],
      ["GRN-000020-02", 0],
      ["GRN-000020-03", 0],
      ["GRN-000020-04", 3],
      ["GRN-000020-05", 3],
    ]);
    const out = post(r);
    const lots = out.filter((m) => m.lotId);
    expect(lots.map((m) => [m.skuId, m.lotId, m.qty, m.state])).toEqual([
      ["mat-fab", "GRN-000020-01", 100, "awaiting-inspection"],
      ["mat-fab", "GRN-000020-02", 100, "awaiting-inspection"],
      ["mat-fab", "GRN-000020-03", 100, "awaiting-inspection"],
      ["mat-fab2", "GRN-000020-04", 30, "awaiting-inspection"],
      ["mat-fab2", "GRN-000020-05", 50, "awaiting-inspection"],
    ]);
    const loose = out.filter((m) => !m.lotId);
    expect(loose.map((m) => [m.skuId, m.qty, m.state]).sort()).toEqual([
      ["mat-fab2", 50, "ready"],
      ["mat-pack", 500, "ready"],
      ["mat-trim", 200, "ready"],
    ]);
  });

  it("posts a receipt object without number (codes fall back, nothing throws) and trims the dye lot", () => {
    const r = receipt([line("mat-fab", 100, [{ qty: 100, dyeLot: "  DL-9  ", shade: "  " }])]);
    const out = receiptMovements({ id: r.id, lines: r.lines, locationId: r.locationId }, "co-in", materials, "R", AT);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ state: "awaiting-inspection", qty: 100 });
    expect(out[0]!.lotId).toMatch(/-01$/);
    const info = receiptRolls(r)[0]!;
    expect(info.dyeLot).toBe("DL-9");
    expect(info.shade).toBeUndefined();
  });
});

describe("R3 roll quality check", () => {
  it("passes the whole roll as one stateChange pair carrying lotId, refType and the receipt id", () => {
    const ledger = ledgerOf(post());
    const moves = rollDecision(rowOf(ledger, "GRN-000020-01"), "ready", actor("qc"), AT, ledger);
    expect(moves).toHaveLength(2);
    expect(moves.map((m) => [m.state, m.qty, m.lotId, m.refType, m.refId, m.skuId, m.locationId, m.ownerId])).toEqual([
      ["awaiting-inspection", -100, "GRN-000020-01", "receipt", "rcp-20", "mat-fab", "loc-bhiwandi", "co-in"],
      ["ready", 100, "GRN-000020-01", "receipt", "rcp-20", "mat-fab", "loc-bhiwandi", "co-in"],
    ]);
  });

  it("follows the targets: waiting to held, held to rejected; the founder may decide", () => {
    let ledger = ledgerOf(post());
    ledger = ledgerOf(ledger, rollDecision(rowOf(ledger, "GRN-000020-02"), "held", actor("qc"), AT, ledger, { defectTypeId: "def-stain" }));
    expect(rowOf(ledger, "GRN-000020-02").state).toBe("held");
    ledger = ledgerOf(ledger, rollDecision(rowOf(ledger, "GRN-000020-02"), "rejected", actor("founder"), AT, ledger, { defectTypeId: "def-stain" }));
    expect(rowOf(ledger, "GRN-000020-02")).toMatchObject({ state: "rejected", left: 100 });
  });

  it("refuses a warehouse user with the permission sentence, before looking at stock", () => {
    const ledger = ledgerOf(post());
    expect(() => rollDecision(rowOf(ledger, "GRN-000020-01"), "ready", actor("warehouse"), AT, ledger)).toThrow(
      "Only quality control or the founder can pass, hold or reject a roll.",
    );
    expect(() => rollDecision(rowOf(ledger, "GRN-000020-01"), "ready", actor("warehouse"), AT, [])).toThrow("Only quality control or the founder can pass, hold or reject a roll.");
  });

  it("refuses a roll with no stock left at its place", () => {
    const ledger = ledgerOf(post());
    const row = rowOf(ledger, "GRN-000020-01");
    expect(() => rollDecision(row, "ready", actor("qc"), AT, [])).toThrow("Roll GRN-000020-01 has no stock left.");
    expect(() => rollDecision({ ...row, locationId: "loc-other" }, "ready", actor("qc"), AT, ledger)).toThrow("Roll GRN-000020-01 has no stock left.");
  });

  it("gives the exact wrong-state sentence for each state and verb", () => {
    let ledger = ledgerOf(post());
    const qc = actor("qc");
    ledger = ledgerOf(ledger, rollDecision(rowOf(ledger, "GRN-000020-01"), "ready", qc, AT, ledger));
    ledger = ledgerOf(ledger, rollDecision(rowOf(ledger, "GRN-000020-02"), "held", qc, AT, ledger, { defectTypeId: "def-stain" }));
    ledger = ledgerOf(ledger, rollDecision(rowOf(ledger, "GRN-000020-03"), "rejected", qc, AT, ledger, { defectTypeId: "def-stain" }));
    const say = (code: string, to: "ready" | "held" | "rejected") => () => rollDecision(rowOf(ledger, code), to, qc, AT, ledger);
    expect(say("GRN-000020-01", "ready")).toThrow("Roll GRN-000020-01 is ready, so it cannot be passed.");
    expect(say("GRN-000020-01", "held")).toThrow("Roll GRN-000020-01 is ready, so it cannot be put on hold.");
    expect(say("GRN-000020-02", "held")).toThrow("Roll GRN-000020-02 is on hold, so it cannot be put on hold.");
    expect(say("GRN-000020-03", "ready")).toThrow("Roll GRN-000020-03 is rejected, so it cannot be passed.");
    expect(say("GRN-000020-03", "rejected")).toThrow("Roll GRN-000020-03 is rejected, so it cannot be rejected.");
  });
});

describe("R4 issue by roll", () => {
  const readyLedger = () => {
    let ledger = ledgerOf(post());
    ledger = ledgerOf(ledger, rollDecision(rowOf(ledger, "GRN-000020-01"), "ready", actor("qc"), AT, ledger));
    ledger = ledgerOf(ledger, rollDecision(rowOf(ledger, "GRN-000020-02"), "held", actor("qc"), AT, ledger, { defectTypeId: "def-stain" }));
    ledger = ledgerOf(ledger, rollDecision(rowOf(ledger, "GRN-000020-03"), "ready", actor("qc"), AT, ledger));
    return ledger;
  };

  it("refuses waiting, on hold and rejected rolls with the state sentence, and an unknown roll as no stock", () => {
    const base = { left: 100, uom: "m" as const };
    expect(rollIssueProblem({ ...base, state: "held" }, "GRN-000020-02", 1)).toBe("Roll GRN-000020-02 is on hold, so it cannot be issued.");
    expect(rollIssueProblem({ ...base, state: "awaiting-inspection" }, "GRN-000020-02", 1)).toBe("Roll GRN-000020-02 is waiting for inspection, so it cannot be issued.");
    expect(rollIssueProblem({ ...base, state: "rejected" }, "GRN-000020-02", 1)).toBe("Roll GRN-000020-02 is rejected, so it cannot be issued.");
    expect(rollIssueProblem(undefined, "GRN-000020-09", 1)).toBe("Roll GRN-000020-09 has no stock left.");
  });

  it("allows exactly what is left, refuses just above it with en-IN formatting", () => {
    const row = { state: "ready" as const, left: 1234.5, uom: "m" as const };
    expect(rollIssueProblem(row, "GRN-000020-03", 1234.5)).toBeNull();
    expect(rollIssueProblem(row, "GRN-000020-03", 1234.501)).toBe("Roll GRN-000020-03 has 1,234.5 m left; issue at most that.");
  });

  it("follows the worked example: both legs carry the lot (ADR-258), loose has none; partial roll stays as that roll", () => {
    let ledger = readyLedger();
    const lines = [
      { materialId: "mat-fab", qty: 100, lotId: "GRN-000020-01" },
      { materialId: "mat-fab", qty: 70, lotId: "GRN-000020-03" },
      { materialId: "mat-fab", qty: 70 },
    ];
    const moves = issueMovements(WO(), lines, "loc-bhiwandi", "loc-factory", "R", AT);
    expect(moves.map((m) => [m.kind, m.locationId, m.state, m.qty, m.lotId])).toEqual([
      ["transfer-out", "loc-bhiwandi", "ready", -100, "GRN-000020-01"],
      ["transfer-in", "loc-factory", "ready", 100, "GRN-000020-01"],
      ["transfer-out", "loc-bhiwandi", "ready", -70, "GRN-000020-03"],
      ["transfer-in", "loc-factory", "ready", 70, "GRN-000020-03"],
      ["transfer-out", "loc-bhiwandi", "ready", -70, undefined],
      ["transfer-in", "loc-factory", "ready", 70, undefined],
    ]);
    expect(moves.filter((m) => m.kind === "transfer-in").map((m) => "lotId" in m)).toEqual([true, true, false]);
    ledger = ledgerOf(ledger, moves.slice(0, 4));
    const row3 = rowOf(ledger, "GRN-000020-03");
    expect(row3).toMatchObject({ state: "ready", left: 30 });
    expect(rollIssueProblem(row3, "GRN-000020-03", 40)).toBe("Roll GRN-000020-03 has 30 m left; issue at most that.");
    expect(rollIssueProblem(rowOf(ledger, "GRN-000020-01"), "GRN-000020-01", 1)).toBe("Roll GRN-000020-01 has no stock left.");
  });

  it("applies the 5% rule to roll and loose quantities together, at both sides of 277.2 m", () => {
    const ok = issueMaterials(WO(), [{ materialId: "mat-fab", qty: 200, lotId: "GRN-000020-01" }, { materialId: "mat-fab", qty: 77.2 }], actor("warehouse"), AT);
    expect(ok.issues![0]!.lines).toEqual([{ materialId: "mat-fab", qty: 200, lotId: "GRN-000020-01" }, { materialId: "mat-fab", qty: 77.2 }]);
    expect(() => issueMaterials(WO(), [{ materialId: "mat-fab", qty: 200, lotId: "GRN-000020-01" }, { materialId: "mat-fab", qty: 77.3 }], actor("warehouse"), AT)).toThrow(
      "That is more than the 5% allowed over what the work order needs",
    );
    const after = issueMaterials(WO(), [{ materialId: "mat-fab", qty: 100, lotId: "GRN-000020-01" }, { materialId: "mat-fab", qty: 70, lotId: "GRN-000020-03" }, { materialId: "mat-fab", qty: 70 }], actor("warehouse"), AT);
    expect(() => issueMaterials(after, [{ materialId: "mat-fab", qty: 40, lotId: "GRN-000020-02" }], actor("warehouse"), AT)).toThrow(
      "That is more than the 5% allowed over what the work order needs",
    );
  });

  it("shadeNote: 2 keys sorted, dye lot stands in for a blank shade, same shade over two dye lots is 1 key", () => {
    expect(shadeNote([{ dyeLot: "DL-118", shade: "B" }, { dyeLot: "DL-121", shade: "A" }])).toBe("Rolls of 2 shades: A, B. Ask the factory to cut each shade separately.");
    expect(shadeNote([{ dyeLot: "DL-121", shade: "  " }, { dyeLot: "DL-118", shade: "A" }])).toBe("Rolls of 2 shades: A, DL-121. Ask the factory to cut each shade separately.");
    expect(shadeNote([{ dyeLot: "DL-118", shade: "A" }, { dyeLot: "DL-121", shade: "A" }])).toBeNull();
    expect(shadeNote([{ dyeLot: "DL-118" }])).toBeNull();
    expect(shadeNote([])).toBeNull();
  });
});

describe("R5 roll state shown", () => {
  it("shows waiting, ready, on hold and rejected rows with left and the owner; drafts are not listed", () => {
    let ledger = ledgerOf(post());
    ledger = ledgerOf(ledger, rollDecision(rowOf(ledger, "GRN-000020-02"), "held", actor("qc"), AT, ledger, { defectTypeId: "def-stain" }));
    ledger = ledgerOf(ledger, rollDecision(rowOf(ledger, "GRN-000020-03"), "rejected", actor("qc"), AT, ledger, { defectTypeId: "def-stain" }));
    const rows = rollRows({ receipts: [receipt()], ledger, pos: [] });
    expect(rows.map((r) => [r.code, r.state, r.left, r.ownerId, r.received, r.dyeLot, r.shade, r.receiptNumber, r.poId])).toEqual([
      ["GRN-000020-01", "awaiting-inspection", 100, "co-in", 100, "DL-118", "A", "GRN-000020", "po-218"],
      ["GRN-000020-02", "held", 100, "co-in", 100, "DL-118", "A", "GRN-000020", "po-218"],
      ["GRN-000020-03", "rejected", 100, "co-in", 100, "DL-121", "B", "GRN-000020", "po-218"],
    ]);
    expect(rollRows({ receipts: [receipt(undefined, "draft")], ledger, pos: [] })).toEqual([]);
  });

  it("reads used-up with left 0 after a full issue, and lists every issue line with that lot across work orders", () => {
    let ledger = ledgerOf(post());
    ledger = ledgerOf(ledger, rollDecision(rowOf(ledger, "GRN-000020-01"), "ready", actor("qc"), AT, ledger));
    ledger = ledgerOf(ledger, issueMovements(WO(), [{ materialId: "mat-fab", qty: 60, lotId: "GRN-000020-01" }, { materialId: "mat-fab", qty: 40, lotId: "GRN-000020-01" }], "loc-bhiwandi", "loc-factory", "R", AT));
    const wo1 = issueMaterials(WO(), [{ materialId: "mat-fab", qty: 60, lotId: "GRN-000020-01" }, { materialId: "mat-fab", qty: 5 }], actor("warehouse"), "2026-12-11");
    const wo2 = issueMaterials({ ...WO(), id: "po-223", number: "PO-IN-000223" }, [{ materialId: "mat-fab", qty: 40, lotId: "GRN-000020-01" }], actor("founder"), "2026-12-12");
    const row = rowOf(ledger, "GRN-000020-01", [wo1, wo2]);
    expect(row.state).toBe("used-up");
    expect(row.left).toBe(0);
    expect(row.ownerId).toBeUndefined();
    expect(row.issuedTo).toEqual([
      { poId: "po-222", poNumber: "PO-IN-000222", qty: 60, at: "2026-12-11", by: "warehouse-user" },
      { poId: "po-223", poNumber: "PO-IN-000223", qty: 40, at: "2026-12-12", by: "founder-user" },
    ]);
    expect(rowOf(ledger, "GRN-000020-02", [wo1, wo2]).issuedTo).toEqual([]);
  });
});
