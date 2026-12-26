# Epic E32: Quality control

Status: **approved with defaults 2026-12-26 (FQ1-FQ5); built, approved and published 2026-12-26.** 8 stories, 19 points. This file is also the build spec (ADR-242).

**Goal.** When goods are held or rejected, we know why, someone is responsible for fixing it, the goods go back to the supplier in a few clicks, and a report shows which defects and suppliers keep coming back.

## 1. What we have and what is missing
| Have today | Missing |
|---|---|
| Inspections with AQL 4.0 sampling, photos, measurements, rework and a second round | Defects are free text, so they cannot be counted by type |
| Pass, hold or reject garments (Stock > Inspection, the receipt page) and fabric rolls | No reason is asked. Weeks later nobody knows why something is on hold |
| Goods returns that take stock out and post to the books (E31.1 to E31.3) | The return starts from everything received, not from what was rejected |
| Factory scorecard with defect and first-pass rates | No list of actions agreed with a supplier, no defect report, no fabric score |

## 2. What you will be able to do
1. Keep one list of defect types (name, group, usual seriousness) and switch off those no longer used.
2. Pick a defect type when holding or rejecting goods, and see it on the goods until they are decided.
3. Pick the same types when recording an inspection.
4. Score a fabric roll with the 4-point system and see whether it is over the limit.
5. Open a corrective action for a supplier with an owner and a due date; see late ones on Needs attention.
6. Send rejected goods back from one button, with the right pieces and reason already filled in.
7. See defects by type and by supplier for a period, and export them.

**Left out** (V1 has them; a simple console does not need them now): checkpoints and templates, sampling plans per item, outside agencies, supplier portal, offline checks, separate person for release, limit on rework rounds, tolerance versions, scrapping rejected goods, automatic actions for every reject.

## 3. Rules
| # | Rule | Source |
|---|---|---|
| R1 | Holding or rejecting needs a defect type; a note is optional. Passing needs neither | V1 RULE-B2-26 (hold needs a reason) |
| R2 | A defect type has a name, a group (fabric, stitching, measurement, appearance, shade, trims, labels, packing) and a usual class (minor, major, critical). Names are unique, ignoring case. A used type is switched off, never deleted | V1 RULE-B2-09 |
| R3 | On an inspection the class starts from the type and can be changed. Pass or fail is worked out exactly as today | V1 RULE-B2-09; ADR-049 unchanged |
| R4 | Fabric score = points × 100 ÷ (length in m × width in m), 2 decimals. Above the limit, reject is suggested; exactly on it is fine | V1 RULE-B2-07 |
| R5 | The score only advises. Passing a roll above the limit needs a note | V1 RULE-B2-18 |
| R6 | A corrective action has a supplier, what is wrong, an owner, a due date, and a link to where it came from. Steps: open → done (says what was fixed) → closed after a quality check | V1 RULE-B2-31 |
| R7 | The check can also say "not fixed": back to open with a new due date. Closing without a check is not possible | V1 RULE-B2-32, simplified |
| R8 | Actions are opened by a person, not automatically | Orchestrator: V1 opens one per hold, rework and reject, which would flood a small team |
| R9 | A return from rejects covers only pieces rejected and still here, never more than the receipt still allows | V1 RULE-B2-29; discovery answer 3.7 "send back to supplier" |
| R10 | Nothing here posts to the books. Money moves only through the goods return, as today | E31.3 |

**Who may do it** (no new rights): defect list, reasons and scores: quality and founder. Open or edit an action, mark it done: quality, sourcing, founder. Close an action: quality and founder. Start a return: as today.

## 4. Stories and stubs

### E32.1 Defect list (S, 2)
**Files:** `packages/domain/src/production/defect-type.ts` (new), its export line; `apps/web/src/modules/making/defects/{data.ts,list.tsx}` (new), route, menu line under Making, seed.
```ts
export const DEFECT_GROUPS = ["fabric","stitching","measurement","appearance","shade","trims","labels","packing"] as const;
export const DefectTypeSchema // recordFields + name, group, class (DEFECT_CLASSES), active
/** One sentence when the type cannot be saved: no right, no name, or the name exists (ignoring case and outer spaces). */
export function defectTypeProblem(input, all, user, selfId?): string | undefined
```
- One `ListScreen` with search, group filter and a dialog form. "Switch off" and "Switch on"; no delete.
- Seed 14 usual types, among them those the demo inspections describe (loose thread, shade difference, skipped stitch, needle fragment, uneven hem).

**AC:** 1. Add, edit, switch off, switch on. 2. A repeated name is refused with its sentence. 3. Switched-off types are not offered anywhere but still show where used. 4. Other roles see the list without buttons.

### E32.2 Reason on hold and reject (M, 3)
**Files:** `stock/ledger.ts` (one optional field), `stock/receipt-stock.ts` (`releaseStock`), `stock/roll.ts` (`rollDecision`), web `stock/inspection/{data.ts,inspection-queue.tsx}`, `stock/rolls/{data.ts,rolls-page.tsx}`, `buying/receipts/receipt-detail.tsx`, new shared `defect-dialog.tsx`.
```ts
// Movement gains: defectTypeId?: string. The existing `reason` holds the note. No version bump: old rows stay valid.
/** Why a hold or reject cannot be saved, or undefined. One rule for garments and rolls (R1). */
export function decisionProblem(to: ReleaseTo, defectTypeId: string | undefined): string | undefined
/** Latest reason for goods still held or rejected, from the ledger; undefined for rows from before E32. */
export function reasonFor(movements, key: { source; skuId; lotId?; state }): { defectTypeId?: string; note?: string; at: string; by: string } | undefined
```
- Hold and Reject open one small dialog (type, note, Save). Pass stays one click.
- The queue and roll page show "On hold: Shade difference, since 12 Dec, Meera". Old rows show "No reason recorded".

**AC:** 1. Hold or reject without a type is refused in the domain and writes nothing. 2. All three places use the same dialog and rule. 3. The reason stays on both rows of the state change. 4. Several rolls at once share one reason. 5. Pass works as before.

### E32.3 Defect types on inspections (S, 2)
**Files:** `production/inspection.ts` (`DefectSchema` gains optional `typeId`), `making/inspections/{record.tsx,detail.tsx}`.
- Each defect line starts with the type; the class fills in and can be changed; "What is wrong" becomes an optional note.
- `recordResult` refuses a new defect without a type. Old inspections keep their text.

**AC:** 1. Same pass or fail as before for the same classes and counts. 2. Changing the type refills the class, unless the user changed it. 3. Old inspections still open and show their text.

### E32.4 Fabric score (M, 3)
**Files:** `packages/domain/src/stock/fabric-score.ts` (new), `procurement/receipt.ts` (roll gains optional `check`), `policy.ts` (one row), web `stock/rolls/*`.
```ts
/** Points per 100 square metres, 2 decimals (R4). A sentence when a number is missing, zero or negative; points may be 0. */
export function fabricScore(points: number, lengthM: number, widthCm: number): { score: number } | { error: string }
// roll.check = { points, lengthM, widthCm, score, at, by }; the last check replaces the one before
// policy "quality.fabricPointsLimit": "Fabric points allowed per 100 m²", default 40, min 1, max 200
```
*Example:* 72 points on 100 m × 150 cm = 7,200 ÷ 150 = **48.00**, over 40: reject suggested. 60 points = 40.00: fine.
- On the roll page: points, length (filled in when the roll is counted in metres), width; the score shows while typing.
- `rollDecision` to ready with a score over the limit needs a note (R5).

**AC:** 1. Both examples exact. 2. A roll without a check can still be decided. 3. Changing the policy changes the advice at once and no saved score. 4. The rolls list shows the score.

### E32.5 Corrective actions (M, 3)
**Files:** `packages/domain/src/production/corrective-action.ts` (new), web `making/actions/{data.ts,list.tsx,form.tsx,detail.tsx}` (new), routes, menu line, `attention/making-items.ts`, seed (3).
```ts
// number CA-000001, supplierId, problem, ownerId, dueOn, source? { type: "inspection" | "receipt" | "roll"; id }, status "open" | "done" | "closed", fix?, history
export function openAction(input, ctx, all): Result<NewCorrectiveAction>   // due date today or later, active owner
export const canOwnAction = (u): boolean                                   // active and has inspection.manage: an owner must be able to mark it done
export function changeAction(a, to: { ownerId: string; dueOn: string }, ctx, users): Result<Patch>  // open only; new date today or later, an unchanged late date may stay
export function markDone(a, fix: string, ctx): Result<Patch>               // open only; says what was fixed
export function checkAction(a, fixed: boolean, ctx, newDueOn?: string): Result<Patch>  // done only; not fixed -> open again with a new due date
export const isLate = (a, today: string): boolean                          // open and due before today
```
- "Open corrective action" on a failed inspection, a held or rejected receipt line and a roll, with supplier, problem and link filled in.
- Late ones appear on Needs attention for their owner and for quality; done ones ask quality to check.

**AC:** 1. Steps out of order are refused with a sentence. 2. A second click never creates a second action. 3. Late means due yesterday or earlier. 4. The attention item goes when the action is done. 5. Owner and due date can be changed while it is open; the history says from what to what.

### E32.6 Send rejected goods back (S, 2)
**Files:** `procurement/return-note.ts`, `buying/returns/return-form.tsx`, `stock/inspection/inspection-queue.tsx`, `buying/receipts/receipt-detail.tsx`.
```ts
/** Pieces or metres of each order line that are rejected and still here from this receipt, less what open goods returns already cover (R9). */
export function rejectedLines(receipt, movements, materials, others): { poLineId: string; qty: number }[]
```
- The Inspection page gains "Rejected, still here", one row per receipt with the reason and "Send back" (`/buying/returns/new?receipt=…&kind=rejected`).
- The form opens with those quantities and the defect names as the reason. The rest of the return works as today.
- Rejects that came on a transfer between our own places show without the button: there is no supplier receipt on them.

**AC:** 1. 10 received, 3 rejected gives a return of 3. 2. With 2 already on a goods return, 1 is offered; with 3, no button. 3. Once sent, the row is gone. 4. Rejected rolls use their metres.

### E32.7 Defect report (M, 3)
**Files:** `packages/domain/src/production/defect-report.ts` (new), web `making/defects/report.tsx` (new), route; `production/scorecard.ts` (one column).
```ts
/** Per type and supplier in a period: defects found in inspections, and quantity held or rejected by unit. Old text-only defects count as "Not typed". */
export function defectReport(i: { inspections; movements; receipts; pos; suppliers; from: string; to: string }): DefectReportRow[]
```
- Period, supplier and group filters; most frequent first; export with the existing CSV helper.
- The two counts stay in separate columns: a sample count and a stock quantity must not be added up. Metres and pieces are never added up either.
- The scorecard gains "Late actions".

**AC:** 1. Both period ends count, in local days. 2. Hold and then reject of the same pieces counts once, as rejected. 3. Rows open the inspections behind them. 4. Totals match the rows.

### E32.8 E2e and gate (S, 1)
Quality rejects 3 of 10 for "Skipped stitch", opens a corrective action, sourcing sends the 3 back, sourcing marks the action done, quality closes it, and the report shows the defect. Then the epic gate.

## 5. Order
```
E32.1 -> E32.2 -> E32.6
     \-> E32.3 -> E32.7 (also after .2 and .5)     E32.5 any time     E32.4 after .2 (same roll files)
all -> E32.8
```
Three developers: B .1 .2 .6 · D .5 .7 · C .3 .4 .8. Edge tests about 10 to 20 per story.

## 6. Questions for the founder (the default is used unless you say otherwise)
| # | Question | Default |
|---|---|---|
| FQ1 | Must someone give a reason every time goods are held or rejected? | Yes, a defect type; the note is optional |
| FQ2 | How many fabric points per 100 m² are allowed? | 40, changeable on the Policies page. It is V1's worked example, not your confirmed limit |
| FQ3 | Should a corrective action open by itself for every rejection? | No, a person opens it |
| FQ4 | What can happen to rejected goods? | Only back to the supplier, as you answered before (3.7). No scrapping |
| FQ5 | May failed goods ever be used with special permission? You had not decided (3.9) | No, as today |
