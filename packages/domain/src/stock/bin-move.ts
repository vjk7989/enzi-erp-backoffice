import { can } from "../access";
import type { UserRole } from "../masters";
import { binMove, type NewMovement, type StockState } from "./ledger";

export interface BinMoveLine {
  skuId: string;
  state: StockState;
  ownerId: string;
  lotId?: string;
  qty: number;
}

export interface BinMoveInput {
  locationId: string;
  /** Omitted when the pieces have no bin yet (putaway). */
  fromBin?: string;
  toBin: string;
  lines: BinMoveLine[];
  /** The bin codes of the place; when given, both bins must be among them. */
  placeBins?: readonly string[];
}

/** States a store manager cannot move: held and rejected stock stays where it is until head office decides. */
export const STORE_CANNOT_MOVE: readonly StockState[] = ["held", "rejected"];

type Mover = { role: UserRole; locationId?: string };

/** The paired bin-move movements, all under one refId; or one sentence saying why not. The ledger still checks the balances. */
export function planBinMove(i: BinMoveInput, user: Mover & { name: string }, at: string, refId: string): { ok: true; movements: NewMovement[] } | { ok: false; error: string } {
  if (!can(user, "stock.move")) return { ok: false, error: "You cannot move stock between bins." };
  if (user.role === "store" && user.locationId !== i.locationId) return { ok: false, error: "A store moves stock only at its own place." };
  if ((i.fromBin !== undefined && !i.fromBin) || !i.toBin) return { ok: false, error: "Choose both bins." };
  if (i.fromBin === i.toBin) return { ok: false, error: "Choose two different bins." };
  if (i.placeBins && ((i.fromBin !== undefined && !i.placeBins.includes(i.fromBin)) || !i.placeBins.includes(i.toBin))) return { ok: false, error: "Choose bins that belong to this place." };
  if (i.lines.length === 0) return { ok: false, error: "Add at least one line." };
  if (i.lines.some((l) => !(l.qty > 0))) return { ok: false, error: "Every line needs a quantity above zero." };
  if (i.lines.some((l) => !Number.isInteger(l.qty))) return { ok: false, error: "Every line needs a whole number of pieces." };
  if (user.role === "store" && i.lines.some((l) => STORE_CANNOT_MOVE.includes(l.state))) return { ok: false, error: "A store cannot move held or rejected stock." };
  if (i.lines.some((l) => l.state === "reserved")) return { ok: false, error: "Reserved stock is tied to its order or transfer, so it cannot move between bins." };
  if (i.lines.some((l) => l.state === "on-the-way")) return { ok: false, error: "Stock on the way is not in a bin yet, so it cannot be moved." };
  return {
    ok: true,
    movements: i.lines.flatMap((l) =>
      binMove({ skuId: l.skuId, locationId: i.locationId, ownerId: l.ownerId, ...(l.lotId ? { lotId: l.lotId } : {}), fromBin: i.fromBin, toBin: i.toBin, state: l.state, qty: l.qty, at, by: user.name, refType: "bin-move", refId }),
    ),
  };
}
