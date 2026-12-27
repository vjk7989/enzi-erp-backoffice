# Epic E40: Stock in the material's own unit

Status: **founder 2026-12-27: go ahead before E33** ("Approve and publish", after "Unless you say otherwise, I'll fix it before the next part"). 4 stories, 7 points. This file is also the build spec (ADR-242). Decision: ADR-259.

**Goal.** Jersey is kept in kilos but often ordered in metres. Today 400 m received adds 400 "kg". After this, 400 m adds 86.957 kg (at 4.6 m per kg), in stock, in cost and on every stock screen. Order papers, invoices and claims keep the order's unit.

## Rules
| # | Rule |
|---|---|
| R1 | Everything in the stock ledger and in cost is in the material's own unit (`Material.uom`), with at most 3 decimals. Orders, receipts, invoices, notes and claims stay in the order's unit |
| R2 | The conversion is done once, when the receipt is posted, and kept on the receipt. A later change to "Metres in one kilo" never changes old stock or cost |
| R3 | A receipt whose unit cannot be converted is refused before anything is written |
| R4 | The value never changes, only the quantity it is divided by |
| R5 | A receipt posted before this change has no stock figure and keeps counting as it did, in line with the ledger rows it already wrote. No migration |
| R6 | Tech packs and work orders use the material's own unit; there is no choice of unit there |

## Left out
Changing the unit or rate of demo orders; a unit on price lists; converting old receipts in a browser that already has data; blocking a unit change on a material that has stock.

## E40.1 Receipts post in the material's own unit (M, 3) — nothing depends on screens
Files: `packages/domain/src/procurement/purchase-order.ts`, `procurement/receipt.ts`, `stock/receipt-stock.ts` (and `receiptRolls` in `stock/roll.ts`), `finance/landed-cost.ts`, web `buying/receipts/data.ts`, `buying/receipts/receipt-form.tsx` (refusal only), `money/landed-costs/data.ts`, seed `buying/receipts.json`.

```ts
/** `convertQty` without rounding. `convertQty` becomes its result rounded to 2 decimals, with unchanged answers. */
function convertExact(m, qty, from, to): number | undefined

// receipt.ts, all optional so stored receipts still parse:
ReceiptLineSchema.stock?: { qty: number > 0; uom: Uom }   // only when the line's unit differs from the material's
ReceiptRollSchema.stockQty?: number > 0                    // same condition

/** The receipt lines as they go into stock (R1, R2). A line already in the material's unit, a garment and an empty line come back unchanged. */
export function withStockQty(lines, materials: readonly Pick<Material,"id"|"name"|"kind"|"uom"|"mPerKg"|"mPerRoll">[]): Result<ReceiptLine[]>
// Without rolls: stock.qty = round3(convertExact(qty)).
// With rolls: each roll.stockQty = round3(convertExact(roll.qty)); stock.qty = round3(sum of the rolls), so rolls and line always agree.
// Refuses: "<name> is kept in kg. Add its metres in one kilo on the material before you receive it in m."
//   (roll involved: "Add its metres in one roll"; pcs or no way across: "<name> is kept in kg and cannot be received in pcs.")
//   A result of 0 after rounding is refused: "<qty> <uom> of <name> is too little to count in kg."

/** What a posted line put into stock; the line's own figure when no conversion was needed or it is an old receipt (R5). */
export const stockQtyOf = (l: Pick<ReceiptLine,"qty"|"stock">) => l.stock?.qty ?? l.qty
export const stockUomOf = (l) => l.stock?.uom ?? l.uom
```
Example: 1,080 m Ember, 4.6 m/kg -> 234.783 kg. Three rolls of 100 m -> 21.739 each, line 65.217.
- `postNow` calls `withStockQty` before the ledger write, passes those lines to `postReceipt` and `receiptMovements`, and **saves the lines on the receipt**. The receipt form shows the same refusal before posting.
- `receiptRolls` gives `stockQty` and `stockUom` beside `qty` and `uom`. `receiptMovements` uses `stockQtyOf` and `roll.stockQty ?? roll.qty`.
- `landedLines`: SKU quantity = `stockQtyOf(l)`; the value still uses `l.qty * netRate`.
- `allocate` accepts a SKU quantity above 0 with up to 3 decimals (split by thousandths); today it refuses decimals, which would block landed costs on converted fabric.
- Seed: posted receipts GRN-000001, 000002, 000005, 000009 get `stock` (234.783, 195.652, 326.087, 86.957 kg). Raise that repository's seed version only if that is how this repo refreshes seeds; follow what is done today.
- History, PO received quantity, tolerance and invoice matching do not change.

## E40.2 Rolls and inspection show the stock unit (M, 2) — after E40.1
Files: `stock/roll.ts`, `production/defect-report.ts`, web `stock/rolls/*`, `stock/inspection/inspection-queue.tsx`, `buying/receipts/receipt-detail.tsx`, e2e `e4-fabric-rolls.spec.ts`.
- `RollRow.received` and `uom` are in the stock unit; add `measured?: { qty, uom }` only when it differs. The roll page's "Received" shows "21.739 kg (100 m)".
- The 4-point check prefills its length from the metres measured, not from kilos.
- The defect report and the inspection queue take the unit from `stockUomOf`.
- Receipt detail: a line with `stock` shows "Into stock: 65.217 kg".
- E2e e4: kilos in the roll and issue steps; the over-issue refusal still has to be proved with rolls plus loose fabric above the 277.2 cap or an equal limit.

## E40.3 Returns convert back (M, 1) — after E40.1
Files: `procurement/return-note.ts`, web `buying/returns/data.ts`, `send-dialog.tsx`, `return-form.tsx` if needed.
```ts
/** Stock units per order unit for one order line, from its posted receipts (the note's own receipt when it has one); 1 when nothing was converted. */
export function stockPerUnit(poLineId: string, receipts: readonly Pick<Receipt,"id"|"status"|"lines">[], receiptId?: string): number
```
- `rejectedLines` answers in the order's unit (2 decimals, never above the receipt line); `sendRows` prefills and `sendReturn` checks in stock units, and the note keeps the order's unit. A line sent in full keeps its exact quantity.
- Example: 300 m in 3 rolls, one roll rejected -> the form offers 100 m; sending takes 21.739 kg; the note stays at 100 m and its money does not change.
- The dialog's "raised" and "chosen" totals are both in the stock unit, with the unit shown for materials.

## E40.4 Suggested buys and tech packs (S, 1) — independent
Files: `procurement/suggested-buy.ts`, web `making/tech-packs/bom-rows.tsx` (and its two forms), `buying/materials/material-form.tsx` (label), `buying/purchase-orders/po-form.tsx` (component unit only if it can be chosen).
- "On order" converts what is still to come into the material's unit. Something that cannot be converted counts as it stands.
- The rate taken from the last order is turned into a rate per material unit: 312 a metre at 4.6 m/kg -> 1,435.20 a kilo. The price list rate is already per material unit.
- Materials rows (tech pack and semi-finished): the unit follows the chosen material and is shown as text, not chosen. An older row with another unit shows the material's unit and is saved with it only after the quantity was looked at: show "Quantity is per garment in kg".
- Material form: "Unit we order in" becomes "Unit we keep it in", hint "Stock and cost count in this unit. Orders can use another one."

## Done when
Full run green, and in the app: receive 300 m of jersey on a kilo material, see 65.217 kg in stock, pass a roll, issue from it, return a roll, and see an unchanged value in Stock value.
