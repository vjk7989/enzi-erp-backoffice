import type { Actor, PurchaseOrder } from "../procurement/purchase-order";
import { stockUomOf, type Receipt, type RollCheck } from "../procurement/receipt";
import { fabricScore, overFabricLimit } from "./fabric-score";
import { balances, stateChange, type Movement, type NewMovement } from "./ledger";
import { canRelease, decisionProblem, reasonFields, RELEASE_TARGETS, type DecisionReason, type ReleaseTo } from "./receipt-stock";

const fmt = (n: number) => n.toLocaleString("en-IN");

export type RollState = "awaiting-inspection" | "ready" | "held" | "rejected" | "used-up";

export const ROLL_STATE_LABELS: Record<RollState, string> = {
  "awaiting-inspection": "Waiting for inspection",
  ready: "Ready",
  held: "On hold",
  rejected: "Rejected",
  "used-up": "Used up",
};

const stateWords = (s: RollState) => ROLL_STATE_LABELS[s].toLowerCase();

/** `<receipt number>-<n>`; n is 2-digit zero-padded (3 digits from 100 on). */
export const rollCode = (number: string, n: number) => `${number}-${String(n).padStart(2, "0")}`;

export interface ReceiptRollInfo {
  code: string;
  lineIndex: number;
  materialId: string;
  uom: Receipt["lines"][number]["uom"];
  qty: number;
  /** The roll in the material's own unit; the same as `qty` and `uom` when nothing was converted. */
  stockQty: number;
  stockUom: Receipt["lines"][number]["uom"];
  dyeLot: string;
  shade?: string;
  check?: RollCheck;
}

/** The rolls of a receipt, numbered across its lines in order, then roll order. */
export function receiptRolls(receipt: Pick<Receipt, "id" | "lines"> & { number?: string }): ReceiptRollInfo[] {
  const number = receipt.number ?? receipt.id;
  const out: ReceiptRollInfo[] = [];
  for (const [lineIndex, line] of receipt.lines.entries()) {
    for (const r of line.rolls ?? []) {
      out.push({
        code: rollCode(number, out.length + 1),
        lineIndex,
        materialId: line.materialId,
        uom: line.uom,
        qty: r.qty,
        stockQty: r.stockQty ?? r.qty,
        stockUom: stockUomOf(line),
        dyeLot: r.dyeLot.trim(),
        ...(r.shade?.trim() ? { shade: r.shade.trim() } : {}),
        ...(r.check ? { check: r.check } : {}),
      });
    }
  }
  return out;
}

export interface RollIssue {
  poId: string;
  poNumber: string;
  qty: number;
  at: string;
  by: string;
}

export interface RollRow {
  code: string;
  materialId: string;
  receiptId: string;
  receiptNumber: string;
  poId: string;
  locationId: string;
  receivedOn: string;
  /** In the material's own unit, as `left` and every issue are. */
  received: number;
  uom: ReceiptRollInfo["uom"];
  /** The roll as the receipt counted it; only when that was another unit (100 m kept as 21.739 kg). */
  measured?: { qty: number; uom: ReceiptRollInfo["uom"] };
  dyeLot: string;
  shade?: string;
  check?: RollCheck;
  state: RollState;
  left: number;
  ownerId?: string;
  issuedTo: RollIssue[];
}

const ROLL_STATES: readonly string[] = ["awaiting-inspection", "ready", "held", "rejected"];

/** One row per roll of every posted receipt: state and quantity left from the ledger, and the work orders it was issued to. */
export function rollRows(i: {
  receipts: readonly Pick<Receipt, "id" | "number" | "poId" | "locationId" | "receivedOn" | "status" | "lines">[];
  ledger: readonly Movement[];
  pos: readonly Pick<PurchaseOrder, "id" | "number" | "issues">[];
}): RollRow[] {
  return i.receipts
    .filter((r) => r.status === "posted")
    .flatMap((r) =>
      receiptRolls(r).map((roll): RollRow => {
        // a roll brought back from a factory is at the place of its last leftover return, not where it was received
        const back = i.ledger
          .filter((m) => m.refType === "leftover-return" && m.kind === "transfer-in" && m.skuId === roll.materialId && m.lotId === roll.code)
          .sort((a, b) => a.at.localeCompare(b.at))
          .pop();
        const locationId = back?.locationId ?? r.locationId;
        const mine = balances(i.ledger, { skuId: roll.materialId, locationId, lotId: roll.code }).filter((b) => b.qty > 0 && ROLL_STATES.includes(b.state));
        const left = Math.round(mine.reduce((t, b) => t + b.qty, 0) * 1000) / 1000;
        const issuedTo = i.pos.flatMap((po) =>
          (po.issues ?? []).flatMap((iss) =>
            iss.lines.filter((l) => l.lotId === roll.code).map((l) => ({ poId: po.id, poNumber: po.number, qty: l.qty, at: iss.at, by: iss.by })),
          ),
        );
        return {
          code: roll.code,
          materialId: roll.materialId,
          receiptId: r.id,
          receiptNumber: r.number,
          poId: r.poId,
          locationId,
          receivedOn: r.receivedOn,
          received: roll.stockQty,
          uom: roll.stockUom,
          ...(roll.stockUom !== roll.uom ? { measured: { qty: roll.qty, uom: roll.uom } } : {}),
          dyeLot: roll.dyeLot,
          ...(roll.shade ? { shade: roll.shade } : {}),
          ...(roll.check ? { check: roll.check } : {}),
          state: mine[0] ? (mine[0].state as RollState) : "used-up",
          left,
          ...(mine[0] ? { ownerId: mine[0].ownerId } : {}),
          issuedTo,
        };
      }),
    );
}

const VERBS: Record<ReleaseTo, string> = { ready: "passed", held: "put on hold", rejected: "rejected" };

/**
 * Passes, holds or rejects the whole roll (its full balance in its current state). A hold or reject needs `why`; so does a
 * pass over the fabric points limit, whose note the ledger keeps (R5). Throws the refusal sentence.
 */
export function rollDecision(row: Pick<RollRow, "code" | "materialId" | "receiptId" | "locationId" | "check">, to: ReleaseTo, user: Pick<Actor, "role" | "name">, at: string, ledger: readonly Movement[], why: DecisionReason = {}): NewMovement[] {
  if (!canRelease(user)) throw new Error("Only quality control or the founder can pass, hold or reject a roll.");
  const bal = balances(ledger, { skuId: row.materialId, locationId: row.locationId, lotId: row.code }).find((b) => b.qty > 0 && ROLL_STATES.includes(b.state));
  if (!bal) throw new Error(`Roll ${row.code} has no stock left.`);
  const targets = (RELEASE_TARGETS as Record<string, readonly ReleaseTo[] | undefined>)[bal.state];
  if (!targets?.includes(to)) throw new Error(`Roll ${row.code} is ${stateWords(bal.state as RollState)}, so it cannot be ${VERBS[to]}.`);
  const problem = decisionProblem(to, why.defectTypeId);
  if (problem) throw new Error(problem);
  const overPass = to === "ready" && overFabricLimit(row.check);
  if (overPass && !why.note?.trim()) throw new Error(`Roll ${row.code} scores ${row.check!.score.toFixed(2)}, over the limit. Add a note to pass it.`);
  return stateChange({
    ...(overPass ? { reason: why.note!.trim() } : reasonFields(to, why)),
    skuId: row.materialId,
    locationId: row.locationId,
    lotId: row.code,
    ownerId: bal.ownerId,
    from: bal.state,
    to,
    qty: bal.qty,
    at,
    by: user.name,
    refType: "receipt",
    refId: row.receiptId,
  });
}

/**
 * The receipt's lines with this check on the roll `code`, replacing any earlier one. Only someone who may decide the roll,
 * and only while it still waits for a decision. Throws the refusal sentence.
 */
export function recordRollCheck(
  receipt: Pick<Receipt, "id" | "number" | "status" | "locationId" | "lines">,
  code: string,
  input: Pick<RollCheck, "points" | "lengthM" | "widthCm">,
  user: Pick<Actor, "role" | "name">,
  at: string,
  ledger: readonly Movement[],
): Receipt["lines"] {
  if (!canRelease(user)) throw new Error("Only quality control or the founder can record a fabric check.");
  const roll = receipt.status === "posted" ? receiptRolls(receipt).find((r) => r.code === code) : undefined;
  if (!roll) throw new Error(`Roll ${code} is no longer there.`);
  const waiting = balances(ledger, { skuId: roll.materialId, locationId: receipt.locationId, lotId: code }).some((b) => b.qty > 0 && b.state in RELEASE_TARGETS);
  if (!waiting) throw new Error(`Roll ${code} is already decided.`);
  const result = fabricScore(input.points, input.lengthM, input.widthCm);
  if ("error" in result) throw new Error(result.error);
  const check: RollCheck = { points: input.points, lengthM: input.lengthM, widthCm: input.widthCm, score: result.score, at, by: user.name };
  let n = 0;
  return receipt.lines.map((l) => (l.rolls ? { ...l, rolls: l.rolls.map((r) => (rollCode(receipt.number, ++n) === code ? { ...r, check } : r)) } : l));
}

/** Why `qty` cannot be issued from this roll, or null. */
export function rollIssueProblem(row: Pick<RollRow, "state" | "left" | "uom"> | undefined, code: string, qty: number): string | null {
  if (!row || row.state === "used-up" || !(row.left > 0)) return `Roll ${code} has no stock left.`;
  if (row.state !== "ready") return `Roll ${code} is ${stateWords(row.state)}, so it cannot be issued.`;
  if (qty > row.left) return `Roll ${code} has ${fmt(row.left)} ${row.uom} left; issue at most that.`;
  return null;
}

/** The shade, or the dye lot when the shade is blank. */
export const shadeKey = (roll: { shade?: string; dyeLot: string }) => roll.shade?.trim() || roll.dyeLot.trim();

/** A note (not a refusal) when the rolls of one material have 2 or more shades. */
export function shadeNote(rolls: readonly { shade?: string; dyeLot: string }[]): string | null {
  const keys = [...new Set(rolls.map(shadeKey))].sort();
  return keys.length < 2 ? null : `Rolls of ${keys.length} shades: ${keys.join(", ")}. Ask the factory to cut each shade separately.`;
}
