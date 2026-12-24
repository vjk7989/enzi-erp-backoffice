# Epic E5: CSV import/export, saved lists, copy

Status: inception done (2026-12-23). **Plan approved with defaults 2026-12-24; built, gate green and approved by the founder 2026-12-24.** Planner: lean-planner (Opus). ADR range: **218-222**.
**Update 2026-12-24: plan approved by the founder with all defaults; building on track-i.**
Source: `docs/plan.md:991-992` (S6C.3, S6C.4), `docs/bmad/initiative-back-office.md` E5 row (size **M**, needs E1), UX flow (f) (`docs/bmad/ux-flows.md:128-140`).
Size: **6 stories, 13 points**. This stays inside M (4-6 stories).

## 1. Goal

- Sourcing can add or change many styles from one CSV file. They see every bad line first, and then apply all of the file or none of it.
- They can export the filtered styles list in the same format, edit it and import it again.
- Any user can save a filtered styles list by name.
- A style, a transfer or a web order can start as a copy of an earlier one.

Rulings that apply:
- Q7: CSV only, no new library.
- ADR-075: simple admin console. Rules only where money, stock or tax needs them.
- ADR-210/212: new screens use the page kit and `@enzi/ui`.
- ADR-211: an old screen moves to the kit only in a story that already changes it.

## 2. What exists today (do not build twice)

| What | Where | Use in E5 |
|---|---|---|
| CSV writer and download | `apps/web/src/modules/buying/reports/csv.ts:3-23` (`toCsv`, `downloadCsv`) | Reused unchanged. It puts `'` before text that starts like a formula and writes no byte-order mark. |
| CSV reader | None shared. `packages/domain/src/finance/settlement.ts:25-47` splits on commas and does not handle quotes | E5 builds one. The settlement reader stays as it is. |
| Opening balances, packing lists | `money/opening/`, `warehouse/arrivals/` | No CSV import found in either. Nothing to reuse. |
| Style record and SKU ids | `packages/domain/src/product/style.ts:26-61`, `:74-90` | A SKU id is built from style code + colour code + size, so those codes carry the stock. |
| Fields per department | `packages/domain/src/product/attributes.ts:34-62` (standard), `:154-183` (`fieldsFor`), `:188-209` (`checkValues`) | Columns and checks |
| Departments, HSN check | `product/hierarchy.ts:53` (`levelPath`), `:76` (`isPickable`), `:120` (`departmentDefaults`); `product/hsn.ts:120` (`hsnUseProblem`) | Checks and defaults |
| Bundle price limit | `product/bundle.ts:29` (`bundleMrp`) | An MRP cut by file must not leave a bundle above the MRP of its items |
| Style form rules | `apps/web/src/modules/stock/styles/style-form.tsx`, `submit` in `FormBody` | The import follows the same checks |
| Styles list | `stock/styles/styles-list.tsx:81-278`. Filter state `:87-93`, filtered rows `shown` `:110-117`, actions `:174-190` | Export, saved lists. The search box lives inside `DataTable`, so the page cannot read its text. |
| Local storage | `apps/web/src/data/local-store.ts:114-218`. Each create or update rewrites the whole store | Needs one batch write for all-or-nothing |
| One-at-a-time queue | `making/tech-packs/data.ts:36` (`serial`) | Reused |
| Copy a purchase order | `buying/purchase-orders/po-detail.tsx:308-339`, menu item `:582` ("Duplicate") | **Already built.** No PO work in E5. |
| New transfer form | `stock/transfers/transfer-form.tsx:42-60`; reads `?sku=` | Add `?copy=` |
| New web order form | `selling/orders/order-form.tsx:63-84`; a demo stand-in for the website | Add a copy start |
| Permissions | `packages/domain/src/access.ts:70` (`style.manage`), `:72` (`transfer.request`), `:86` (`order.create`) | No new permission |

Seed: 24 styles, about 15 KB. All have a department.

## 3. Scope

### 3.1 The file (one row per style)
Columns, in this order: `Code, Name, Department, Season, Colours, Sizes, MRP, Member price, Cost, HSN, Status, Launch date`. Then come the style-level standard fields, then the active founder fields, each by its label. If a label is already taken by an earlier column, the heading is `Label (key)`.

| Cell | How it is written |
|---|---|
| Department | `Division > Section > Department`, matched against the full names, any case |
| Colours | `code:Name:swatch; code:Name:swatch`. The swatch is optional: an existing colour keeps its own, a new one gets `stone` |
| Sizes | `S M L`, separated by spaces |
| MRP, member price, cost | Plain rupees, at most 2 decimals. `2,499` is refused, never guessed |
| Launch date | `2026-12-20`, `20-12-2026` or `20/12/2026` (day first) |

### 3.2 Rules
- **R1** `Code` finds the style. A known code is an update, an unknown code is a new style. A file can never rename a code.
- **R2** A column missing from the file leaves that field unchanged. A blank cell clears an optional field. A blank required cell is a bad line.
- **R3** For a new style, blank Sizes and HSN come from the department, and blank Status is active. Category and gender always follow the department.
- **R4** A file can add colours and sizes but never remove them, because stock sits on those SKUs.
- **R5** A line with no change is "No change" and is not checked. A changed or new line passes the same checks as the style form: required fields, pick lists, HSN in the tax master, member price below MRP, and an active department unless it is unchanged.
- **R6** An MRP cut that leaves an active bundle priced above the MRP of its items is a bad line that names the bundle.
- **R7** One bad line blocks the whole file. Apply checks again against current data, then writes all styles in one save.
- **R8** Barcodes, pictures, stage lists and values kept per SKU are never in the file and never changed by it.

### 3.3 Out of scope
- Excel files and any new dependency.
- Column mapping and import of other records (E24, E23).
- One row per SKU, and per-SKU values such as weight in grams.
- Removing colours or sizes, renaming codes, deleting styles, undoing an import.
- Dated GST changes (E2 has them).
- Shared or default saved lists; saved search text, sort order or page.
- Any change to the PO copy.

## 4. Stories

Notation, as in the E7 plan §6:
- "+ std" = `pnpm --filter web lint && pnpm turbo run typecheck --concurrency=1`.
- "+ dstd" = `pnpm --filter @enzi/domain lint && pnpm turbo run typecheck --concurrency=1`.
- "L(cmd)" = `source /g/enzi-locks-take.sh; nice -n 19 <cmd> --maxWorkers=1; rc=$?; rmdir /g/enzi-locks/light-$SLOT; exit $rc`.
- "H(name, cmd)" = `source /g/enzi-heavy-take.sh <name> && trap 'source /g/enzi-heavy-release.sh' EXIT && <cmd>`.

Thin route files and the developer's own `*.test.*` files do not count toward the 5 files. Edge tests: about 10-20 per story.

### E5.1 Shared CSV reader and all-or-nothing save (M, 2)
- **Files:** `packages/domain/src/csv.ts` (new); `packages/domain/package.json:15-17` (add export `"./csv"`); `apps/web/src/data/local-store.ts:114-218` (add `saveAll`).
- **AC:**
  1. `readCsv(text)` returns the headings and the rows with their line numbers, or one sentence saying why the file cannot be read.
  2. It reads quoted commas, quotes and line breaks; CRLF, LF and CR endings; and skips a byte-order mark and blank lines.
  3. It removes the `'` that `toCsv` adds before `= + - @`, tab or CR. Text written by `toCsv` reads back the same.
  4. A short row is filled with blanks. A row with extra non-blank cells is a bad line with its number.
  5. It refuses, each with its own sentence: an empty file, no rows, a repeated heading, an open quote, a semicolon-separated file, and text that is not UTF-8 ("Save the file as CSV UTF-8 and try again.").
  6. The file also exports the shared plan type: line number, code, action (`create`, `update`, `unchanged`, `error`), text.
  7. `saveAll({ create, update })` validates every row first and then writes once. One invalid row, an unknown id or a full disk leaves the store and the audit trail as they were. On success each changed record gets its own audit line.
- **Verify:** L(`cd packages/domain && npx vitest run src/csv`) + dstd + std. Then, because many web tests import `local-store`: H(e5-1, `cd apps/web && nice -n 19 npx vitest run src/data src/shell src/modules/attention src/modules/buying src/modules/handheld src/modules/making/factories src/modules/money/chart src/modules/money/journals src/modules/money/reports src/modules/reports src/modules/selling/cases src/modules/selling/reports src/modules/settings src/modules/stock src/modules/warehouse --maxWorkers=1`).
- **Deps:** none. **First tool:** lines given.

### E5.2 Style file: columns, dry run and apply (L, 3)
- **Files:** `packages/domain/src/product/style-import.ts` (new); `apps/web/src/modules/stock/styles/import-data.ts` (new).
- **AC:**
  1. `styleColumns(tree, departmentId?)` gives the columns of §3.1. With a department, only that department's fields.
  2. `styleRows(styles, columns, tree)` writes the rows. Exporting all 24 seed styles and planning that file gives 24 "No change".
  3. `planStyleImport(table, data)` returns one result per line and applies R1-R6. A bad line lists all its problems in words. An update lists each change as "MRP 2499 → 2599".
  4. An unknown heading or a missing `Code` column refuses the whole file and names the heading. A code used twice names both lines.
  5. A file with only `Code` and `MRP` changes only the MRP. Barcodes, stage lists and per-SKU values stay the same after an update.
  6. Leaving out Bone on Pace Tee gives "The file leaves out colour Bone. A file can add colours, not remove them."
  7. `applyStyleImport` runs in `serial`, plans again from current data, refuses if any line is now bad, saves through `saveAll`, then adds one history entry per changed style.
  8. When the save fails, no style changes and the user reads "Nothing was saved: this browser's storage is full."
- **Verify:** L(`cd packages/domain && npx vitest run src/product src/csv`), then L(`cd apps/web && npx vitest run src/modules/stock/styles`) + dstd + std.
- **Deps:** E5.1. **First tool:** lines given (`style-form.tsx` `submit`, `attributes.ts:154-209`, `bundle.ts:29`).

### E5.3 Import screen (M, 2)
- **Files:** `apps/web/src/shell/csv-import.tsx` (new, shared); `apps/web/src/modules/stock/styles/import-page.tsx` (new); route `app/(console)/stock/styles/import/page.tsx`.
- **AC:**
  1. `CsvImport` takes a `check` and an `apply` function. It shows a file field, the counts (new, changed, no change, to fix) and a `DataTable` of lines with bad lines first.
  2. "Apply" shows how many styles will change. It is off while any line is bad or nothing changes. A double click applies once.
  3. After apply, a toast gives the counts and the page goes to the styles list. A refusal stays on the page.
  4. Choosing another file replaces the result. The same file can be chosen again after a fix.
  5. "Download template" gives the headings only, with an optional department choice. The file starts with a byte-order mark so that Excel reads it as UTF-8.
  6. A guide table lists each column, whether it is required, and how to write it, with the allowed values for pick lists.
  7. Without `style.manage` the page shows the read-only notice. There is no raw HTML; the file field is `<Input type="file">`.
- **Verify:** L(`cd apps/web && npx vitest run src/shell/csv-import src/modules/stock/styles`) + std.
- **Deps:** E5.2. **First tool:** `packages/ui/CATALOG.md:374-419`.

### E5.4 Copy a style (S, 1)
- **Files:** `stock/styles/style-form.tsx:387-420` and its `submit`; `stock/styles/style-detail.tsx` (header actions in `Body`); route `app/(console)/stock/styles/new/page.tsx` (reads `?copy=` inside `Suspense`).
- **AC:**
  1. "Copy style" on the detail page opens the new-style form filled from that style, for `style.manage` users only.
  2. Copied: name ("Copy of Pace Tee"), department, season, colours, sizes, prices, HSN, field values and both stage lists.
  3. Not copied: code (blank, must be typed), launch date, status (active), barcodes, pictures, tech packs, per-SKU values.
  4. A retired department is left blank to be picked again. An unknown id shows "We could not find this style."
  5. Saving creates a new style, leaves the source unchanged, and writes "Added X, copied from Y" in the history.
  6. `StyleForm` takes the id as a prop, not from `useSearchParams`. Several existing tests mock `next/navigation` without that hook.
- **Verify:** L(`cd apps/web && npx vitest run src/modules/stock/styles src/modules/stock/tax src/modules/stock/images src/modules/making/tech-packs src/modules/selling/till`) + std.
- **Deps:** none.

### E5.5 Copy a transfer or a web order (M, 2)
- **Files:** `stock/transfers/transfer-form.tsx:42-60`; `stock/transfers/transfer-detail.tsx` (header actions); `selling/orders/order-form.tsx:63-84`; `selling/orders/order-detail.tsx` (header actions); route `app/(console)/selling/orders/new/page.tsx` (reads `?copy=` inside `Suspense`, passes a prop).
- **AC:**
  1. "Copy transfer" opens the new-transfer form with the same places, SKUs and **asked** quantities. It shows for `transfer.request` users, in any status.
  2. "Copy order" opens the order form with the customer's phone, address, items and ordered quantities. It shows for `order.create` users.
  3. Prices are worked out again today. Offer code, points, store credit and payment are not copied.
  4. A style no longer sold is left out, with "1 item is no longer sold and was left out."
  5. Nothing is saved, reserved or moved until the user submits. The usual checks and a new number apply.
  6. An unknown id opens an empty form with a sentence. `?sku=` still works on transfers.
- **Verify:** L(`cd apps/web && npx vitest run src/modules/stock/transfers src/modules/selling/orders src/modules/selling/shipments`) + std.
- **Deps:** none.

### E5.6 Styles list: export, saved lists, and the epic e2e (L, 3)
- **Files:** `apps/web/src/data/saved-lists.ts` (new); `apps/web/src/shell/saved-lists.tsx` (new, shared); `stock/styles/styles-list.tsx:81-278`; `apps/web/e2e/e5-csv-saved-lists.spec.ts` (new).
- **AC:**
  1. "Export N styles" downloads the filtered styles in the §3.1 format, with a byte-order mark. N is the count after chips and filters. "Import styles" links to the import page. Both need `style.manage`.
  2. "Save this list" asks for a name (1-40 characters) and keeps category, division, section, department, field, value and added columns.
  3. Choosing a saved list sets all of these. Delete removes it. A name already used by this user is refused, any case.
  4. Each user sees only their own lists. Lists survive a reload and are cleared by the demo reset.
  5. A saved value that no longer exists reads as "All".
  6. Store `saved-lists` v1: `{ userId, screen, name, filters }`, no seed.
  7. The page wrapper moves to `ListScreen`. Existing labels and the caption stay the same.
  8. **E2E:** export, change one MRP and add one style, break one line and see it refused, fix it and apply; save a list, reload and open it; copy a style; copy a transfer.
- **Verify:** L(`cd apps/web && npx vitest run src/data/saved-lists src/shell/saved-lists src/modules/stock/styles src/modules/stock/images src/modules/stock/tax`) + std. Then H(e5-e2e, `cd apps/web && pnpm build && nice -n 19 pnpm e2e e2e/e5-csv-saved-lists.spec.ts e2e/e1-product-hierarchy.spec.ts e2e/e1-product-hierarchy.edge.spec.ts e2e/e6-barcodes-images.spec.ts e2e/stock-transfers.spec.ts e2e/selling-web-order.spec.ts --workers=1`). Then the epic gate: the whole suite once.
- **Deps:** E5.2 for export; E5.3, E5.4 and E5.5 merged before the e2e.

## 5. Build order and parallel work

| Wave | Dev A | Dev B |
|---|---|---|
| 1 | E5.1 (2) | E5.4 (1), then E5.5 (2) |
| 2 | E5.2 (3) | finishes E5.5 |
| 3 | E5.3 (2) | E5.6 unit part (3), after E5.2 merges |
| 4 | free | E5.6 e2e, after E5.3 merges; then the epic gate |

Points: **A 7, B 6.** No file is in both queues. `styles-list.tsx` is edited only in E5.6, which is why the Import link sits there and not in E5.3. Two developers are enough; a third would wait on E5.2.

## 6. Shared files and other epics

| File | E5 story | Who else could touch it |
|---|---|---|
| `apps/web/src/data/local-store.ts` | E5.1 | E23 and E24, if they need a batch write. Merge E5.1 first. |
| `packages/domain/package.json` | E5.1 | Any epic that adds a domain subpath; a one-line conflict |
| `selling/orders/order-form.tsx`, `order-detail.tsx` | E5.5 | E25, E26, E29 later |
| `stock/styles/styles-list.tsx` | E5.6 | E24, if it changes saved views |

E5 does not touch `access.ts`, `nav.ts`, `masters.ts`, money posting or any seed file.

**What E24 (and E23) can reuse:**
- `readCsv` and the plan type (E5.1). E24 puts its column mapping between the reader and its own check.
- `saveAll` for all-or-nothing writes (E5.1).
- `CsvImport`, the file, dry-run and apply screen block (E5.3).
- The `saved-lists` store and the `SavedLists` control (E5.6). E24 adds a new `screen` value per list; no second store.

E5 builds no mapping, no sharing and no other screens for them. `screen` is the only field E5 does not strictly need. It is there because a later shape change would discard users' saved lists.

## 7. Proposed ADRs

- **ADR-218 One shared CSV reader; files are UTF-8 CSV, no library.** `packages/domain/src/csv.ts` reads what `toCsv` writes. `parseSettlementCsv` stays as it is. Prices with thousands separators are refused, not guessed.
- **ADR-219 The style file has one row per style, keyed by code.** Missing column = unchanged, blank cell = cleared. A file adds colours and sizes but never removes them, because SKU ids carry stock.
- **ADR-220 Imports are all or nothing through one `saveAll` write.** Every row is validated first, the data is checked again at apply, and a full disk changes nothing.
- **ADR-221 Saved lists are one store, per user and per screen.** They hold filter values only and are not shared.
- **ADR-222 Copy opens a filled form; nothing is saved until submit.** Prices, numbers, barcodes and payments are never copied. The PO "Duplicate" keeps its current behaviour of saving a draft.

## 8. Founder questions (none blocking)

| # | Question | Recommended default |
|---|---|---|
| FQ1 | Is one line per style right, with colours and sizes in one cell each, or do you want one line per SKU? | One line per style. It matches the form and keeps files short. |
| FQ2 | May a file remove a colour or size? | No. It could strand stock. Discontinue the style instead. |
| FQ3 | If one line is wrong, should the good lines still be saved? | No. All or nothing, as in the plan. |
| FQ4 | Who may import and export styles? The export shows cost prices. | Sourcing and the founder, the same people who edit styles. |
| FQ5 | Is a date like 05/06/2026 the 5th of June? | Yes, day first. The check shows the date before you apply. |
| FQ6 | Should saved lists be shared with the team? | No. Each person has their own. |
| FQ7 | Is copying a web order useful, given that the website will take real orders? | Build it, because the plan names it. It can be dropped from E5.5 at no cost to the rest. |

## 9. Risks

- **Excel changes files.** It can reformat dates, drop leading zeros and save in another encoding. The dry run shows changes before they are saved, and AC 5 of E5.1 refuses a wrong encoding. Test one real Excel round trip by hand before approval.
- **Search text is not exported or saved.** It lives inside `DataTable`. The button's count makes the real number clear.
- **The style form has gaps the import closes only for files.** The form lets a user change a code, remove a colour, or cut an MRP below a bundle's price. `planSale` has no bundle price check at the till either (`packages/domain/src/sales/pos-sale.ts:135-148`). Recommended as a separate follow-up, not part of E5.
- **Other writers do not use the queue.** A style saved in a second tab at the same moment could be overwritten. This is already true of every store in the demo.
- **Storage is about 5 MB in most browsers** and pictures use most of it. A full disk stops the import cleanly (R7).
- **E5.1's web run is long**, because about 40 test folders import `local-store`. It takes the heavy slot once.

## 10. Not verified

- No tests, builds or Excel files were run for this plan. The Excel behaviour above is general knowledge, not tested here.
- ENZI-ERP-V1 and other ERPs were not checked for their import screens. The research rule asks for that before the build.
- `graphify` failed to start and the code graph was not used. Callers were found with text search, so an unusual import path could be missed.
- E24's plan was not available. Section 6 is based on its row in the initiative.

## 11. Cross-plan rulings (orchestrator, 2026-12-23)
- E5.1 is built and merged first in the batch. E23.2 uses its `readCsv`; E24 builds no reader and no saved-view store.
- Before E5.2 is briefed, check the import screens of ENZI-ERP-V1 and one or two other ERPs (standing research rule; not done for this plan).
