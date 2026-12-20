# Epic E28: Size curve and store split on receipt

Status: inception done (2026-12-19). Founder approval pending. Planner: lean-planner (Opus), acting as BMAD product owner and analyst. Track B (Buying), fourth epic. ADR range 160-189. E14 used ADR-169 to ADR-172, so this epic uses **ADR-173 to ADR-175** (`docs/tracks/track-B-buying.md:5,15`).
Initiative row: `docs/bmad/initiative-back-office.md:70`. Size is **S**, it comes "from E15", and it depends on E11 (on main). The plan has **3 stories and 6 points**: 3 stories is the top of the S range. Every story carries a stock rule (sold-out days, the allocation cap), which is why the points sit above a plain CRUD S. No screen, store or menu entry is added beyond what the AC needs.
Founder answers that apply (`initiative-back-office.md` §5):
- No founder question covers size curves or store allocation. Every choice below is a labelled demo default (§2.5, §8).
- Q7: no new library. E28 adds no dependency.
- ADR-075 is binding:
  - one new page (Warehouse › store split, a list with ticks);
  - one extra sentence on an existing list (Suggested buys).
  The only domain rules are the ones that protect stock: sold-out days are left out of the sales rate, and a split never sends more than was received or more than is ready to send.

**Line numbers** come from `track/b-e14` at `29dad043` (main + E12 + E14; worktree `G:/enzi-erp-backoffice.track-b-e14`). Before each brief, the developer re-maps lines by symbol name.

## Cross-track files (ask before the stories that touch them)
| File | Owner area | E28 change | Story |
|---|---|---|---|
| none | | E28 needs no cross-track edit. | |

**Read-only imports from other areas** (nothing in these files is edited; rebase if their owners change a signature):
- Track I (`stock/**`):
  - `packages/domain/src/stock/levels.ts` (`StockLevel`, `transfersFromSuggestions`);
  - `stock/transfer.ts` (`availableToSend`, `Transfer`);
  - `stock/ledger.ts` (`onHand`, `Movement`);
  - `stock/receipt-stock.ts` (`skuIdFor`);
  - `apps/web/src/modules/stock/levels/data.ts` (`levelHooks`, `WAREHOUSE_ID`, `OWNER_ID`);
  - `stock/transfers/data.ts` (`transferRepo`, `transferHooks`);
  - `stock/ledger/data.ts` (`useMovements`);
  - `stock/styles/data.ts` (`skuLabel`).
- Receipt screens session: `apps/web/src/modules/buying/receipts/data.ts:21-27` (`receiptHooks`), read only.

**Not touched (checked):**
- `money/posting.ts`: a store split writes requested transfers only. Requested transfers have no movements and no journals.
- `shell/links.ts`: the created-transfers card uses the existing `recordHref("transfers", id)`.
- `shell/nav.ts`: the page opens from a header link on Warehouse › Overview (track B's `warehouse/**` area), so no nav test changes.
- `production/*`: the typed size ratio on production orders (S5.11) stays as it is.
- Receipt screens (`buying/receipts/*`, `handheld/receive-goods`): the split is a separate page that reads posted receipts. Receipt entry is unchanged.
- `stock/replenishment/replenishment.tsx` and `stock/levels.ts`: Replenishment keeps its own rule (below min, ranked by raw 4-week sales).

Optional one-liners to do later, outside E28 (each needs its owner's OK):
- `buying/receipts/receipt-detail.tsx`: a header link "Split to stores" → `/warehouse/store-split` on posted garment receipts at the warehouse. This needs a `?id=` preselect, which E28 does not build.
- `shell/nav.ts`: a Warehouse child "Store split". This changes `nav.test.ts`.
- `stock/levels.ts` `suggestions`: rank by the ADR-173 rate instead of raw `sales4w` (FQ5).

## 0. Inputs and what they say

| Source | Finding used here |
|---|---|
| Initiative (`docs/bmad/initiative-back-office.md:70`) | E28 "Size curve and store split on receipt", S, from E15, depends on E11. |
| UX flows (`docs/bmad/ux-flows.md:89-95,193-195`) | Flow (c): "on a warehouse receipt it proposes the store split from min/max gaps and sales rank". The user ticks and presses **Create transfers** (already built). The E15 ruling: "store split of an inbound buy -> its own small epic on the replenishment screen". The replenishment screen is track I's file, so E28 puts the split on its own Warehouse page with the same tick list and the same Create transfers path (ruling a). |
| Ginesys gap matrix (`docs/benchmark/census/ginesys/gap-matrix.md:176,244`) | X12 "Size curve from sales + store allocation of an inbound buy", should 12, **PARTIAL**: the size ratio is typed by hand (S5.11). E15 bundled it with ASN, scorecard and delegation. |
| Ginesys procurement research (`ginesys/research-procurement.md:26,199`) | "Size curve (ratio) from sales history per category, applied to the buy": PARTIAL. Automated version: the curve is pre-filled "from sell-through (with stock-out days removed); when the GRN posts, the system proposes a store split from the min/max gaps and sales rank ('best-selling store first') and creates the transfers on one confirm". Broken sizes are the main cause of markdowns (INC-AS, `:242`). |
| Inventory census (`docs/benchmark/census/inventory.md:242,312`; `docs/benchmark/inventory.md:134`) | #71 "Store redistribution and size-curve allocation": Missing, "only warehouse to store". Allocation is planned best-seller first. Store-to-store moves stay out (§2.4). |
| ENZI-ERP-V1 review 3 (`docs/benchmark/census/enzi-erp-v1-review-3.md:18`) | RULE-C3-03: "Velocity = units / (window days minus days at zero stock), so a sold-out item is not read as unpopular … Take rule for the display figure and for E28 size curve later." Review 2 (`enzi-erp-v1-review-2.md:23`): 28-day window, net of returns. Taken as ADR-173. The E11 `used28d` display figure stays a plain count (§2.4), because changing it would change pinned E11 sentences for no buying decision. |
| E11 (`docs/bmad/epics/e11-suggested-buys.md:70,§2.6 item 2`) | E28 was left out of E11. The buying key is the **material** (style + colour for garments), and PO lines have no size. So the size curve sizes a garment buy line, and the sizes travel in the PO notes (ruling b). |
| Track notes (`docs/tracks/track-I-inventory.md:24`) | "Track B's E28 … touch[es] stock movements too … keep stock-ledger changes small and additive." E28 writes **no** movements. It only creates requested transfers through the existing repo. |
| Seed facts (checked by script, today = 2026-12-19) | Store sales live in `seed/stock/sales-history-movements.json`. Each store × SKU has one opening on 2026-11-10 and one sale on 2026-12-01, and many SKUs sold out that day. Pace Tee ember XXL sold out at all 4 stores. GRN-000019 (Pace Tee ember, 400 pcs, PO-SG-000011) and GRN-000018 (Drift Jogger, `flex-jogger-charcoal`, 300 pcs, PO-IN-000225) are the two posted garment receipts at Bhiwandi. There are 24 store levels per colour (4 stores × 6 sizes). |

**Orchestrator rulings (decisions; the orchestrator confirms):**
- **(a) The store split is its own page, `/warehouse/store-split`, in track B's Warehouse area. It opens from a header link on Warehouse › Overview.**
  - It reuses the Replenishment pattern: `DataTable` `selection`, the `inFlight` ref, `transfersFromSuggestions` and the created-transfers card.
  - It does not edit `replenishment.tsx` (track I), the receipt screens (another session) or `nav.ts`.
- **(b) The size curve sizes garment lines on Suggested buys. The sizes go into the PO notes, not onto PO lines.**
  - PO lines carry no size (E11 §2.6), and adding one would bump `purchase-orders` v2.
  - The screen appends the size sentence to the `why` it hands to `draftPos`. `suggested-po.ts:91` already writes `<code>: <why>` into the notes, so `suggested-po.ts` and `suggested-buy.ts` do not change.
- **(c) One sales-rate function (ADR-173) feeds both the curve and the split.** It lives in `procurement/size-curve.ts`, which is track B's area. `stock/levels.ts` `storeSales4w` and Replenishment stay unchanged.
- **(d) No store, schema, seed or version change.** Everything is computed from movements, levels, receipts and transfers.
- **(e) No new permission.** The page uses `canSee(user, "warehouse")` (founder, sourcing, qc, warehouse, auditor; `access.ts:32`). Ticking and creating use `transfer.request` (`access.ts:72`). Suggested buys keeps `po.raise`.
- **(f) Zero existing assertions change (§7).**

## 1. Current code (what exists; do not build twice)

| What | Where | Note |
|---|---|---|
| Store sales over 4 weeks | `packages/domain/src/stock/levels.ts:22-48` (`Sales4w`, `storeSales4w`: `loc-store-*` sales − returns over the 28 local days ending `today`, falling back to the 28 days ending at the latest store sale) | Raw units. No sold-out days. **E28 copies the window rule, not the function** (ruling c). |
| Replenishment engine | `levels.ts:103-151` `suggestions`: below min → up to max, ranked by `sales4w` units, tie by level order. `:154-173` `transfersFromSuggestions`: one requested transfer per store, "Choose at least one line with a quantity above zero." | The split reuses `transfersFromSuggestions` as is. |
| Replenishment screen | `apps/web/src/modules/stock/replenishment/replenishment.tsx:34` (rows), `:40-70` (`create`/`run`, `inFlight`, toast `"{n} transfers are requested."`), `:112` (subtitle + "You can view this but not ask for stock to be sent."), `:122-133` (created card), `:143-153` (`selection`) | The pattern to copy for the split page. **Not edited.** |
| Levels data | `apps/web/src/modules/stock/levels/data.ts:12-19` (`levelRepo` `stock-levels` v1), `:22-26` `useSales4w`, `:29-30` `WAREHOUSE_ID = "loc-bhiwandi"`, `OWNER_ID = "co-in"` | Store levels only (272 in the seed). |
| Transfers | `packages/domain/src/stock/transfer.ts:7` (statuses), `:36-50` (`TransferSchema`, with no note or ref field), `:75-76` `availableToSend` (ready at the place, for that owner), `:100-128` `requestTransfer` (`transfer.request`, history "{name} asked for TR-…") | A `picked` transfer has already moved its pieces to reserved. A `requested` one has moved nothing. |
| Transfers data | `apps/web/src/modules/stock/transfers/data.ts:14-21` (`transferRepo`, `transferHooks`) | Seed has TR-000003 dispatched to Jubilee (`flex-jogger-charcoal-l` 10) and TR-000004 requested to Bandra (`pace-tee-charcoal`). |
| Receipts | `packages/domain/src/procurement/receipt.ts:28-29` (`SizeQtySchema`), `:38-39` (garment `sizes`), `:19` (`draft`/`posted`); web `buying/receipts/data.ts:21-27` (`receiptRepo`, `receiptHooks`) | Seed: GRN-000018 (`rcp-000018`, 2026-12-08, sizes XS 20 · S 60 · M 80 · L 80 · XL 40 · XXL 20) and GRN-000019 (`rcp-000019`, 2026-11-14, XS 20 · S 80 · M 140 · L 100 · XL 40 · XXL 20). |
| Receipt stock | `packages/domain/src/stock/receipt-stock.ts:10` `skuIdFor(style, colour, size)` (lower case), `:13-16` `lineSkuIds`, `:18-22` (garment receipts post `awaiting-inspection`) | GRN-000018 is partly through QC in the ledger: S 60 and XXL 20 ready, L 50 ready and 30 still awaiting inspection, XL 40 held, XS 20 and M 80 awaiting inspection. GRN-000019 wrote no movements: its pieces were seeded as opening stock. |
| Ledger hooks | `apps/web/src/modules/stock/ledger/data.ts:74` `useMovements`, `:91` `useBalances` | |
| Sizes | `packages/domain/src/product/style.ts:7` `STYLE_SIZES = ["XS","S","M","L","XL","XXL"]`, `:79` `parseSkuId`; `ledger.ts:151` `isMaterialSku` | |
| Suggested buys domain | `packages/domain/src/procurement/suggested-buy.ts:40-54` (`SuggestedBuy`), `:112-115` (window), `:176-184` (`used28d`: a count at the line's location) | **Not edited.** |
| Suggested buys screen | `apps/web/src/modules/buying/suggested-buys/suggested-buys.tsx:78-89` (`PickedBuy` built, `why: l.why` at `:85`), `:181-193` (Why column), `:206` (header link pattern); `data.ts:36-68` `useSuggestedBuys` (already loads `useMovements`) | Seed garment line: `loc-bhiwandi\|mat-gar-pace-tee`, GAR-PACE-TEE, 1,563 pcs, Kavya (last PO) (`seed.test.ts:58`). |
| Draft PO notes | `packages/domain/src/procurement/suggested-po.ts:91` (`${materialCode}: ${why}`), `:125` (joined by `\n`); `purchase-order.ts:149` (`notes: z.string()`, no limit) | Unchanged. |
| Warehouse overview | `apps/web/src/modules/warehouse/overview/overview.tsx:15` (`PageHeader`, no actions), `:22-50` (KPI tiles pinned by `overview.edge.test.tsx:55` `it.each(TILES)`) | E28 adds a header action, not a tile. |
| UI parts | `DataTable` (`selection`), `Select`, `Card`, `EmptyState`, `FieldError`, `Button`, `Skeleton`, `toast` | No new `@enzi/ui` part. |
| Dates | `@enzi/domain/dates` `localToday` | Every date check uses it. Domain functions take `today` as an argument. |

## 2. Epic spec

### 2.1 Rules (exact sentences)

**R1 Sales rate without sold-out days (stock; V1 RULE-C3-03).** Only `size-curve.ts` computes it: `salesVelocity(movements, today)`.
- **Window:** the 28 local days ending `today`, both ends included. When no `sale` movement falls in that window, the window becomes the 28 days ending on the latest `sale` day (the `storeSales4w` rule, `levels.ts:28-31`). A day is `localToday(new Date(m.at))`.
- **Rows:** one row per place × SKU with at least one `sale` or `sale-return` in the window. Material ids (`isMaterialSku`) are skipped.
- **units** = −Σ qty of those `sale` and `sale-return` movements (sales minus returns).
- **In-stock day:** a window day counts when the place's `ready` balance of that SKU at the start of the day is above 0, or when a `sale` of that SKU happened at that place on that day. The start-of-day balance is all `ready` movements dated before that local day. `inStockDays` is the number of such days, from 0 to 28.
- **rate** = `units / inStockDays` when `units > 0`, otherwise 0. The rate is never NaN or Infinity.
- **perWeek** (display only) = `Math.round(units * 70 / inStockDays) / 10`, or 0 when the rate is 0. It is shown with `toLocaleString("en-IN", { maximumFractionDigits: 1 })`.
- Worked (seed ledger, today 2026-12-19, window 2026-11-22 to 2026-12-19), Pace Tee ember L:
  - Jubilee sold 10 and was in stock 10 days (it sold out on 12-01 and was not restocked): rate 1.0 a day, **7 a week**.
  - Indira sold 17 in 28 days: rate 0.607, **4.3 a week** (`Math.round(42.5)` = 43).
  - Khan sold 26 in 28 days: **6.5 a week**.
  - Bandra sold 33 in 21 days (out from 12-02 to 12-08, restocked on 12-08): **11 a week**.
  - Raw counts rank Khan (26) above Jubilee (10). The rate ranks Jubilee (1.0) above Khan (0.93).
- Worked, Pace Tee ember XXL: it sold out at all 4 stores on 12-01, so the rates are 6/10, 3/10, 2/10 and 5/10.

**R2 Size curve.** `sizeCurve(styleCode, colourCode, velocities)`:
- For each size in `STYLE_SIZES` order, the size's rate is the sum over all places of the R1 rate of `skuIdFor(style, colour, size)`.
- Sizes whose rate is 0 are left out. When every size is 0, the curve is empty.
- Worked (Pace Tee ember, today 2026-12-19): the rates are XS 0.4447, S 2.9675, M 4.2786, L 4.1071, XL 1.0643 and XXL 1.6. In whole per cent (R3 split of 100) that is **XS 3, S 21, M 30, L 28, XL 7, XXL 11**. Raw counts would give XXL 5 %.

**R3 Size split of a buy.** `splitBySizes(qty, curve)`:
- pieces = the largest-remainder split of `qty × rate / Σrate`. Each size first gets the floor of its share. The pieces still left go one by one to the largest fractional parts. A tie goes to the earlier size.
- The sum always equals `qty`.
- The result is `[]` when `qty` is not a whole number above 0, or when the curve is empty. Sizes with 0 pieces are left out.
- Worked on the Pace Tee curve:
  - 1563 → **XS 48, S 321, M 462, L 444, XL 115, XXL 173**. On raw counts XXL would get 87, because the sold-out XXL would be read as unpopular.
  - 1500 → XS 46, S 308, M 444, L 426, XL 110, XXL 166.
  - 7 → S 1, M 2, L 2, XL 1, XXL 1.
  - 1 → M 1.
  - 0, 2.5 and −1 → `[]`.
- `sizeSplitText(split)`:
  - split not empty: **"Sizes by sales, sold-out days left out: XS 48, S 321, M 462, L 444, XL 115, XXL 173."**
  - curve empty: **"No sales of this colour in 28 days, so there is no size split."**

**R4 Size split on Suggested buys.**
- A garment line (material kind `garment` with `styleCode` and `colourCode`) shows the R3 sentence as a second line in the Why cell, worked out for the line's **current Buy qty**. It updates while the user types. An invalid qty (empty, 0, 2.5) shows no size sentence.
- Every other line is exactly as today.
- On Create POs, a garment line with a non-empty split passes `why: `${l.why} ${sizeSplitText(split)}`` to `draftPos`. The Kavya draft's notes line therefore reads `GAR-PACE-TEE: Below reorder level: … Used 0 pcs in 28 days. Sizes by sales, sold-out days left out: XS 48, S 321, M 462, L 444, XL 115, XXL 173.`
- An override reason line ("Changed from 1,563 to 1,500 pcs: …") stays after it, as today. Every other line is unchanged, and so is the PO schema.

**R5 Which receipts can be split.**
- The Receipt select lists receipts that are `posted`, at `WAREHOUSE_ID`, with at least one line whose material is a garment with style and colour and whose `sizes` are not empty.
- Order: newest `receivedOn` first, then the higher number first.
- Option label: `"{number} · {material names, joined by ', '} · {d MMM yyyy}"`, for example "GRN-000018 · Drift Jogger · 8 Dec 2026".
- Empty: **"No garment receipts at Bhiwandi warehouse yet."**
- Nothing is selected at first. Until a receipt is picked, the page shows "Pick a receipt to see where its pieces should go."

**R6 Store split rule (stock).** `storeSplit(input)` works per SKU of the receipt (sizes summed per SKU across lines):
- **received** = pieces of that SKU on the receipt.
- **free** = `max(0, availableToSend(ledger, sku, warehouse, owner) − Σ qty of lines of "requested" transfers from the warehouse for that SKU)`.
- **toSplit** = `min(received, free)`. The pieces are the same whichever lot they came in, so older ready stock may fill the split while this receipt's pieces wait for inspection.
- **Rows:** one per store level of that SKU (`locationId ≠ warehouse`) with `need > 0`.
  - `asked` = Σ qty of lines of `requested` or `picked` transfers from the warehouse to that store for the SKU.
  - `need = max − ready − max(0, onTheWay) − asked`.
  - Stores are filled **up to max** whether or not they are below min (D3).
  - A store with no level gets nothing.
- **Order:** R1 rate of (store, SKU) from high to low, then need from high to low, then `locationId` A-Z. Each row gets `qty = min(need, left)`, and `left` drops by that.
- **Size summary per SKU:** received · ready to send (= free) · awaiting inspection · held (the warehouse balances of that SKU for `owner` in those states) · to stores (Σ qty).
- Worked (seed, today 2026-12-19). **GRN-000019 (Pace Tee ember)**: 52 pieces go to 4 stores.
  - XS (ready 6): Bandra 1, Khan 2, Jubilee 3, Indira 0.
  - S (ready 12): Khan 5, Bandra 4, Jubilee 3, Indira 0.
  - M (ready 14): Bandra 5, Jubilee 8, Khan 1, Indira 0.
  - **L (received 100, ready 11, awaiting inspection 38): Bandra 5, Jubilee 6, Khan 0, Indira 0.** Raw-sales ranking would give Khan 6 and Jubilee 0.
  - XL (ready 9): Indira 8, Bandra 1, Khan 0, Jubilee 0.
  - XXL (ready 0, awaiting inspection 24): all 4 stores get 0.
- Worked. **GRN-000018 (Drift Jogger)**: 27 pieces go to 2 stores (corrected 2026-12-19: the requested seed transfers TR-000005/7/8 in `warehouse/transfers-requested.json` count, as R6 says).
  - Indira: XS 2, S 3, XL 4, XXL 2 (11).
  - Jubilee: XS 3, M 4, XL 6, XXL 3 (16). Jubilee S has no row: TR-000007 already asks 12, more than its need of 6.
  - L has no row. Jubilee L has 4 ready, 10 on the way (TR-000003) and max 8, and every other store is at or above 8.
  - M: received 80, all awaiting inspection; 27 older pieces, 10 already asked for by TR-000008, so ready to send 17, and Jubilee gets 4.

**R7 Row reason (exact).**
- Base: `"Needs {need} to reach {max}: {ready} ready"` + `", {onTheWay} on the way"` (when > 0) + `", {asked} already asked for"` (when > 0) + `"."`. Then `" Sells {perWeek} a week ({units} in {inStockDays} days in stock)."`, or `" No sales in 28 days."` when the rate is 0.
- Then:
  - qty = need: nothing more.
  - 0 < qty < need: `" Gets {qty}: faster stores came first."`
  - qty = 0 and toSplit > 0: `" Gets none: faster stores took the {toSplit} pieces."`
  - toSplit = 0: `" Gets none: nothing of this size is ready to send."`
- Worked (GRN-000019):
  - Bandra L: **"Needs 5 to reach 8: 3 ready. Sells 11 a week (33 in 21 days in stock)."**
  - Jubilee L: **"Needs 8 to reach 8: 0 ready. Sells 7 a week (10 in 10 days in stock). Gets 6: faster stores came first."**
  - Khan L: **"Needs 7 to reach 8: 1 ready. Sells 6.5 a week (26 in 28 days in stock). Gets none: faster stores took the 11 pieces."**
  - Bandra XXL: **"Needs 4 to reach 4: 0 ready. Sells 4.2 a week (6 in 10 days in stock). Gets none: nothing of this size is ready to send."**

**R8 Create transfers (stock).**
- When a receipt is picked, every row with `qty > 0` starts ticked. A row with qty 0 cannot be ticked (`canSelect`). Quantities are not editable (D5).
- **Create transfers** is disabled when nothing is ticked. It calls `transfersFromSuggestions(ticked, WAREHOUSE_ID, OWNER_ID, ctx, existingNumbers)`: one `requested` transfer per store.
- A refusal from it shows as `FieldError`, and nothing is saved.
- Toast (Replenishment's text): "1 transfer is requested." / "{n} transfers are requested." The card says **"Requested from {GRN number}:"** with one link per transfer (`recordHref("transfers", id)`).
- The new transfers count as `asked` and lower `free`, so the rows they cover drop off or fall to 0 at once. A second click while saving creates nothing (`inFlight` ref).
- Worked: on GRN-000019 with all 13 rows ticked, there are 4 transfers (Bandra, Indira, Jubilee, Khan) and the toast "4 transfers are requested.". The summary then reads "Nothing goes to stores right now; the pieces stay at Bhiwandi warehouse."
- Summary line under the header:
  - `"{number} · {received} pieces received. {toStores} go to {n} stores; the rest stay at Bhiwandi warehouse."` (n = 1 → "1 store")
  - or, when `toStores` = 0, `"{number} · {received} pieces received. Nothing goes to stores right now; the pieces stay at Bhiwandi warehouse."`
- Without `transfer.request` (qc, auditor): no checkboxes and no button. The subtitle adds " You can view this but not ask for stock to be sent."

### 2.2 Constraints
- No store, schema, seed or version change (ruling d). No movement is written.
- Domain functions are pure and take `today`. The web passes `localToday()`.
- All UI comes from `@enzi/ui`. No new component and no new dependency.
- Developers never edit `*.edge.test.*`. Spec changes go to the test writer (§7, which expects none).

### 2.3 Done when
- A buyer sees the sizes of every garment suggested buy, worked out from sales with sold-out days left out, and the draft PO's notes carry them.
- The warehouse picks a posted garment receipt and sees, per size and store, what to send: best seller first, never more than was received or is ready. One click requests the transfers.
- One e2e spec covers the happy path and the key refusals. The epic gate is green.

### 2.4 Out of scope (YAGNI)
- Sizes on PO lines or production orders (S5.11 typed ratio), and pre-filling receipt sizes from the curve.
- A curve per department or category, a stored or edited curve, size-curve accuracy reports, and broken-run flags.
- Changing Replenishment's ranking or `used28d` (FQ5).
- Store-to-store redistribution. Pack or carton rounding. Editing split quantities (use Replenishment or a manual transfer). Recording the receipt on the transfer (no schema field).
- A nav entry, a receipt-detail link (optional one-liners above), and a `?id=` deep link.
- Fabric or trim receipts. Receipts at places other than Bhiwandi.

### 2.5 Demo defaults (labelled "demo default, ENZI to confirm"; the founder can change them)
- D1: the curve is per style + colour (the buying key), from every place's sales over 28 days.
- D2: a day counts as in stock when the place had ready pieces at the start of the day or sold some that day (RULE-C3-03).
- D3: a receipt split fills every store up to its maximum, not only stores below the minimum.
- D4: best seller first by the R1 rate. A tie goes to the larger need, then the store id.
- D5: the split is tick only. Every line with pieces starts ticked, and there is no quantity edit.
- D6: the sizes go into the PO notes for the supplier. They are not PO lines.
- D7: only garment receipts at Bhiwandi warehouse are split.

## 3. Data

### 3.1 Domain
`packages/domain/src/procurement/size-curve.ts` (new):
- `type Velocity = { locationId: string; skuId: string; units: number; inStockDays: number; rate: number }`.
- `salesVelocity(movements: readonly Pick<Movement, "skuId"|"locationId"|"state"|"kind"|"qty"|"at">[], today: string): Velocity[]` (R1). Work in one pass per place × SKU, with movements sorted by day. Do not rescan the ledger per day.
- `sizeCurve(styleCode, colourCode, velocities): { size: (typeof STYLE_SIZES)[number]; rate: number }[]` (R2).
- `splitBySizes(qty, curve): { size; qty }[]` (R3).
- `sizeSplitText(split): string` (R3 sentences).

`packages/domain/src/procurement/store-split.ts` (new). It takes sales as a structural type, so it does not import `size-curve.ts`:
- `type SplitSold = { locationId; skuId; units; inStockDays }` (a `Velocity` fits).
- `perWeek(s: SplitSold): number` (R1 display).
- `storeSplit({ receipt: Pick<Receipt,"number"|"lines"|"locationId">, materials: Pick<Material,"id"|"kind"|"styleCode"|"colourCode">[], levels: Pick<StockLevel,"skuId"|"locationId"|"max">[], ledger, transfers: Pick<Transfer,"status"|"fromLocationId"|"toLocationId"|"lines">[], sold: SplitSold[], ownerId })` returns `{ received, toStores, stores: number, sizes: SplitSize[], lines: SplitLine[] }`:
  - `SplitSize = { skuId, size, received, ready, inspection, held, toStores }`;
  - `SplitLine = { id: "<locationId>|<skuId>", skuId, size, locationId, ready, onTheWay, asked, max, need, units, inStockDays, perWeek, qty, reason }` (R6, R7).
- `splittable(receipt, materials, warehouseId): boolean` (R5 filter).

### 3.2 localStorage keys and seeds
| Key | Version | Change |
|---|---|---|
| `stock-movements`, `stock-levels` (v1), `receipts`, `materials` (v2), `buying-reorder-levels` (v1) | unchanged | read only |
| `transfers` | unchanged | E28 only `create`s rows through `transferRepo`, with the existing schema |
| `purchase-orders` | **unchanged (v2)** | drafts from Suggested buys get one longer notes sentence; the schema is unchanged |

No seed file changes. Every worked number in §2 comes from the existing seed with today = 2026-12-19.

### 3.3 Web data
- `suggested-buys.tsx` reads `useMovements()` (already cached by `useSuggestedBuys`) and memoises `salesVelocity(movements, localToday())`.
- `store-split.tsx` reads `receiptHooks`, `levelHooks`, `transferHooks`, `useMovements`, `useMasters` and `stylesHooks` (for `skuLabel`).

### 3.4 Migration
None. No store or schema changes. A browser with stored data sees its own receipts, transfers and sales in the split.

## 4. Screens

### 4.1 Suggested buys (existing, `/buying/suggested-buys`)
- Why cell: under the existing `why`, garment lines get `<span className="text-muted-foreground">{sizeSplitText(...)}</span>` (R4).
- Nothing else changes: columns, header and subtitle stay as they are.

### 4.2 `/warehouse/store-split` (`StoreSplit`, new)
- Without `canSee(user, "warehouse")`: `AccessDenied area="Warehouse"` (as on the overview).
- `PageHeader`:
  - eyebrow "Warehouse", title "Store split";
  - subtitle "Send a receipt's pieces to the stores that need them, best seller first. Sold-out days do not count against a store." plus the R8 view-only sentence;
  - action **Create transfers** (`transfer.request` only, `loading` while saving).
- `Select` "Receipt" (`split-receipt`) with the R5 options. The R5 empty and "pick" states use `EmptyState`.
- Summary `p` (R8 summary line).
- "By size" `DataTable` (caption "By size"): Size · Received · Ready to send · Awaiting inspection · Held · To stores.
- "By store" `DataTable` (caption "{n} store lines", searchable, `selection` when allowed):
  - columns: Store · SKU (`skuLabel`) · Need · Sells a week · Send · Why (R7);
  - checkbox label `"Select {sku} for {store}"`;
  - `canSelect = qty > 0`.
  Empty: "No store needs these sizes." / "Every store is at its maximum for this receipt's sizes."
- `FieldError` for refusals. Created card "Requested from GRN-…:" with links.

### 4.3 Warehouse › Overview (existing)
- `PageHeader` gains `actions`: a link-styled `Button` "Split a receipt to stores" → `/warehouse/store-split`, following the `suggested-buys.tsx:206` header link pattern. It shows in both the loading and the loaded header. The KPI tiles are unchanged.

## 5. Draft ADRs (the orchestrator appends them)
- **ADR-173: Sales rate leaves out sold-out days (E28, 2026-12-19; ENZI-ERP-V1 RULE-C3-03).**
  - rate = units sold net of returns ÷ days in stock, over the 28 local days ending today. With no sale in that window, the 28 days ending at the latest sale are used.
  - A day counts as in stock when the place had ready pieces at its start or sold that SKU that day.
  - One function in `procurement/size-curve.ts` feeds the size curve and the store split.
  - Replenishment's ranking and Suggested buys' "Used … in 28 days" stay raw counts.
- **ADR-174: A garment buy is sized by a sales curve per style + colour, written into the PO notes (E28, 2026-12-19; demo defaults D1, D6).**
  - The curve is the sum of ADR-173 rates per size across places. Sizes are split by largest remainder, so they add up to the buy.
  - Suggested buys shows the split and passes it in the line's `why`, so `draftPos` writes it into the notes.
  - No PO line sizes. `purchase-orders` stays v2, and `suggested-buy.ts` and `suggested-po.ts` do not change.
- **ADR-175: Store split of a warehouse receipt is a Warehouse page that requests transfers (E28, 2026-12-19; demo defaults D3-D5, D7).**
  - For a posted garment receipt at Bhiwandi, each SKU's pieces (at most received, at most ready to send less open requests) go to stores below their maximum, highest ADR-173 rate first.
  - Requested and picked transfers count as already asked for.
  - Ticked lines become one requested transfer per store through `transfersFromSuggestions`.
  - No new store, no schema change, no movement. The page sits at `/warehouse/store-split`, linked from the Warehouse overview header, so the receipt screens, Replenishment and the nav are unchanged.

## 6. Stories (build order)

"+ std" = `pnpm --filter web lint && pnpm turbo run typecheck --concurrency=1`. "+ dstd" = `pnpm --filter @enzi/domain lint && pnpm turbo run typecheck --concurrency=1`.
- Thin route files and the developer's own `*.test.*` files do not count toward the 5-file limit.
- Web test runs take a light slot (`source /g/enzi-locks-take.sh` … `rmdir /g/enzi-locks/light-$SLOT`).
- Heavy jobs take the FIFO ticket (`source /g/enzi-heavy-take.sh <name>` / `source /g/enzi-heavy-release.sh`), with `nice -n 19` and `--maxWorkers=1`.
- Each story runs on the rebased branch right before its merge (ADR-075 add. 2).
- Under ADR-075 add. 3, a story check is the domain suite plus the web folders that import the changed module, under a light slot. The whole suite runs once, at the epic gate (E28.3).
- Edge tests: about 10-20 per story. Domain tests pin `today = "2026-12-19"`. Web tests use `vi.setSystemTime(new Date("2026-12-19T10:00:00+05:30"))` with `shouldAdvanceTime`, so `localToday()` is fixed.

### E28.1 Sales rate without sold-out days, size curve, and the size split on Suggested buys (M)
- **Files:**
  - `packages/domain/src/procurement/size-curve.ts` (new)
  - `apps/web/src/modules/buying/suggested-buys/suggested-buys.tsx:78-89` (`why` for garment lines), `:181-193` (Why cell); import `useMovements`, `salesVelocity`, `sizeCurve`, `splitBySizes`, `sizeSplitText`
  - own tests `packages/domain/src/procurement/size-curve.test.ts`, `apps/web/src/modules/buying/suggested-buys/size-split.test.tsx`.
- **AC:**
  1. The §3.1 `size-curve.ts` exports exist. On the seed ledger with today 2026-12-19, `salesVelocity` gives the R1 worked rows: Jubilee L 10/10, Indira L 17/28, Khan L 26/28, Bandra L 33/21, and XXL 6/10, 3/10, 2/10, 5/10.
  2. The window falls back: with today 2027-02-01 (no sale in 28 days), the window ends on 2026-12-01, and Bandra L is 33 in 21 days.
  3. Day rule edges:
     - an opening and a sale on the same day count that day;
     - returns only → units ≤ 0 → rate 0;
     - `mat-` ids are skipped;
     - no row is NaN or Infinity;
     - a sale outside the window is ignored.
  4. `sizeCurve` and `splitBySizes` follow R2 and R3: 1563 → 48/321/462/444/115/173; 1500, 7 and 1 as worked; 0, 2.5 and −1 → `[]`; an empty curve → `[]`; the sum always equals qty; ties go to the earlier size.
  5. `sizeSplitText` returns both R3 sentences exactly.
  6. Screen at 2026-12-19: the GAR-PACE-TEE row shows the 1563 sentence. Buy 1500 shows the 1500 sentence. Buy "2.5" shows none. FAB-JER-EMB shows no "Sizes by sales".
  7. Create POs with GAR-PACE-TEE and FAB-JER-EMB ticked:
     - the Kavya draft's notes contain `GAR-PACE-TEE: Below reorder level` followed by the 1563 sentence;
     - with Buy 1500 and a reason, the notes contain the 1500 sentence and "Changed from 1,563 to 1,500 pcs";
     - the JER draft notes have no "Sizes by sales".
  8. Every existing `suggested-buys` test passes unchanged.
- **Verify:** `cd packages/domain && npx vitest run && cd ../../apps/web && npx vitest run src/modules/buying/suggested-buys` + dstd + std.
- **Deps:** none. **First tool:** lines given.

### E28.2 Store split of a warehouse receipt: domain and page (L)
- **Files:**
  - `packages/domain/src/procurement/store-split.ts` (new)
  - `apps/web/src/modules/warehouse/store-split/store-split.tsx` (new)
  - `apps/web/app/(console)/warehouse/store-split/page.tsx` (new, thin, like `warehouse/transfer-batches/page.tsx`)
  - own tests `packages/domain/src/procurement/store-split.test.ts`, `apps/web/src/modules/warehouse/store-split/store-split.test.tsx`.
- **AC:**
  1. `storeSplit` on the seed, with `sold` taken from the E28.1 rows (domain test: build `sold` with `salesVelocity` once E28.1 is merged, or inline the worked numbers before that), gives the R6 tables for GRN-000019 and GRN-000018 exactly, including L Bandra 5 / Jubilee 6 / Khan 0 / Indira 0 and the totals 52 (4 stores) and 27 (2 stores).
  2. The R7 reason sentences come back exactly for the four worked rows.
  3. Stock guards:
     - the sum per SKU never exceeds `min(received, free)`;
     - a `requested` transfer from the warehouse lowers `free`;
     - a `requested` or `picked` transfer to a store lowers that store's need;
     - a `dispatched` transfer counts as on the way (ledger), not as asked;
     - a store with no level gets no row;
     - the warehouse's own level is ignored;
     - need ≤ 0 gives no row.
  4. Ranking: a higher rate wins. On an equal rate the larger need wins, then the lower `locationId`. A store with rate 0 still gets the remaining pieces.
  5. `splittable`:
     - a draft receipt is excluded;
     - a fabric-only receipt is excluded;
     - a receipt at a store is excluded;
     - a garment line without sizes is excluded.
  6. Page (system time 2026-12-19, warehouse user):
     - R5 options in order (GRN-000018 first);
     - picking GRN-000019 shows the summary "GRN-000019 · 400 pieces received. 52 go to 4 stores; the rest stay at Bhiwandi warehouse.";
     - the L size row reads 100 / 11 / 38 / 0 / 11;
     - the 13 rows with pieces start ticked and the XXL rows cannot be ticked.
  7. Create transfers: 4 transfers are requested, the toast is "4 transfers are requested.", and the card shows "Requested from GRN-000019:" with 4 links. Afterwards the summary says "Nothing goes to stores right now; the pieces stay at Bhiwandi warehouse." A triple click creates 4, not 12.
  8. A qc user sees both tables with no checkboxes and no button, and the subtitle has "You can view this but not ask for stock to be sent." A store user gets AccessDenied.
- **Verify:** `cd packages/domain && npx vitest run && cd ../../apps/web && npx vitest run src/modules/warehouse/store-split src/modules/stock/transfers src/modules/stock/replenishment` + dstd + std.
- **Deps:** the domain part has none (structural `SplitSold`). The page imports `salesVelocity`, so the developer rebases on E28.1 before wiring the page, and E28.2 merges after E28.1.

### E28.3 Entry link on the Warehouse overview, the epic e2e and the gate (S)
- **Files:**
  - `apps/web/src/modules/warehouse/overview/overview.tsx:15` (`PageHeader` `actions`, §4.3)
  - `apps/web/e2e/e28-size-curve-store-split.spec.ts` (new)
  - own test `apps/web/src/modules/warehouse/overview/store-split-link.test.tsx`.
- **AC:**
  1. Every warehouse-area role (founder, sourcing, qc, warehouse, auditor) sees "Split a receipt to stores" → `/warehouse/store-split`, while loading and when loaded. The six KPI tiles and their links are unchanged.
  2. The e2e uses `page.clock.install({ time: new Date("2026-12-19T10:00:00+05:30") })` (precedent `e2e/money-stock-ic.spec.ts:169`).
  3. e2e happy path:
     - sourcing opens Suggested buys and sees, on GAR-PACE-TEE, "Sizes by sales, sold-out days left out: XS 48, S 321, M 462, L 444, XL 115, XXL 173.";
     - sourcing ticks it and presses Create POs; the Kavya draft's "Notes for the supplier" contain that sentence;
     - a warehouse user opens Warehouse › Overview › "Split a receipt to stores" and picks GRN-000019;
     - the summary says 52 go to 4 stores; the Jubilee L row sends 6 and the Khan L row says "Gets none: faster stores took the 11 pieces.";
     - Create transfers gives "4 transfers are requested.", and Stock › Transfers lists 4 new requested transfers.
  4. e2e key refusals:
     - the XXL rows of GRN-000019 cannot be ticked ("nothing of this size is ready to send");
     - a qc user sees the split with no checkboxes and no Create transfers;
     - GRN-000018 shows M with 80 awaiting inspection.
- **Verify:** `cd apps/web && npx vitest run src/modules/warehouse/overview` + std. Then, under the heavy ticket: `pnpm build && nice -n 19 pnpm e2e e2e/e28-size-curve-store-split.spec.ts e2e/e11-suggested-buys.spec.ts e2e/stock-transfers.spec.ts e2e/stock-levels-receipts.spec.ts --workers=1`. Then the epic gate (whole suite once) and the Pages steps in `hand-off.md`.
- **Deps:** E28.1 (same developer). The e2e waits for E28.2 to be merged.

### 6.1 Waves and balance (2 developers; S=1, M=2, L=3)
| Wave | Dev A | Dev B | Gate before next |
|---|---|---|---|
| 1 | E28.1 (M) | E28.2 domain part (`store-split.ts` + its test) | E28.1 merged (one domain-suite + web run at a time) |
| 2 | E28.3 unit part (overview link) | E28.2 page, after rebasing on E28.1 | E28.2 merged |
| 3 | E28.3 e2e + epic gate | - | founder approval |

Points: **A 3** (E28.1, E28.3) · **B 3** (E28.2).

B has one story because the split's domain and page share all their context, and splitting them would only add a hand-off. B's wave-1 work needs nothing from A because `store-split.ts` takes sales as a structural type.

**File ownership** (no file in both queues):
- **A:** `procurement/size-curve.ts`, `size-curve.test.ts`, `buying/suggested-buys/suggested-buys.tsx`, `suggested-buys/size-split.test.tsx`, `warehouse/overview/overview.tsx`, `overview/store-split-link.test.tsx`, `e2e/e28-size-curve-store-split.spec.ts`.
- **B:** `procurement/store-split.ts`, `store-split.test.ts`, `warehouse/store-split/store-split.tsx`, `store-split/store-split.test.tsx`, the `/warehouse/store-split` route.

**Cross-developer deps (read only):**
- E28.2's page (B) imports `salesVelocity` from A's `size-curve.ts`, which merges in wave 1.
- E28.3's e2e (A) needs E28.2 (B) merged.

## 7. Spec changes (for the test writer; developers do not edit these)
**None expected.** Checked and unchanged on purpose:
- `buying/suggested-buys/suggested-buys.edge.test.tsx:137-140,229,294` and `suggested-buys.test.tsx:59`: these use `toMatch(^JER…)`, `toContain` or `not.toContain("Changed from")`. The size sentence goes only on garment lines and is appended after the why. Row lookups use the code, the checkbox label and `Why change <code>`, and none of these change.
- `buying/suggested-buys/seed.test.ts:58`, `seed.edge.test.ts:34`: the lines, quantities and why texts are unchanged (`suggest-buy.ts` is untouched).
- `e2e/e11-suggested-buys.spec.ts:58-60`: it checks only the Shree draft's notes. The Kavya (Pace Tee) notes gain a sentence that no assertion reads.
- `warehouse/overview/overview.test.tsx:15-20`, `overview.edge.test.tsx:55` (`it.each(TILES)`), `overview-display.edge.test.tsx:60-67`: the link is a header action, not a tile.
- `shell/nav.test.ts`, `templates-nav.edge.test.ts`: no nav change.
- Replenishment and levels tests (`stock/replenishment/*`, `stock/levels/*`, `e2e/stock-levels-receipts.spec.ts`, `e2e/selling-replenishment.spec.ts`): those files are untouched.
- Seed pin tests (`data/seed/*.test.ts`): no seed file changes.
- No access-matrix test changes: no permission is added.

Test writer focus per story (about 10-20 each):
- E28.1: the R1 day rule at the window edges, the fallback, the R3 remainder ties, and the qty-equals-sum invariant.
- E28.2: the R6 caps (received, free, open requests), the ranking ties, and the refusal and double-click paths.
- E28.3: link roles; the e2e is the only spec.

**Web chunks for the per-story runs:** buying (suggested-buys), warehouse (store-split, overview), stock (transfers, replenishment, read-only importers). The epic gate runs the whole suite.

## 8. Founder questions (none blocking; the §2.5 defaults apply)
| # | Question | Demo default |
|---|---|---|
| FQ1 | Should the size curve be per style and colour, or per department (all tees together), which helps new styles with no sales yet? | D1: per style + colour. A colour with no sales gets no size split. |
| FQ2 | Is "a day without stock at the start of the day and no sale that day" the right way to leave out sold-out days? | D2: yes. |
| FQ3 | When a receipt is split, should stores be filled up to their maximum, or only stores below their minimum? | D3: up to the maximum (new stock). |
| FQ4 | Should the warehouse be able to change a store's quantity on the split, or is tick and untick enough? | D5: tick only. Use Replenishment or a manual transfer to change a quantity. |
| FQ5 | Should the existing Replenishment list also rank stores by this sold-out-aware rate instead of plain 4-week sales? | No. Replenishment is unchanged (inventory track to decide). |
| FQ6 | Do suppliers need the sizes as separate PO lines, or are the sizes in the PO notes enough? | D6: in the notes. |

## 9. Retrospective
Track side, written at hand-over to the main session (2026-12-20). The epic gate and founder approval are still to come.
- 3 stories: E28.1 (domain, then the screen after main's E17.1 Suggested buys landed), E28.2 (domain, then the page), E28.3 (overview link and e2e). At most 3 agents, then 2 after the memory limit.
- Edge tests: E28.1 24, E28.2 26, E28.3 19 (in 8 cases). Track check on main 8c3a0bdf: domain procurement+stock 4,610 (1 load timeout, which passed alone 5/5), web Suggested buys/warehouse/stock/shell, lint, typecheck. e2e: E28 2/2, e11 3/3.
- Fix rounds: 2. E28.2: a garment line with no colour code made a size row with skuId `undefined`; such lines are now skipped. E28.3: the e2e read the transfers caption before the list loaded ("0 of 0"); it now waits for a non-zero total.
- Doc correction: the GRN-000018 worked split was 33 pieces to 2 stores in the plan, but requested transfers count (R6), so it is 27 (Jubilee S has no row, M ready to send is 17).
- Kept: no new store, schema or movement. The size split lives in the PO notes, and the store split makes requested transfers through `transfersFromSuggestions`. Replenishment and the nav are unchanged.
- Deviations accepted: the receipt option label uses the material's full name ("Drift Jogger, stitched"). The "No sales of this colour…" sentence shows on screen but is not written into PO notes.
- Change: wait for main's change to a shared screen (Suggested buys) before writing its edge tests; the domain part can go ahead. In e2e, wait for a loaded value, not just for an element to appear.
