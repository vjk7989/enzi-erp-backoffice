# Epic E21: Transfer documents between own GSTINs, with e-way bill fields

Status: **done.** Plan approved 2026-12-21 with every default (FQ1-FQ8); built on `track/b-e21`; merged to main d3f2d4ac after the epic gate; founder approved the epic 2026-12-21 (ed4b864a). Planner: lean-planner (Opus). Track B (Buying + Warehouse), sixth epic. ADRs **ADR-184 to ADR-186**. Initiative row `docs/bmad/initiative-back-office.md:76` (M, depends on E3, which is on main). Q9 (`:105`) is open, so it is answered by labelled demo defaults (FQ1, FQ3). **5 stories, 9 points.**

ADR-075 is binding. This epic adds:
- one new page: the transfer's tax invoice, printable, with the e-way bill form;
- one new list: transfer tax invoices;
- one link on each of the two existing dispatch screens.

The only domain rules are the ones that protect tax correctness:
- a transfer between two different GSTINs carries a tax invoice;
- a transfer over ₹50,000 cannot leave without its e-way bill details.

The job-work challan is not part of this epic. It belongs to E18 (`ux-flows.md:196`).

Line numbers are from `track/b-e21` at `2fb92632`. Developers re-map lines by symbol name before each brief.

## Cross-track files (main's OK needed)
Main's OK (2026-12-20, applies once the founder approves the plan): both files are approved. `transfer-detail.tsx` stays additive only, and a refusal leaves the transfer unchanged with no half-done dispatch. Rebase right before merging, because track-i's E6 may land first. `transfer-doc.ts` stays in `domain/src/warehouse`.

| File | Owner | E21 change | Story |
|---|---|---|---|
| `apps/web/src/modules/stock/transfers/transfer-detail.tsx:108-127` | Track I | Additive. The Dispatch click awaits `prepareDispatchDocs([t.id])` and its `commit` before the existing `run(...)`. A "Tax invoice" outline link is added to `actions` when the transfer crosses GSTINs. | E21.3 |
| `packages/domain/src/warehouse/transfer-doc.ts` (new) | `domain/src/warehouse/**`, not in `track-B-buying.md:6` | New file only. Fallback: `domain/src/procurement/transfer-doc.ts`. | E21.1 |

These are imported read-only:
- `sales/gst.ts:97-158`;
- `product/hsn.ts:63-79`;
- `product/style.ts:83-89`;
- `stock/transfer.ts:36-51,160-184`;
- `access.ts:73`;
- web `settings/gstins/data.ts:19-32`, `stock/tax/data.ts:11-32`, `stock/styles/data.ts:12-30`, `stock/transfers/data.ts:14-21`;
- `buying/masters`.

These are checked and not touched:
- `money/posting.ts`. Stock transfers post nothing; only customs transfers into co-in post, at `:258-271`.
- `shell/nav.ts`, `shell/links.ts`, `production/*`, `making/job-work/challan.tsx` (used as the print pattern only), the receipt screens, and the E9/E17 files.

## 0. Inputs
| Source | Finding |
|---|---|
| Initiative `:76,105` | Q9: tax invoice or delivery challan; is the e-way bill done by hand? Answered by demo defaults FQ1 and FQ3. |
| UX flow (c) `ux-flows.md:89-95,196-197` | "On dispatch between different GSTINs it creates the tax invoice or delivery challan and the e-way bill fields." Zero documents are made by hand. |
| E3 (ADR-100 to ADR-102) | One GSTIN per state per company, so different GSTINs means different states, and the tax is always **IGST**. |
| Tax master E2 (`hsn.ts`, seed `stock/hsn-codes.json`) | 6103, 6109, 6110: band rule, 5% up to ₹2,500 a piece, else 18%. `ruleOn(record, date)`. |
| Styles seed | Pace Tee cost 820, HSN 6109. Flex Jogger cost 1,120, HSN 6103. The highest cost is the Shell Jacket at 2,150, so the 18% path uses a fixture. |
| Transfers seed (`stock/transfers.json`, `warehouse/transfers-requested.json`) | All leave `loc-bhiwandi` (MH 27AAEZD1234A1Z5).<br>- TR-000001/2/4/8 go to Bandra, same GSTIN.<br>- TR-000003 (dispatched) and TR-000007 (requested) go to Jubilee, TG 36….<br>- TR-000005 (requested) goes to Khan Market, DL 07….<br>- TR-000006 (requested) goes to Indiranagar, KA 29….<br>**No seed is added.** |
| Dispatch paths | Two paths, both calling `dispatchTransfer` (`stock/transfer.ts:160-184`):<br>- `stock/transfers/transfer-detail.tsx:123-127` (via `useTransferStep`);<br>- `warehouse/transfer-batches/data.ts:132-153` `dispatchBatch`. |
| Print pattern | `selling/shipments/packing-slip.tsx:38-45`, `making/job-work/challan.tsx:20-31`, thin route `app/(console)/selling/shipments/packing-slip/page.tsx`. |
| Existing dispatch tests | They dispatch TR-000005/6/7, which cross GSTINs and are each under ₹50,000: `batch-steps.edge.test.ts`, `batch-screens.edge.test.tsx`, `transfer-batches.test.tsx`, `e2e/warehouse-transfers.spec.ts`. That is why the invoice is made automatically up to ₹50,000. |

**Rulings (orchestrator):**
- **(a)** The document is its own store, `transfer-docs`, keyed by `transferId`. `TransferSchema` and `transfers` v1 are unchanged.
- **(b)** At dispatch, a transfer that crosses GSTINs and is worth ₹50,000 or less gets its tax invoice made automatically. Over ₹50,000:
  1. the warehouse makes the invoice first on the Tax invoice page;
  2. it generates the e-way bill on the portal;
  3. it pastes the number back.
  Dispatch is refused until then.
- **(c)** One prepare/commit pair in `warehouse/transfer-docs/data.ts` serves both dispatch paths. The batch path runs prepare after its existing step loop, so the pinned refusals keep their place. The detail path runs prepare before `run`.
- **(d)** The doc is written before the stock moves. If the dispatch is then refused, the doc stays on the picked transfer and is reused on retry (idempotent per transfer).
- **(e)** No new permission. Viewing needs `canSee(user, "warehouse")`. Making a doc and saving e-way bill fields need `transfer.dispatch`.
- **(f)** No posting (ADR-184, FQ6). No government API.

## 1. Current code
| What | Where |
|---|---|
| Transfer model | `packages/domain/src/stock/transfer.ts:7,10-18,36-51`; unchanged |
| Dispatch step | `transfer.ts:160-184` `dispatchTransfer` (needs `transfer.dispatch` and `picked`) |
| Detail dispatch | `stock/transfers/transfer-detail.tsx:64,71-89,123-127` (shared, additive only) |
| Batch dispatch | `warehouse/transfer-batches/data.ts:33-42` (`serial`), `:46-57`, `:60-68` (`appendAll`), `:132-153` |
| Batch screen | `warehouse/transfer-batches/batch-detail.tsx:53,125-129,170-176` |
| GSTINs | `packages/domain/src/sales/gst.ts:78-94,97-134,147-158`; web `settings/gstins/data.ts:19-32`; seed `selling/gst-registrations.json`, legal name "ENZI Apparel Pvt Ltd (demo)" |
| Tax master | `product/hsn.ts:21-32,63-68,76-79`. `rateFor` takes a tax-inclusive price, so E21 uses `cost <= upTo` instead. |
| Styles | `product/style.ts:83-89` `parseSkuId`; web `stock/styles/data.ts:12-30` |
| Numbers | `packages/domain/src/masters.ts:218` `nextNumber` |
| Overview | `warehouse/overview/overview.tsx:17-26`: one header link since E28 |
| Dates | `@enzi/domain/dates` `localToday`; never `toISOString().slice(0,10)` |

## 2. Epic spec

### 2.1 Rules
**R1 Which transfers need a document.** `docGstins(transfer, registrations)`:
- Find the registration whose `locationIds` contains the from-site, and the one that contains the to-site.
- If both exist and their `gstin`s differ, return `{ from, to }`. Otherwise return `null`.
- Worked:
  - TR-000004 and TR-000008 → `null`;
  - TR-000005 → 27AAEZD1234A1Z5 → 07AAEZD1234A1Z6;
  - TR-000006 → 29AAEZD1234A1Z3;
  - TR-000007 and TR-000003 → 36AAEZD1234A1Z8.

**R2 The document.**
- Kind: `"tax-invoice"`.
- Title: **"Tax invoice (stock transfer between own GSTINs)"**.
- Tax: IGST.
- Place of supply: the recipient's state, for example "Delhi (07)".

**R3 Lines and value.** `buildTransferDoc({ transfer, registrations, styles, hsn, today, existingNumbers })`:
- Only lines with `pickedQty > 0` count. The transfer must be `picked`, or: `"Pick {number} first. The tax invoice uses the picked pieces."`
- Style lookup: `parseSkuId(skuId).styleCode`. If it is missing: `"{skuId} has no style, so its value is unknown."`
- HSN lookup: if it is missing: `"HSN {hsn} of {style.code} is not in the tax master."` A problem from `ruleOn` is returned as it is.
- Rate is `style.cost`. GST % is `flat ? rate : (cost <= upTo ? low : high)`.
- All amounts are worked in paise:
  - taxable = cost × qty;
  - igst = `Math.round(taxablePaise × pct / 100)`;
  - they are stored in rupees;
  - total = taxable + igst.
- Worked, **TR-000005**:
  - 8 × 820 = 6,560 → 328;
  - 6 × 820 = 4,920 → 246;
  - 10 × 1,120 = 11,200 → 560;
  - **22,680 · 1,134 · ₹23,814**.
- TR-000006: 28,200 · 1,410 · ₹29,610.
- TR-000007: 24,920 · 1,246 · ₹26,166.
- The e2e transfer (Flex Jogger charcoal S 50 → Khan): 56,000 · 2,800 · **₹58,800**.
- Fixture: a ₹2,600 band-rule style gets 18%.

**R4 Number series per GSTIN.** `nextNumber("ST" + from.stateCode, numbers with the same fromGstin)`:
- The numbers run **ST27-000001**, ST27-000002, and so on.
- The series runs on across financial years (D4).
- The date is `today`.

**R5 Snapshot.**
- Lines, parties and totals are frozen when the doc is made.
- Only the e-way bill fields can change, and only while the transfer is `picked`.
- One doc per transfer; making it again returns the existing one.

**R6 E-way bill fields.** `ewb = { vehicleNo?, transporter?, distanceKm?, ewbNo? }`. `ewbProblem(input)`:
- **Vehicle:** upper-cased, with spaces and hyphens removed. It must match `/^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{4}$/`, or: `"Enter the vehicle number like MH04AB1234."` "mh 04-ab 1234" is saved as MH04AB1234.
- **Distance:** a whole number from 1 to 4000, or: `"Enter the distance in whole km, from 1 to 4000."`
- **E-way bill number:** 12 digits after removing spaces, or: `"The e-way bill number has 12 digits."`
- **Transporter:** optional, at most 100 characters, or: `"Use 100 characters or fewer for the transporter."`
- Empty fields are allowed on save.

**R7 Dispatch rule.** `TRANSFER_DOC_THRESHOLD = 50000`. `dispatchDocProblem(transfer, doc | undefined, gstins | null, built?)`:
- If `gstins` is `null`: no problem.
- No doc, total ≤ 50,000: no problem; the doc is made at dispatch.
- No doc, total > 50,000: `"{TR} is worth ₹{total}, over ₹50,000, so it needs an e-way bill. Open its tax invoice, make it, and enter the e-way bill before dispatch."`
- Doc over 50,000 with a field missing: `"Enter the {missing} on {ST number} before dispatch. It is over ₹50,000, so it needs an e-way bill."`
  - The missing fields are listed in the order vehicle number, distance, e-way bill number.
  - They are joined with ", " and " and ".
- ₹50,000.00 needs no e-way bill; ₹50,000.01 does.
- Amounts are shown with `toLocaleString("en-IN")`.

**R8 Dispatch paths.** `prepareDispatchDocs(transferIds)` loads the data fresh:
- It checks every `picked` transfer that crosses GSTINs against R7. It returns the first `{ error }` and writes nothing.
- Otherwise it returns `{ commit }`. `commit` creates the missing docs in one serial queue, re-checking per transfer.
- Batch: prepare runs after the existing step loop, then `commit`, then `appendAll`.
- Detail:
  1. await prepare;
  2. on an error, `setError`, show a toast and stop;
  3. otherwise await `commit`, then the existing `run(...)`.
- Transfers that are not picked are skipped.

**R9 The page** `/warehouse/transfer-docs/view?id=<transferId>`:
- Same GSTIN: **"{from site} and {to site} share GSTIN {gstin}, so this transfer needs no tax document."**
- No doc, requested: **"Pick {TR} first. The tax invoice uses the picked pieces."**
- No doc, picked: a preview, plus **Make tax invoice** (`transfer.dispatch`). Toast: "ST27-000001 is made."
- No doc, dispatched or later: **"No tax invoice was made for {TR}. It was sent before tax invoices were made here."**
- Doc: the printable invoice and the e-way bill card.
  - The card is editable while the transfer is `picked`, for users with `transfer.dispatch`.
  - It shows "Needed before dispatch: over ₹50,000." or "Optional: ₹50,000 or less."
- Cancelled with a doc: **"{TR} was cancelled, so {ST number} is void."**

### 2.2 Constraints
- No schema change to `transfers`.
- New store: `transfer-docs` v1, no seed.
- No movement, no journal.
- Domain code is pure and takes `today`.
- UI only from `@enzi/ui`. No new dependency.
- Developers never edit `*.edge.test.*`.

### 2.3 Done when
- Dispatch to a store on another GSTIN leaves a numbered, printable tax invoice, made automatically up to ₹50,000.
- Over ₹50,000:
  1. the invoice is made first;
  2. the e-way bill is generated on the portal;
  3. the vehicle, distance and number are pasted back.
  Dispatch is refused until then.
- Same-GSTIN transfers are unchanged.
- One e2e passes, and the epic gate is green.

### 2.4 Out of scope
- Delivery challans, credit notes, cancelling an invoice beyond the derived "void".
- e-invoicing (IRN/QR), any GSTN or EWB API, Part-A export, EWB validity.
- IGST posting (FQ6), and valuing at moving-average cost or MRP (FQ2).
- A nav entry or a `RecordKind`, finance access to the list (FQ7), and docs for transfers from factories or mills.

### 2.5 Demo defaults (ENZI to confirm)
- D1: a **tax invoice** (a supply between distinct persons), not a delivery challan.
- D2: value = standard cost × picked pieces, with IGST at the HSN rule's rate for that per-piece value.
- D3: the e-way bill is made **by hand** on the portal. ENZI keeps the vehicle, transporter (optional), distance and the 12-digit number. These are required only over **₹50,000**, tax included.
- D4: numbers are `ST<state code>-000001` per GSTIN, running on across financial years.
- D5: up to ₹50,000 the invoice is made automatically at dispatch. Over that, it is made by hand first.

## 3. Data
### 3.1 Domain `packages/domain/src/warehouse/transfer-doc.ts` (new)
- `TRANSFER_DOC_THRESHOLD`.
- `TransferDocLineSchema { skuId, hsn, qty, rate, gstPct, taxable, igst }`.
- `EwbSchema`.
- `TransferDocSchema`: `recordFields` plus `transferId`, `transferNumber`, `number`, `kind`, `date`; `from` and `to`, each `{ gstin, state, stateCode, legalName, address, locationId }`; `lines`, `taxable`, `igst`, `total`, `ewb`, `madeBy`.
- `docGstins`, `buildTransferDoc`, `ewbProblem`, `ewbMissing`, `dispatchDocProblem`, `transferDocNumber`.

### 3.2 localStorage
- `transfer-docs`: **new, v1**, `seed: []`, `idPrefix: "std"`.
- Read only: `transfers`, `stock-movements`, `gst-registrations`, `locations`, `styles`, `hsn-codes`.
- No seed file changes, so no count pins move.

### 3.3 Web `apps/web/src/modules/warehouse/transfer-docs/data.ts` (new)
- `transferDocRepo`, `transferDocHooks`, `transferDocHref`.
- `loadDocContext`, `makeTransferDoc`, `saveEwb`, `prepareDispatchDocs`, `useTransferDocNeeded`.
- One `serial` write queue, following the pattern in `transfer-batches/data.ts:33-42`.

### 3.4 Migration
None. Transfers dispatched before E21 show the "No tax invoice was made" state.

## 4. Screens
- **4.1** `/warehouse/transfer-docs/view?id=`:
  - Without warehouse access: AccessDenied.
  - A `print:hidden` bar with "Print or save as PDF" and "Back to {TR}".
  - An A4 article:
    - title, number and date;
    - Supplier and Recipient blocks: legal name, GSTIN, address, state;
    - place of supply;
    - lines: Item · HSN · Qty · Rate · Taxable · IGST % · IGST;
    - totals;
    - a Transport block;
    - footer: "Stock transfer between GSTINs of the same company (demo default, ENZI to confirm)."
  - The e-way bill Card (`print:hidden`) with 4 inputs, Save, and the needed/optional line.
- **4.2** `/warehouse/transfer-docs` list:
  - DataTable with the caption "{n} tax invoices".
  - Columns: Number · Date · Transfer · From GSTIN · To GSTIN · Taxable · IGST · Total · E-way bill · Status ("Void").
  - Newest first.
  - Empty state: "No tax invoices for transfers yet." / "They are made when a transfer to another GSTIN is dispatched."
- **4.3** Existing screens:
  - Overview: a second header link, "Transfer tax invoices".
  - Batch detail: a "Tax invoice" link per transfer that crosses GSTINs.
  - Transfer detail: a "Tax invoice" outline link, and the Dispatch click per R8.

## 5. ADRs (appended to the architecture record)
- **ADR-184** A transfer between two own GSTINs carries a tax invoice at standard cost with IGST; no posting.
- **ADR-185** Transfer tax invoices are their own store, with a number series per GSTIN.
- **ADR-186** Dispatch makes the invoice up to ₹50,000; above that it needs the e-way bill details first; no government API.

## 6. Stories
In the Verify lines:
- "+ std" = `pnpm --filter web lint && pnpm turbo run typecheck --concurrency=1`.
- "+ dstd" = domain lint, then typecheck.

Thin routes and the developer's own `*.test.*` files don't count toward the 5-file limit.

Test setup: domain tests pin `today = "2026-12-20"`. Web tests use `vi.setSystemTime(new Date("2026-12-20T10:00:00+05:30"))` with `shouldAdvanceTime`.

### E21.1 Domain rules and the store (M) — Dev A
- **Files:**
  - `packages/domain/src/warehouse/transfer-doc.ts` (new);
  - `apps/web/src/modules/warehouse/transfer-docs/data.ts` (new; repo, hooks and href only);
  - own test `transfer-doc.test.ts`.
- **AC:**
  1. `docGstins` gives the R1 results. `loc-kavya` (no registration) gives `null`.
  2. `buildTransferDoc` gives TR-000005 22,680 / 1,134 / 23,814 with 3 lines, plus the TR-000006 and TR-000007 totals.
  3. The R3 sentences are exact: requested transfer, unknown style, missing HSN. A ₹2,600 band-rule style gets 18%. A flat rule uses its rate. Lines with pickedQty 0 are left out.
  4. Numbers go ST27-000001, then ST27-000002. An ST07 doc does not advance ST27. Series never collide.
  5. `ewbProblem` normalises "mh 04-ab 1234". It refuses each bad field (distance 0, 4001, 2.5). Empty input is OK.
  6. `dispatchDocProblem`:
     - null GSTINs → `null`;
     - exactly 50,000.00 → `null`;
     - ₹58,800 with no doc → the first R7 sentence;
     - a doc with only the vehicle → "Enter the distance and e-way bill number on ST27-000001 before dispatch. It is over ₹50,000, so it needs an e-way bill.";
     - a complete doc → `null`.
  7. The schema parses a built doc. The repo is `transfer-docs` v1 with an empty seed.
- **Verify:** `cd packages/domain && nice -n 19 npx vitest run src/warehouse --maxWorkers=1` + dstd + std.
- **Deps:** none.

### E21.2 Make, e-way bill, prepare-at-dispatch, the printable page (L) — Dev A
- **Files:**
  - `warehouse/transfer-docs/data.ts`: add `loadDocContext`, `makeTransferDoc`, `saveEwb`, `prepareDispatchDocs`, `useTransferDocNeeded`, `serial`;
  - `warehouse/transfer-docs/transfer-doc.tsx` (new);
  - route `app/(console)/warehouse/transfer-docs/view/page.tsx` (new, thin);
  - own tests `data.test.ts`, `transfer-doc.test.tsx`.
- **AC:**
  1. `makeTransferDoc` on a picked TR-000005 stores ST27-000001. A second call returns the same doc. A triple call in parallel stores one doc.
  2. `saveEwb` normalises and stores. It gives the R6 refusals. A dispatched transfer is refused with "The e-way bill can only change before dispatch." A user without `transfer.dispatch` is refused with "Only the warehouse or the founder can change the e-way bill."
  3. `prepareDispatchDocs`:
     - TR-000004 → a `commit` that writes nothing;
     - TR-000005 picked → `commit` stores ST27-000001;
     - the 50-piece transfer → the R7 refusal, with nothing stored;
     - a requested transfer is skipped.
  4. The R9 page states: TR-000004 (same GSTIN), TR-000006 (requested), TR-000003 ("No tax invoice was made…"), and the cancelled/void banner.
  5. Make tax invoice on TR-000005 shows the toast "ST27-000001 is made." The invoice shows 27AAEZD1234A1Z5 → 07AAEZD1234A1Z6, "Delhi (07)", ₹23,814, and the print button.
  6. The card shows "Optional: ₹50,000 or less." on TR-000005 and "Needed before dispatch: over ₹50,000." on the 50-piece transfer. It is read-only for qc and after dispatch. A store user gets AccessDenied.
- **Verify:** `cd apps/web && nice -n 19 npx vitest run src/modules/warehouse/transfer-docs --maxWorkers=1` + std.
- **Deps:** E21.1.

### E21.3 Gate both dispatch paths and link the invoice (M) — Dev B
- **Files:**
  - `warehouse/transfer-batches/data.ts:132-153`;
  - `warehouse/transfer-batches/batch-detail.tsx:170-176`;
  - **shared** `stock/transfers/transfer-detail.tsx:108-127`;
  - own tests `transfer-batches/dispatch-docs.test.ts`, `stock/transfers/dispatch-docs.test.tsx`.
- **AC:**
  1. A batch of TR-000005/6/7, picked and packed: Dispatch all makes ST27-000001 to ST27-000003 with totals 23,814 / 29,610 / 26,166.
  2. A batch with a transfer over ₹50,000 and no doc gives the R7 sentence. Nothing moves, no doc is made, and the batch stays picked.
  3. The existing pinned refusals keep their text and order.
  4. Detail:
     - TR-000005 → "TR-000005 is on its way." and ST27-000001 exists;
     - the 50-piece transfer → the refusal as FieldError and a toast, and it stays picked;
     - after making the doc and filling in the EWB fields, Dispatch succeeds;
     - a triple click gives one doc and one dispatch.
  5. TR-000004 dispatches with no doc. The "Tax invoice" link shows on TR-000005, not on TR-000004, and on the batch screen for Khan, Indira and Jubilee.
  6. Existing `stock/transfers`, `warehouse/transfer-batches` and `e2e/warehouse-transfers.spec.ts` tests pass unchanged.
- **Verify:** `cd apps/web && nice -n 19 npx vitest run src/modules/warehouse/transfer-batches src/modules/stock/transfers src/modules/warehouse/transfer-docs --maxWorkers=1` + std.
- **Deps:** E21.2 merged. Main's OK for `transfer-detail.tsx`.

### E21.4 Tax invoice list and the overview link (S) — Dev B
- **Files:**
  - `warehouse/transfer-docs/transfer-doc-list.tsx` (new);
  - route `app/(console)/warehouse/transfer-docs/page.tsx` (new, thin);
  - `warehouse/overview/overview.tsx:21-25`;
  - own tests `transfer-doc-list.test.tsx`, `overview/transfer-docs-link.test.tsx`.
- **AC:**
  1. An empty store shows the empty state.
  2. With ST27-000001 and ST27-000002 stored: newest first, the R3 totals, the EWB number shown, and "Void" for a cancelled transfer.
  3. The number links to `/warehouse/transfer-docs/view?id=tr-seed-5`.
  4. Every warehouse role sees "Transfer tax invoices" on the overview, both loading and loaded. The E28 link and the KPI tiles are unchanged.
  5. A store user gets AccessDenied on the list.
- **Verify:** `cd apps/web && nice -n 19 npx vitest run src/modules/warehouse/transfer-docs src/modules/warehouse/overview --maxWorkers=1` + std.
- **Deps:** E21.1 merged.

### E21.5 Epic e2e and gate (S) — Dev B
- **Files:** `apps/web/e2e/e21-gstin-transfer-ewaybill.spec.ts` (new).
- **AC:**
  1. It uses `page.clock.install({ time: new Date("2026-12-20T10:00:00+05:30") })` and signs in as the seeded warehouse user.
  2. **Happy path:**
     - TR-000005: Pick, Dispatch, and the toast "TR-000005 is on its way.";
     - "Tax invoice" opens ST27-000001 with 27… → 07…, Delhi (07), IGST ₹1,134, total ₹23,814;
     - Overview › "Transfer tax invoices" lists it.
  3. **Same GSTIN:** TR-000004 has no link, and its view URL shows the shared-GSTIN sentence.
  4. **Refusal path:**
     - create Bhiwandi → Khan, Flex Jogger charcoal S 50, then Pick;
     - Dispatch is refused with the ₹58,800 sentence;
     - Make tax invoice, then save the vehicle "mh 04 ab 1234" only. Dispatch is refused with the missing-fields sentence;
     - save distance 1400 and 123456789012. Dispatch succeeds;
     - the invoice shows MH04AB1234 and the number, read-only.
- **Verify:** under the heavy lock, `pnpm build && nice -n 19 pnpm e2e e2e/e21-gstin-transfer-ewaybill.spec.ts e2e/warehouse-transfers.spec.ts e2e/stock-transfers.spec.ts e2e/warehouse-roles.spec.ts --workers=1`. Then the epic gate.
- **Deps:** E21.2, E21.3 and E21.4 merged.

### 6.1 Waves (S=1, M=2, L=3)
| Wave | Dev A | Dev B |
|---|---|---|
| 1 | E21.1 | E21.4 draft |
| 2 | E21.2 | E21.4 merge |
| 3 | - | E21.3 |
| 4 | - | E21.5 + gate |

Points: A 5, B 4. No file is in both queues. B imports A's `data.ts` exports read-only, and only after A's story is merged.

## 7. Spec changes
None are expected. The existing dispatch tests use TR-000005/6/7 (each under ₹50,000) or Bandra (same GSTIN). The test writer checks whether `e2e/warehouse-roles.spec.ts:9` asserts that roles see no unlisted buttons. The new buttons show only to `transfer.dispatch` roles.

## 8. Founder questions (none blocking; the §2.5 defaults apply)
| # | Question | Demo default |
|---|---|---|
| FQ1 (Q9) | For stock sent between our own GSTINs, should we issue a tax invoice or a delivery challan? | D1: a tax invoice (stock transfer). |
| FQ2 | What value goes on the transfer invoice: standard cost, moving-average cost, or a share of MRP? | D2: the style's standard cost. |
| FQ3 (Q9) | Is the e-way bill made by hand on the portal, with ENZI only keeping the vehicle, transporter, distance and number? Is ₹50,000 (tax included) the threshold? | D3: yes, by hand, at ₹50,000. Transporter optional. |
| FQ4 | Should invoices up to ₹50,000 be made automatically at dispatch, or should the warehouse always press Make tax invoice? | D5: automatically up to ₹50,000. |
| FQ5 | Should the number restart each financial year? | D4: one running series per GSTIN. |
| FQ6 | Should a transfer invoice post output IGST at the sender and input credit at the receiver? | No posting; the adviser decides. |
| FQ7 | Should Finance see the transfer invoice list (for GST returns)? | No; warehouse-area roles only. |
| FQ8 | When a picked transfer with an invoice is cancelled, is "void" on screen enough? | Yes. |

## 9. Retrospective
Track side, written at hand-over to the main session (2026-12-21); closed after the gate and approval.
- 5 stories: E21.1 (domain rules and the transfer-docs store), E21.4 (list and overview link), E21.2 (make, e-way bill fields, print view), E21.3 (the dispatch gate on both dispatch paths and the links), E21.5 (e2e). At most 2 agents.
- Edge tests: E21.1 26, E21.2 36, E21.3 23, E21.4 30. Story checks: domain warehouse 368, web transfer-docs/overview 153, web warehouse+stock 2,593 (128 files), lint and typecheck clean each time. e2e: E21 2/2 plus e28, money-stock-ic, stock-transfers, stock-views, warehouse-roles and warehouse-transfers, 19/19 on the first run.
- Fix rounds: 1. E21.4: the list sorted by number only; it now sorts by date, then number.
- Kept: no posting and no government API. The shared transfer screen change is additive, and a refused dispatch leaves the transfer, its history and the stock ledger unchanged (edge test). One new store, `transfer-docs` v1.
- Epic gate (main, on main after the E6 merge): domain 10,347, web 5,885, lint and typecheck clean, e2e 20/20. Merged d3f2d4ac; founder approved 2026-12-21. No rebase was needed on the track: main had no code change in the touched folders while E21 was built.
- Change: the e2e was written blind while the browsers were missing and still passed first time, because each selector was checked against the source; keep doing that for specs written without a browser.

