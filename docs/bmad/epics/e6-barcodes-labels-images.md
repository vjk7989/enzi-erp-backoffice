# Epic E6: GS1 barcodes, labels and item images (GTIN-13 per SKU, EAN-13 on SKU labels, scan by barcode, one picture per style colour)

Status: inception done (2026-12-19). **Awaiting founder approval.** Planner: lean-planner (Opus), acting as BMAD product owner and analyst. Track I, fourth epic in the track table (`docs/tracks/track-I-inventory.md:15`). ADR range for this epic: **190-199** (orchestrator's allocation).
Initiative row: `docs/bmad/initiative-back-office.md:63` (size **M** = 4-6 stories, depends on E1). This plan has **5 stories and 11 points**, so it stays inside M. It stays inside M because GS1-128 carton labels, several barcodes per SKU, a barcode print log and pictures for materials are cut (§2.4, FQ2, FQ3, FQ6, FQ10).
Founder answers that apply:
- Own website and own stores only (`initiative-back-office.md` §5). Nothing leaves for another retailer or a marketplace, so an in-store GS1 number range works for the demo (FQ1).
- Q7: no new library. E6 draws EAN-13 with its own SVG encoder (ADR-062, `architecture-record-document.md:344-345`). It adds no dependency and no `@enzi/ui` component.
- ADR-075 is binding. Screens come first: a prefix field, a bulk-assign button, a barcode line per SKU, a pictures card and a barcode on the label. The only domain rules are the ones scanning needs to be right: the GTIN-13 check digit, the prefix length and digits, one barcode per SKU that no other SKU has, and a scan that finds exactly one SKU by GTIN or by SKU code.

## 0. Inputs and what they say

| Source | Finding used here |
|---|---|
| Plan rows S6C.6 and S6C.10 (`docs/plan.md:994,998`) | S6C.6: "GS1 company prefix setting; each SKU gets a GTIN-13 with correct check digit (bulk assign for those without); labels draw an EAN-13 barcode as SVG; scan fields accept the GTIN as well as the SKU code; GS1-128 lot/expiry on carton labels for batch items." S6C.10: "One image per style and per colour (uploaded, resized in the browser, size-capped, kept in local storage; seed uses files under public/); shown in item lists, the till, labels preview and pick lists." The GS1-128 part relies on batch and expiry, and E4 ruled both N/R (ADR-135). So it is cut (ruling c, FQ2). |
| Gap matrix (`docs/benchmark/census/ginesys/gap-matrix.md:70,74,76,226`) | P6 "OEM barcode + Generate GS1 code" PLANNED. P10 "Item image + department image convention" PLANNED. P12 "Print Barcode Label" PARTIAL (text codes). E6 row: "GTIN-13 per SKU; EAN-13 SVG labels; GS1-128 carton labels; image per style/colour in lists, till, labels". |
| Warehouse census (`docs/benchmark/census/warehouse.md:255,257,394,396`) | L-06 "Barcode print log" is missing. L-08 "Several barcodes / aliases per SKU" is missing: "One code per SKU". Both stay missing (FQ3, FQ10). |
| Ginesys (`docs/benchmark/census/ginesys/notes-video1.md:114-115`; `notes-video2-part1.md:76`) | The item form has "OEM Barcode", a "Generate GS1 Code" button and an image box ("No image available"). The item list has Item Code and Barcode columns. Documents offer "Select Item / Scan Item / Import Barcode". We take: a GS1 code is generated, not typed; the barcode shows beside the code; scanning finds the item. We do not take the typed OEM barcode (FQ3) or barcode import. |
| UX flows (`docs/bmad/ux-flows.md:132`) | Flow (f), "System alone": "a GTIN-13 per SKU, labels ready to print, image slots per colour". So pictures go per colour, and the GTIN is given by the system. |
| ADRs | ADR-062 (`architecture-record-document.md:340-345`): EAN-13 is drawn as SVG by our own encoder, and images are resized in the browser and size-capped in local storage. ADR-035 (`:197-200`): labels are print-styled pages, the scan field is a keyboard wedge, and carton codes are `<transfer>-C<n>`. E1 doc (`e1-product-hierarchy.md:70`) and E4 doc (`e4-fabric-rolls.md:139`) leave OEM barcodes, labels, images and roll labels to E6. |
| ENZI-ERP-V1, products API (`apps/api/src/a1/products.controller.ts:4,128-131,691-710,760`) | FR-A1-09 AC 2: "Assign a GTIN-13/14 to a SKU (GS1 check digit); a GTIN on another SKU is 422 gtin_duplicate; replacing one needs a reason" (RULE-X0-32). A discontinued SKU "is given no GTIN". We take: check digit, one SKU per GTIN, and no GTIN for discontinued styles. We do not take replacing a GTIN with a reason (FQ9), or GTIN-14. |
| ENZI-ERP-V1, scan resolver (`packages/core/src/labels/registry.ts:40-46,159-169`; `packages/core/src/labels/codec.ts:18-24`) | RULE-X0-64 / DEC-152 (e): a scanned GTIN resolves to the SKUs that hold it, and "two is an ambiguity". A GTIN with a wrong check digit is unrecognised. We take: a scan must find **exactly one** SKU, and a bad check digit finds nothing. We do not take the ENZI1 payload, the MOD 37,36 check character, AIM identifiers or GS1 element strings. |
| ENZI-ERP-V1, label rendering (`packages/core/src/masters/label-render.ts:1-15`; `apps/web/src/lib/labels.ts:1-20`) | V1 drew QR and GS1-128 (ZPL or PDF) through the `qrcode-generator` library, from templates (FR-A1-29, RULE-A1-38). We take only "the item label prints the SKU code, size and GTIN". No templates, ZPL, QR or library (Q7). |
| ENZI-ERP-V1, BRDs (`docs/requirements/C2-warehouse-operations/brd.md:34,41`; `docs/requirements/D3-store-pos/brd.md:30`) | BR-C2-04: picking is checked by scan, and a wrong item moves nothing. BR-C2-11: every garment carries a barcode the platform can print or read. BR-D3-01: a sale is recorded by scanning the label. The SKU + batch part is N/R (ADR-135). E6 makes the existing scan checks accept the printed barcode. |
| GS1 facts (orchestrator research) | GTIN-13 = company prefix (7-10 digits, including the 3-digit country prefix) + item reference + check digit, with prefix + item reference = 12 digits. Check digit: from the right, weights 3, 1, 3, 1…; check = (10 − sum mod 10) mod 10. Prefixes 20-29 are restricted circulation numbers, valid only inside the company's own stores. India's prefix is 890, and a real one needs paid GS1 India membership. EAN-13 = 95 modules plus quiet zones of 11 (left) and 7 (right). X = 0.33 mm at 100 %, and 80 % is the minimum. |

**Orchestrator rulings (decisions; the orchestrator confirms):**
- **(a) GTINs live on the style, keyed by SKU id.** SKUs are derived, not stored (`skusOf`, `packages/domain/src/product/style.ts:67-78`). So a style gains `gtins?: Record<skuId, string>`, the same shape as the existing `skuAttributes` (`style.ts:48-49`). `skusOf` copies the GTIN onto each `Sku` as an optional `gtin`, and only when one exists. So the output for every GTIN-free style, including all 24 seeded styles, is unchanged. No store version bump. The only test that writes `enzi:v1:styles` directly is `reports/scheduled-reports.edge.test.tsx`, and it is not affected.
- **(b) The prefix is a field of the India company** (`CompanySchema`, `packages/domain/src/masters.ts:21-30`). A GTIN belongs to the brand, and only the India company can join GS1 India. So the field shows on the India card only, as GSTINs do (`company-page.tsx:51-58`). Demo seed: `co-in.gs1Prefix = "2000000"`, which is in the in-store range (FQ1).
- **(c) GS1-128 is cut.** No item has a lot or expiry since E4 (ADR-135). Carton codes stay text (`TR-…-C<n>`). Roll labels with AI(10) dye lot would be a later epic (FQ2).
- **(d) One shared scan lookup.** `findSkuByScan` in `packages/domain/src/warehouse/scan.ts`, next to `classify`, which now uses it. Every SKU scan field calls it instead of its inline `find`. Materials (fabric, trims, packaging, and the "service" kind track B adds) get no barcode. They keep their code match in receive-goods.
- **(e) Pictures are a separate local store, per style colour.** Store `enzi:v1:item-images` (v1), one record per (style, colour), with no style default (YAGNI, FQ4). It is kept apart from `styles`, so a full browser storage can only refuse a picture, never a style edit. It is left out of the audit trail, so data URLs are not copied into it. Seed: 4 SVG drawings under `apps/web/public/images/styles/`.
- **(f) Cross-area edits (tell the owners in their inboxes). Main is changing nothing in stock or catalog now.**
  - Selling (main): `selling/till/till-page.tsx:166-172,193-230`, `selling/till/return-dialog.tsx:74-78`, `selling/customer-returns/return-detail.tsx:77-81`. Each is a one-line lookup swap, plus a picture on the till.
  - Handheld: `handheld/receive-goods/receive-goods.tsx:104-118`, `handheld/count/count.tsx:79-91`, `handheld/pick/pick.tsx:165-177,216`, `handheld/putaway/putaway.tsx:43-56`, `handheld/receive/receive.tsx:61-73`. Lookup swaps, plus a picture on the pick row.
  - Warehouse labels: `warehouse/labels/label-sheet.tsx:41-90`, `warehouse/labels/labels-page.tsx:60`. Warehouse picks (`warehouse/order-picks/*`, transfer batches) are **not** touched (§2.4).
  - `packages/domain/src/masters.ts`: one optional field on `CompanySchema` (`:21-30`). Track B's E14 also edits this file (`MATERIAL_KINDS`, `:171`). The lines do not overlap, so whoever merges second rebases.
  - Settings: `settings/company-page.tsx` and `data/seed/companies.json`.
  - Shared web data: `src/data/local-store.ts:30` (one name added to `NOT_AUDITED`).
  - `shell/nav.ts`: **not touched**. E6 adds no page.
  - Later epics: E5's "copy a style" must not copy `gtins` (a copied style has new SKU ids, so the GTINs would be orphaned, never duplicated, but they would still be wasted). E29 (website) can read `item-images`.

## 1. Current code (what exists; do not build twice)

| What | Where | Note |
|---|---|---|
| Style and SKU | `packages/domain/src/product/style.ts:22-56` (`StyleFieldsSchema`; `skuAttributes` `:48-49`), `:58-64` (`Sku` type), `:67-78` (`skusOf`: id `sku-{style}-{colour}-{size}` lower case, code `ENZ-{season}-{style}-{colour}-{size}` upper case), `:81-87` (`parseSkuId`) | No barcode, GTIN or image field. Seed `data/seed/stock/styles.json`: 24 styles, 53 style colours. 23 active styles have 228 SKUs. `sty-classic-tee` (10 SKUs) is discontinued. |
| Styles store and hooks | `apps/web/src/modules/stock/styles/data.ts:12-18` (`styleRepo` v1, `enzi:v1:styles`), `:24-28` (`useSkus`), `:30-34` (`skuLabel`) | `useSkus` derives through `skusOf`, so a GTIN on the style reaches every SKU consumer for free. |
| Style edits keep unknown keys | `apps/web/src/data/local-store.ts:199-207` (`update` = `{...row, ...patch}`); `style-form.tsx:122-170` sends form fields only | A style edit keeps `gtins`, just as it keeps `skuAttributes`. Changing a style or colour code orphans its GTINs. They stay reserved (§2.1 R3). |
| Scan helpers | `packages/domain/src/warehouse/scan.ts:3-15` (`classify`: carton, shipment, SKU by code or id, bin), `:26-33` (`applyScan` matches `skuCode`) | No GTIN. Every screen repeats its own `find`. |
| SKU scan fields | Till `till-page.tsx:166-172` (`addByCode`; input `till-code` `:201-202`). Till return `return-dialog.tsx:74-78`. Customer-return exchange `return-detail.tsx:77-81`. Handheld receive-goods `receive-goods.tsx:104-118` (then the material code match). Count `count.tsx:79-91` (with a `!` that would crash on a GTIN). Pick `pick.tsx:165-177`. Putaway `putaway.tsx:43-50` (item) and `:54-56` (item scanned during the bin step). Receive `receive.tsx:61-73` (`classify`, then `applyScan`). | Warehouse putaway scans bins only. Manifests scan shipment numbers. Warehouse picks, arrivals and labels have no SKU scan. `ScanField` comes from `@enzi/ui`. |
| Labels | `apps/web/src/modules/warehouse/labels/label-sheet.tsx:41-51` (SKU labels: code, name, size, colour × copies, `MAX_COPIES` 50 `:14`), `:72-90` (sheet; note "Barcode type to be chosen (6.4)." `:75`), `labels-page.tsx:60` (same words in the subtitle) | Text boxes only. No barcode or QR library anywhere. Print uses Tailwind `print:` utilities. |
| Company | `packages/domain/src/masters.ts:21-30` (`CompanySchema`); store `companies` v1 (`modules/buying/masters.ts:23-25`); seed `data/seed/companies.json` (`co-sg`, `co-in`); page `modules/settings/company-page.tsx` (edit dialog fields `:100-111`, permission `money.post` `:17`) | The India dialog has 4 text boxes, and a test pins that (§7). |
| Local storage | `local-store.ts:142-146` (`save()`: `setItem` with **no** try/catch, so a full store throws and nothing is written), `:30` (`NOT_AUDITED`), `:65-89` (`audit` catches its own full-store error) | A picture save must catch the throw itself. |
| File input precedent | `modules/buying/attachments.tsx:7-13` (`readAsDataUrl`), `:45-50` (catch → toast "That did not save. Try again.") | Copy the pattern, not the file. |
| Base path | `apps/web/next.config.ts:9-10` (`NEXT_PUBLIC_BASE_PATH`; static export with `images.unoptimized`), `shell/links.ts:73` (reads it) | No `apps/web/public` folder yet. A plain `<img src="/images/…">` needs the base path in front on Pages. |
| Image places | Styles list `stock/styles/styles-list.tsx:122-131` (Style cell, a link); style detail `style-detail.tsx:54-85` (colour × size grid, `Swatch`); till `till-page.tsx:222-230` (colour chips, sizes); label sheet; handheld pick `pick.tsx:216` (row name) | There are no images anywhere today. |
| Permissions | `style.manage` (founder, sourcing; `packages/domain/src/access-stock.test.ts:5`), `canManageStyles` (`stock/styles/access.ts:5`); `money.post` (finance, founder) for company edits | E6 adds no permission. |
| UI parts | `@enzi/ui`: `Card`, `Field`/`FieldHint`, `Input`, `Button`, `Swatch`, `DataTable`, `EmptyState`, `toast`, `ScanField` | E6 adds no ui component. The SVG barcode and the picture `<img>` are drawn in the app, because no ui part exists for them (R6 exception, ADR-193). |

## 2. Epic spec

### 2.1 Rules (exact sentences)

Input is trimmed before every check. `*Problem` functions return the **first** failing sentence, or `null`. Counts print with `toLocaleString("en-IN")`.

- **R1 GTIN-13 check digit** (`gtinCheckDigit(body12)`, `isGtin13(s)` in `product/gtin.ts`).
  - Weights run from the right of the 12 digits: 3, 1, 3, 1… Check = (10 − sum mod 10) mod 10.
  - `isGtin13` is true only for exactly 13 digits whose last digit is the check of the first 12.
  - Worked examples: `890123456789` → 0 → `8901234567890`. `200000000001` → 5 → `2000000000015`. `400638133393` → 1 → `4006381333931`.
  - `StyleFieldsSchema.gtins` refuses any value that fails `isGtin13`, with **"Use a 13-digit GTIN with the right check digit."**
- **R2 GS1 prefix** (`gs1PrefixProblem(prefix)`, `isInStorePrefix(prefix)`).
  - Blank is allowed: it means "no prefix" and the field is removed.
  - Anything other than digits: **"Use digits only for the GS1 prefix."**
  - Fewer than 7 or more than 10 digits: **"Use 7 to 10 digits for the GS1 prefix."**
  - `isInStorePrefix` is true when the prefix starts with `2` (GS1 range 20-29). The company card and dialog then show **"In-store only: numbers starting with 20-29 work in your own stores and website, not at other retailers or marketplaces."**
  - `CompanySchema.gs1Prefix = z.string().regex(/^\d{7,10}$/).optional()`.
  - Changing the prefix never changes a GTIN already given. The dialog hint reads **"Barcodes already given keep their number."**
- **R3 Bulk assign** (`assignGtins(styles, prefix)` → `{ok: true, styles: Style[] /* changed only */, count}` or `{ok: false, error}`).
  - Only SKUs of **active** styles that have no GTIN get one. Discontinued styles get none (V1 products API `:760`).
  - Order: styles by `code` (plain code-unit order), then `skusOf` order (colours as on the style, sizes XS→XXL).
  - Item reference length n = 12 − prefix length. Used references = every GTIN in **every** style's `gtins`, orphaned keys included, that starts with the prefix. The next reference = the highest used + 1, starting at 1, left-padded to n digits. A GTIN is never given twice and never reused.
  - Capacity = 10ⁿ − 1. If too few references are left: **"The GS1 prefix 2000000001 has room for 99 barcodes: 0 are used and 228 SKUs need one. Use a shorter prefix."** The sentence is `"The GS1 prefix <p> has room for <cap> barcodes: <used> are used and <need> SKUs need one. Use a shorter prefix."`
  - No prefix: **"Set a GS1 prefix on the ENZI India company first."** Nothing to do: **"Every SKU of an active style has a barcode."**
  - Uniqueness: the output never holds a GTIN that any style (input or output) already holds. Across all styles, every GTIN maps to exactly one SKU id.
  - Toast: **"228 SKUs got a barcode."** ("1 SKU got a barcode." when n = 1).
  - Worked example (seed, prefix `2000000`): 228 SKUs get `2000000000015` (ENZ-SS27-ARCH-CAP-CHARCOAL-M) through `2000000002286` (ENZ-SS27-WARM-UP-ZIP-BONE-XL, the 228th). ENZ-SS27-PACE-TEE-EMBER-S is the 116th and gets `2000000001166`. Classic tee gets none. A second run gives the "Every SKU…" sentence. A new active style added afterwards starts at `2000000002293`.
- **R4 Scan lookup** (`findSkuByScan(code, skus)` in `warehouse/scan.ts`; `skus: readonly {id, code, gtin?}[]`, generic, returns the same element type).
  - Trimmed code. A SKU matches when its code or id equals the code case-insensitively, or its `gtin` equals the code exactly.
  - Exactly one match → that SKU. None, or two or more → `undefined`. Blank → `undefined`.
  - A 13-digit code with a wrong check digit matches nothing (no SKU holds it).
  - `classify` returns `"sku"` exactly when `findSkuByScan` finds one. The carton and shipment patterns are still checked first.
  - Every screen keeps its own refusal sentence as it is today: till and returns **"No item with the code 2000000001167"**, count "Unknown code", pick "Wrong item", putaway "Nothing of this item waits for a bin", receive-goods "Not on this order".
  - `receive.tsx` passes `findSkuByScan(code, skus)?.code ?? code` to `applyScan`, so a scanned GTIN counts against its SKU row. Cartons are unchanged.
  - Worked example: after R3, at the Bandra till, entering `2000000001166` adds "Pace Tee · Ember · S", exactly as `ENZ-SS27-PACE-TEE-EMBER-S` and `sku-pace-tee-ember-s` do. `2000000001167` gives "No item with the code 2000000001167".
- **R5 EAN-13 drawing** (`ean13Modules(gtin)` → a string of 95 `"1"`/`"0"`, or `null` when `!isGtin13`).
  - Layout: `101`, then 6 left digits in L/G by the first digit's parity table (0 LLLLLL, 1 LLGLGG, 2 LLGGLG, 3 LLGGGL, 4 LGLLGG, 5 LGGLLG, 6 LGGGLL, 7 LGLGLG, 8 LGLGGL, 9 LGGLGL), then `01010`, then 6 right digits in R, then `101`. R = the complement of L, and G = R reversed.
  - Worked example: `4006381333931` → `10100011010100111010111101111010001001011001101010100001010000101000010111010010000101100110101`. `2000000000015` → `10100011010001101010011101001110001101010011101010111001011100101110010111001011001101001110101`.
  - The label draws it as an SVG 113 modules wide (11 + 95 + 7 quiet zones) at X = 0.33 mm (37.3 mm wide), with bars 22.9 mm high. Under the bars, the 13 digits print in mono text. `role="img"`, `aria-label="Barcode 2000000001166"`.
  - A SKU label without a GTIN prints as today, plus the line **"No barcode yet"**.
- **R6 Pictures** (web, `stock/images/data.ts`; not a money, stock or tax rule, so no domain code).
  - One picture per (style, colour). Record id `img-<styleId>-<colourCode>`.
  - Accepted types: JPEG, PNG and WebP. Others: **"Choose a JPEG, PNG or WebP picture."**
  - A file over 10 MB: **"Choose a picture under 10 MB."**
  - The browser resizes it to at most 480 px on the long edge (JPEG, quality 0.8) with canvas. A result over 120 KB (data URL length): **"This picture is still over 120 KB after resizing. Choose a simpler one."**
  - A full browser storage (the save throws): **"The browser's storage is full, so the picture was not saved. Remove another picture first."** Nothing is written.
  - Toasts: **"Picture saved for Ember."**, **"Picture removed for Ember."**
  - Only `style.manage` may add, replace or remove pictures. Everyone who can see a screen sees its pictures.
  - The style's picture in lists = the first colour (style order) that has one. A colour without one shows its swatch as a square (`aria-hidden`).
  - Paths that start with `/` get `NEXT_PUBLIC_BASE_PATH` in front. Data URLs are used as they are.
- **R7 Permission.** The prefix follows company edits (`money.post`). Bulk assign needs `style.manage`, and the button is hidden without it. E6 adds no permission.
- **R8 Save behaviour** (as in E2 R10). Save buttons are never disabled. Refusals appear under the field, and nothing is written.

### 2.2 Constraints
- Existing schemas gain optional fields only: `Style.gtins`, `Sku.gtin`, `Company.gs1Prefix`. No store version bumps.
- `skusOf` output is unchanged for a style without `gtins` (no `gtin` key at all).
- `classify` keeps its signature. Its `skus` type widens to `{id, code, gtin?}`.
- `style.ts` imports `isGtin13` from `gtin.ts`. `gtin.ts` imports `Style` as a type only, so there is no import cycle.
- No dependency, no `@enzi/ui` component, no permission, no nav entry, no new page. One seed field (`co-in.gs1Prefix`), one new store with 4 seed rows, and 4 static SVG files.
- E6 writes no dates. If one is ever needed, use `localToday()` from `@enzi/domain/dates`, never `toISOString().slice(0,10)`. No real personal names in fixtures or seeds.
- Developers never edit `*.edge.test.*`.

### 2.3 Done when
1. All 5 stories are `[x]` with their commits.
2. The epic gate is green. E6 touches shared domain code (`style.ts`, `scan.ts`, `masters.ts`) and a seed, so the **whole suite** (all 6 web chunks, domain, lint, typecheck, build) runs once (ADR-075 addenda 1 and 3).
3. The E6.4 e2e spec passes, and Pages is republished (seed pictures load under `/enzi-erp-backoffice`).
4. The founder approves.

### 2.4 Out of scope (YAGNI)
- GS1-128 carton or roll labels, AI(00)/(10)/(17), SSCC (FQ2).
- Several barcodes per SKU, typed OEM or supplier barcodes, barcode import (FQ3, L-08).
- Editing or replacing a GTIN, with or without a reason (V1 RULE-X0-32; FQ9). GTIN-14, UPC-12 and EAN-8.
- GTINs for discontinued styles (FQ8). Barcodes for materials: fabric, trims, packaging, services (FQ6).
- A barcode print log (L-06; FQ10). Label templates, label sizes other than the current sheet, thermal or ZPL printing, QR codes (FQ7).
- A style-level default picture, several pictures per colour, a picture gallery, department picture conventions (Ginesys) (FQ4).
- Pictures on warehouse order picks, transfer batches, sale views, receipts or the SKU detail. The GTIN on the SKU detail or the stock-levels search.
- Bin and carton barcodes (they stay large text codes, ADR-035).

### 2.5 Demo defaults (labelled; the founder can change them)
| # | Question | Demo default |
|---|---|---|
| D1 | GS1 prefix | `2000000` on ENZI India: the in-store range, shown with the in-store note. |
| D2 | GS1-128 carton labels | Not built. |
| D3 | Barcodes per SKU | One, given by the system. |
| D4 | Pictures | One per style colour; no style default. |
| D5 | Picture size | ≤ 480 px long edge, ≤ 120 KB stored, ≤ 10 MB upload. |
| D6 | Barcodes on materials | None. |
| D7 | Label sheet | The current A4 grid (2-3 across), EAN-13 at 100 % (37.3 mm). |
| D8 | Discontinued styles | No new barcodes. |
| D9 | Changing a barcode | Not offered; a given GTIN is permanent. |
| D10 | Print log | None. |

## 3. Data

### 3.1 Domain
- `packages/domain/src/product/gtin.ts` (new):
  - `gtinCheckDigit(body12: string): number`
  - `isGtin13(s: string): boolean` (R1)
  - `gs1PrefixProblem(prefix: string): string | null`, `isInStorePrefix(prefix: string): boolean` (R2)
  - `assignGtins(styles: readonly Style[], prefix: string | undefined)` (R3)
  - `ean13Modules(gtin: string): string | null` (R5)
- `packages/domain/src/product/style.ts`:
  - `:22-56` `gtins: z.record(z.string(), z.string().refine(isGtin13, "Use a 13-digit GTIN with the right check digit.")).optional()`
  - `:58-64` `Sku.gtin?: string`
  - `:67-78` `skusOf` adds `...(style.gtins?.[id] ? { gtin: style.gtins[id] } : {})`
- `packages/domain/src/warehouse/scan.ts:3-15`: `findSkuByScan` (R4); `classify` uses it.
- `packages/domain/src/masters.ts:21-30`: `gs1Prefix: z.string().regex(/^\d{7,10}$/).optional()`.

### 3.2 localStorage keys and seeds
| Key | Status | Seed |
|---|---|---|
| `enzi:v1:styles` (existing, v1) | unchanged version; styles may carry `gtins` | unchanged (no GTINs seeded; the demo assigns them in one click) |
| `enzi:v1:companies` (existing, v1) | unchanged version; may carry `gs1Prefix` | `co-in.gs1Prefix = "2000000"` |
| `enzi:v1:item-images` (new, v1, not audited) | `{id, createdAt, updatedAt, styleId, colourCode, src}`; `src` starts with `/images/` or `data:image/` | 4 rows, inline in `images/data.ts`: `sty-pace-tee`/ember, `sty-shift-hoodie`/bone, `sty-flex-jogger`/sage, `sty-arch-cap`/charcoal |

Seed pictures: `apps/web/public/images/styles/{pace-tee-ember,shift-hoodie-bone,flex-jogger-sage,arch-cap-charcoal}.svg`. These are flat drawn garment shapes in the colour, each under 4 KB.
- **Why 4:** one per category (tops, layers, bottoms, accessories) shows the picture and the swatch fallback side by side in every list.
- It adds under 16 KB to the repo and **nothing** to localStorage (seed rows hold a path, not data).
- We hold no real product photos, and real data stays out of fixtures (R10).

GTINs are not seeded. Seeding 228 GTINs would rewrite `styles.json`, which many tests pin. The bulk assign takes one click and is the demo step.

### 3.3 Web data
- `apps/web/src/modules/stock/images/data.ts` (new):
  - `imageRepo`, `imagesHooks`
  - `pictureProblem(file)` (type, 10 MB)
  - `resizePicture(file): Promise<string>` (canvas; exported so tests can mock it, because jsdom has no canvas)
  - `useSavePicture()` / `useRemovePicture()`: return a sentence or `null`, and catch the throw (R6)
  - `pictureFor(images, styleId, colourCode)`, `stylePicture(images, style)`
- `apps/web/src/modules/stock/images/item-image.tsx` (new): `ItemImage({ src?, swatch, alt, size: "sm" | "md" })`. sm = 32 px, md = 96 px. Adds the base path. Falls back to the swatch square.
- `apps/web/src/modules/stock/styles/data.ts`: `useAssignBarcodes()`. It reads all styles and the India company, runs `assignGtins`, then calls `styleRepo.update(id, { gtins })` for each changed style (the `stock/tax/bulk.ts:16` pattern). It returns the toast sentence or the refusal.
- `apps/web/src/data/local-store.ts:30`: `NOT_AUDITED` gains `"item-images"`.

### 3.4 Migration
None. Every new field is optional. A browser whose `companies` were saved before E6 has no prefix: bulk assign shows the R3 "Set a GS1 prefix…" sentence, and "Reset demo" brings back the seed.

## 4. Screens

### 4.1 Company page (`settings/company-page.tsx`)
- India card: a new fact "GS1 prefix" (value, or "Not set"). With an in-store prefix, the R2 in-store note shows under it.
- India edit dialog: a new `Field` "GS1 prefix" `co-gs1` with the hint "Barcodes already given keep their number." The R2 refusals show under it.
- India card, with `style.manage` and a prefix: Button **"Give barcodes to 228 SKUs"** (the live count of SKUs of active styles without a GTIN; "1 SKU" when n = 1). When the count is 0, the text **"Every SKU of an active style has a barcode."** shows instead. R3 refusals show beside it.
- The Singapore card is unchanged.

### 4.2 Style detail (`stock/styles/style-detail.tsx`)
- In the colour × size grid (`:73-83`), each cell gains a mono line with the GTIN, or "No barcode", under the SKU code.
- A new `Card` titled **"Pictures"**. One row per colour:
  - `ItemImage` md
  - the colour name
  - with `style.manage`: a file input labelled **"Picture for Ember"** (accept `image/jpeg,image/png,image/webp`) and, when a picture exists, a button **"Remove the Ember picture"**
  - without a picture: "No picture"
  - R6 refusals show under the row.

### 4.3 Styles list (`stock/styles/styles-list.tsx:122-131`)
- The Style cell shows `ItemImage` sm (alt "Pace Tee", from `stylePicture`) **before and outside** the link. So the link's accessible name and the column headers do not change.

### 4.4 Label sheet (`warehouse/labels/label-sheet.tsx`, `labels-page.tsx`)
- SKU labels: the EAN-13 SVG (R5) under the code, or "No barcode yet". On screen, `ItemImage` sm of the colour shows in a `print:hidden` span.
- Bin and carton labels are unchanged.
- The note at `:75` and the subtitle at `labels-page.tsx:60` read **"SKU labels carry an EAN-13 barcode. Bins and cartons print their code as text."** (the subtitle starts with "Print labels for SKUs, bins and cartons.").

### 4.5 Till (`selling/till/till-page.tsx`)
- `addByCode` uses `findSkuByScan`. Label "SKU code", hint, id and sentences are unchanged.
- With a style and colour chosen, `ItemImage` md of that colour shows above the size buttons (`:222-225`).
- The return dialog and customer-return exchange use `findSkuByScan`, and their texts are unchanged.

### 4.6 Handheld
- receive-goods, count, pick, putaway and receive use `findSkuByScan` (R4), and their texts are unchanged.
- Pick: `ItemImage` md of the row's colour shows beside the row name (`pick.tsx:216`).

## 5. Draft ADRs (the orchestrator appends them)
- **ADR-190: One GTIN-13 per SKU, given by the system from the India company's GS1 prefix; the demo uses the in-store range (E6, 2026-12-19).**
  - The prefix is `Company.gs1Prefix` (7-10 digits) on ENZI India. Demo value `2000000` (range 20-29, own stores only), shown with a note.
  - GTINs live on the style as `gtins[skuId]`, the same shape as `skuAttributes`. `skusOf` copies them onto each SKU. No store version bump.
  - Bulk assign gives the next free item reference to SKUs of active styles. A GTIN is never reused, edited or given twice (V1 FR-A1-09, gtin_duplicate). Replacing one with a reason (RULE-X0-32) is not built.
  - The founder confirms the prefix (FQ1).
- **ADR-191: One shared scan lookup; a scan finds exactly one SKU by GTIN, code or id (E6, 2026-12-19).**
  - `findSkuByScan` in `warehouse/scan.ts`. `classify` uses it, and every SKU scan field (till, returns, handheld) calls it instead of its own `find`.
  - Zero or several matches find nothing (V1 RULE-X0-64 ambiguity).
  - Materials have no barcode and keep their code match.
- **ADR-192: EAN-13 drawn by our own SVG encoder on SKU labels; GS1-128 is not built (E6, 2026-12-19).**
  - Narrows ADR-062. The 95-module encoder is a pure domain function. The label draws it at 100 % (X 0.33 mm) with quiet zones.
  - Bins and cartons keep text codes (ADR-035).
  - GS1-128 waits for a real need. Since ADR-135 no item has a lot or expiry (FQ2).
- **ADR-193: Item pictures are one per style colour, resized in the browser, in their own unaudited local store (E6, 2026-12-19).**
  - Store `enzi:v1:item-images`: ≤ 480 px, ≤ 120 KB, JPEG/PNG/WebP.
  - A full storage refuses with a sentence. The style store never holds picture data.
  - Seed: 4 SVG drawings under `apps/web/public/images/styles/`, shown with the base path.
  - `<img>` and the barcode `<svg>` are drawn in the app; no `@enzi/ui` component (R6 exception: no ui part exists, and one caller each).

## 6. Stories (build order)

"+ std" = `pnpm --filter web lint && pnpm turbo run typecheck --concurrency=1`. "+ dstd" = `pnpm --filter @enzi/domain lint && pnpm turbo run typecheck --concurrency=1`.
"L(…)" = one foreground light run: `source /g/enzi-locks-take.sh; nice -n 19 <cmd> --maxWorkers=1; rc=$?; rmdir /g/enzi-locks/light-$SLOT; exit $rc`.
"H(name, …)" = one foreground heavy run: `source /g/enzi-heavy-take.sh <name>; <cmd>; rc=$?; source /g/enzi-heavy-release.sh; exit $rc`.
Thin route files, static assets and the developer's own `*.test.*` files do not count toward the 5-file limit. Each story runs on the rebased branch right before its merge (ADR-075 addendum 2). Edge tests: about 10-20 per story, aimed at R1-R6.

### E6.1 Domain: GTIN check digit, prefix, bulk assign, EAN-13 modules, scan lookup (M)
- **Files:**
  - `packages/domain/src/product/gtin.ts` (new)
  - `packages/domain/src/product/style.ts:22-56,58-64,67-78`
  - `packages/domain/src/warehouse/scan.ts:3-15`
  - `packages/domain/src/masters.ts:21-30`
  - own test `packages/domain/src/product/gtin.test.ts`.
- **AC:**
  1. The §3.1 exports exist. The R1 worked examples hold. `isGtin13` is false for 12 or 14 digits, letters, and a wrong check digit.
  2. `gs1PrefixProblem` gives the R2 sentences in order and `null` for blank and for 7- and 10-digit prefixes. `isInStorePrefix("2000000")` is true and `isInStorePrefix("8901234")` is false.
  3. `assignGtins` on the seed with `2000000` follows the R3 worked example: 228 SKUs, first and last GTIN, Pace Tee Ember S = `2000000001166`, classic tee none. A second run gives the "Every SKU…" sentence. A 10-digit prefix gives the capacity sentence. An orphaned GTIN `2000000009993` in one style makes the next reference 1000. No output GTIN repeats across all styles.
  4. `ean13Modules` gives the two R5 strings (95 characters) and `null` for an invalid GTIN.
  5. `findSkuByScan` matches by code, id (any case, trimmed) and GTIN. Blank, unknown, a wrong check digit and two SKUs sharing a GTIN give `undefined`. `classify` returns `"sku"` for a GTIN and still `"carton"`/`"shipment"` first.
  6. `skusOf` output for every seeded style is deep-equal to before (no `gtin` key). A style with `gtins` gives `gtin` on those SKUs. `StyleSchema` refuses a bad GTIN with the R1 sentence. `CompanySchema` accepts `co-in` with `gs1Prefix`.
  7. Every existing domain test passes unchanged.
- **Verify:** L(`cd packages/domain && npx vitest run`) (whole domain suite, addendum 3), then L(`cd apps/web && npx vitest run src/modules/stock/styles src/modules/handheld src/modules/selling/till src/modules/selling/customer-returns src/modules/warehouse/labels src/modules/settings src/data/seed`) + dstd + std
- **Deps:** none. **First tool:** lines given.

### E6.2 Item pictures: store, upload on the style detail, thumbnails in the styles list, seed drawings (M)
- **Files:**
  - `apps/web/src/modules/stock/images/data.ts` (new)
  - `apps/web/src/modules/stock/images/item-image.tsx` (new)
  - `apps/web/src/data/local-store.ts:30`
  - `apps/web/src/modules/stock/styles/style-detail.tsx:86-180` (the Pictures card only)
  - `apps/web/src/modules/stock/styles/styles-list.tsx:122-131`
  - assets `apps/web/public/images/styles/*.svg` (4)
  - own test `apps/web/src/modules/stock/images/images.test.tsx`.
- **AC:**
  1. The 4 seed rows load. Pace Tee's detail shows the ember picture (alt "Pace Tee in Ember") and "No picture" for bone and charcoal. With `NEXT_PUBLIC_BASE_PATH=/enzi-erp-backoffice` stubbed, `src` is `/enzi-erp-backoffice/images/styles/pace-tee-ember.svg`.
  2. With `resizePicture` mocked, a sourcing user adds a PNG for Bone: toast "Picture saved for Bone.", and the row shows it. "Remove the Bone picture" removes it with its toast.
  3. A text file, an 11 MB file and a resize result over 120 KB each show their R6 sentence, and nothing is written.
  4. With `localStorage.setItem` throwing for `enzi:v1:item-images`, the storage-full sentence shows and the store is unchanged. Style saves still work.
  5. A store or warehouse user sees the pictures, with no file inputs and no remove buttons.
  6. The styles list shows a thumbnail for the 4 seeded styles and a swatch for the others. Column headers and the Style link's name are unchanged.
  7. A picture change writes no audit line. Every existing styles and local-store test passes unchanged.
- **Verify:** L(`cd apps/web && npx vitest run src/modules/stock/images src/modules/stock/styles src/data`) + std
- **Deps:** none (parallel with E6.1). **First tool:** lines given.

### E6.3 GS1 prefix, bulk assign and EAN-13 SKU labels (M)
- **Files:**
  - `apps/web/src/modules/settings/company-page.tsx` (card `:30-58`, dialog `:95-120`)
  - `apps/web/src/data/seed/companies.json` (`co-in.gs1Prefix`)
  - `apps/web/src/modules/stock/styles/data.ts` (`useAssignBarcodes`)
  - `apps/web/src/modules/warehouse/labels/label-sheet.tsx:41-51,72-90`
  - `apps/web/src/modules/warehouse/labels/labels-page.tsx:60`
  - own test `apps/web/src/modules/warehouse/labels/barcodes.test.tsx`.
- **AC:**
  1. The founder sees "GS1 prefix 2000000" and the in-store note on ENZI India, and nothing new on ENZI Singapore. In the dialog, "12345" and "20000a0" show their R2 sentences and save nothing. Blank removes the prefix.
  2. "Give barcodes to 228 SKUs" gives the toast "228 SKUs got a barcode.". Then the text "Every SKU of an active style has a barcode." shows. A finance user (no `style.manage`) sees no button.
  3. Without a prefix, the R3 "Set a GS1 prefix…" sentence shows and nothing is written.
  4. `kind=sku&style=sty-pace-tee&copies=1` after the assign shows 18 SVGs, `role="img"`, named "Barcode 2000000…". Pace Tee Ember S is "Barcode 2000000001166", and its bars match `ean13Modules`. Before the assign, each label reads "No barcode yet". Bin and carton labels have no SVG.
  5. The note and subtitle read as in §4.4. The SKU label thumbnail sits inside `print:hidden`.
  6. The test writer updates the §7 pins. Every other existing labels and company test passes unchanged.
- **Verify:** L(`cd packages/domain && npx vitest run`) (seed change, addendum 3), then L(`cd apps/web && npx vitest run src/modules/settings src/modules/warehouse/labels src/modules/stock/styles src/data/seed`) + std
- **Deps:** E6.1 merged. E6.2 merged (for `ItemImage`). Same developer as E6.1.

### E6.4 Till and returns scan by barcode, pictures at the till, GTIN on the style detail, and the epic e2e (L)
- **Files:**
  - `apps/web/src/modules/selling/till/till-page.tsx:166-172,222-230`
  - `apps/web/src/modules/selling/till/return-dialog.tsx:74-78`
  - `apps/web/src/modules/selling/customer-returns/return-detail.tsx:77-81`
  - `apps/web/src/modules/stock/styles/style-detail.tsx:54-85` (the grid cell line)
  - `apps/web/e2e/e6-barcodes-images.spec.ts` (new)
  - own test `apps/web/src/modules/selling/till/scan-barcode.test.tsx`.
- **AC:**
  1. With GTINs on the Pace Tee style (fixture written through `styleRepo`), entering `2000000001166` in `till-code` adds "Pace Tee · Ember · S". Code and id still work. `2000000001167` gives "No item with the code 2000000001167".
  2. The till return swap and the customer-return exchange accept the GTIN, and an unknown code gives their existing sentence.
  3. Choosing Pace Tee and Ember on the till shows the ember picture. Bone shows the swatch.
  4. The style detail grid shows `2000000001166` under ENZ-SS27-PACE-TEE-EMBER-S, and "No barcode" on a style without GTINs.
  5. Every existing till, return and style-detail test passes unchanged.
  6. e2e (one spec), happy path:
     - founder: Settings → Company shows the in-store note; "Give barcodes to 228 SKUs";
     - Pace Tee detail shows `2000000001166`;
     - labels for Pace Tee show "Barcode 2000000001166";
     - add a small PNG (made in the test) for Pace Tee Bone; the styles list shows the Pace Tee thumbnail;
     - store user at the till enters `2000000001166` and the cart reads "Pace Tee · Ember · S", with the ember picture after choosing Pace Tee and Ember.
  7. e2e key refusals:
     - prefix "12345" → "Use 7 to 10 digits for the GS1 prefix.";
     - till `2000000001167` → "No item with the code 2000000001167";
     - a `.txt` picture → "Choose a JPEG, PNG or WebP picture.";
     - a warehouse user sees no "Give barcodes" button and no picture inputs.
- **Verify:** L(`cd apps/web && npx vitest run src/modules/selling/till src/modules/selling/customer-returns src/modules/stock/styles`) + std. Then H(e6-e2e, `cd apps/web && pnpm build && nice -n 19 pnpm e2e e2e/e6-barcodes-images.spec.ts e2e/selling-till.spec.ts e2e/e3-company-gstin.spec.ts e2e/warehouse-transfers.spec.ts e2e/stock-counts.spec.ts --workers=1`). Then the epic gate (whole suite once) and the Pages steps in `hand-off.md`.
- **Deps:** E6.1 and E6.2 merged. Same developer as E6.2 (shares `style-detail.tsx`). The e2e run waits for E6.3 and E6.5 to be merged.

### E6.5 Handheld scans by barcode; picture on the pick row (M)
- **Files:**
  - `apps/web/src/modules/handheld/receive-goods/receive-goods.tsx:104-118`
  - `apps/web/src/modules/handheld/count/count.tsx:79-91`
  - `apps/web/src/modules/handheld/pick/pick.tsx:165-177,216`
  - `apps/web/src/modules/handheld/putaway/putaway.tsx:43-56`
  - `apps/web/src/modules/handheld/receive/receive.tsx:61-73`
  - own test `apps/web/src/modules/handheld/scan-barcode.test.tsx`.
- **AC:**
  1. Each of the five screens accepts a SKU's GTIN exactly where it accepts its code, with the same result: receive-goods counts a good piece of that size; count bumps the SKU in the chosen bin; pick counts the row; putaway starts the item (also during the bin step); receive counts against the SKU row.
  2. Each keeps its sentence for an unknown or wrong-check-digit 13-digit code ("Not on this order", "Unknown code", "Wrong item", "Nothing of this item waits for a bin", and `applyScan`'s "Wrong item"). Count no longer crashes on a GTIN.
  3. Receive-goods still matches materials by code. A material has no GTIN.
  4. The pick row shows the row colour's picture (or swatch) beside its name.
  5. Every existing handheld test and `e2e/warehouse-transfers.spec.ts` pass unchanged.
- **Verify:** L(`cd apps/web && npx vitest run src/modules/handheld`) + std
- **Deps:** E6.1 and E6.2 merged.

### 6.1 Waves and balance (2 developers; up to 3 agents; S=1, M=2, L=3)
| Wave | Dev A | Dev B | (optional Dev C) | Gate before next |
|---|---|---|---|---|
| 1 | E6.1 (M) | E6.2 (M) | (not needed) | both merged |
| 2 | E6.3 (M) | E6.4 (L), unit part | E6.5 (M), if a third agent is free | E6.3 merged (E6.5 merged if C ran it) |
| 3 | E6.5 (M), if C did not | E6.4 e2e after E6.3 and E6.5 merge | | epic gate, founder approval |

Points with 2 developers: **A 6** (E6.1, E6.3, E6.5) · **B 5** (E6.2, E6.4). With 3 agents: A 4, B 5, C 2, and the epic ends one wave sooner.

Why this split:
- E6.1 and E6.2 share no file and no API, so wave 1 has two writers.
- E6.4 goes to B because it shares `style-detail.tsx` with E6.2 (hard rule).
- E6.5 uses E6.1's API and E6.2's `ItemImage` but edits only handheld files. So it may go to A (balance) or to a third agent (speed), and starts only after both are merged (soft rule).
- At most 3 agents write at once. One heavy job at a time: only E6.4's build and e2e, then the epic gate.

**File ownership** (no file in two queues):
- **A:** `product/gtin.ts`, `product/style.ts`, `warehouse/scan.ts`, `domain/masters.ts`, `settings/company-page.tsx`, `seed/companies.json`, `stock/styles/data.ts`, `warehouse/labels/label-sheet.tsx`, `warehouse/labels/labels-page.tsx`, and the five handheld files (or C, if C takes E6.5).
- **B:** `stock/images/data.ts`, `stock/images/item-image.tsx`, `data/local-store.ts`, `stock/styles/style-detail.tsx`, `stock/styles/styles-list.tsx`, `public/images/styles/*.svg`, `selling/till/till-page.tsx`, `selling/till/return-dialog.tsx`, `selling/customer-returns/return-detail.tsx`, `e2e/e6-barcodes-images.spec.ts`.

**Cross-developer deps:**
- E6.3 (A) and E6.5 need E6.2 (B).
- E6.4 (B) needs E6.1 (A).
- E6.4's e2e (B) needs E6.3 and E6.5.

## 7. Spec changes (for the test writer; developers do not edit these)
**Changed:**
- `apps/web/src/modules/warehouse/labels/labels.test.tsx:54` and `labels.edge.test.tsx:218` (E6.3): the note "Barcode type to be chosen (6.4)." becomes "SKU labels carry an EAN-13 barcode. Bins and cartons print their code as text.". It is still inside `print:hidden`.
- `apps/web/src/modules/settings/company-page.edge.test.tsx:51-60` (E6.3): the India dialog has **5** text boxes (GS1 prefix added), and Singapore keeps 4. Split the loop's count by company.

**Unchanged on purpose (checked):**
- `labels.test.tsx:48-53`: still 3 × 6 × 2 list items, with the code text matched by regex.
- `stock/styles/styles.edge.test.tsx:107`, `list-levels.edge.test.tsx:38`: no new column; the thumbnail sits outside the Style link.
- `data/seed/seed.test.ts:31,42`, `seed.edge.test.ts:24,93`, `e3-sites-seed.test.ts:37-38`: still 2 companies. `co-in` parses with the optional `gs1Prefix` and still passes `companyProblem`.
- Style seed pins and `skusOf` tests: no GTINs seeded, so the output is identical.
- `reports/scheduled-reports.edge.test.tsx` (writes `enzi:v1:styles`): no version bump.
- `e2e/selling-till.spec.ts`, `e2e/warehouse-transfers.spec.ts:117-121,184`, `e2e/e3-company-gstin.spec.ts`: the till label, hint and sentences, the carton labels and the receive scan label are unchanged (grep: no "Barcode type" and no textbox counts in e2e).
- Handheld and till tests: every sentence and label is unchanged.

**Docs the orchestrator updates at epic close (not tests):**
- `docs/benchmark/census/ginesys/gap-matrix.md`: `:70` (P6 → HAVE, GS1 generated; the OEM part → FQ3), `:74` (P10 → HAVE, per colour), `:76` (P12 → HAVE), `:226` (E6 row: GS1-128 cut, ADR-192).
- `docs/plan.md:994` (S6C.6: GS1-128 cut, ADR-192), `:998` (S6C.10 built per colour, ADR-193).
- `docs/benchmark/census/warehouse.md:394,396` (L-06, L-08 stay missing; point to FQ10, FQ3).

**Web chunks for the per-story runs:** stock (styles, images), settings, warehouse (labels), selling (till, customer-returns), handheld, data. The epic gate runs the whole suite.

## 8. Founder questions (none blocking; the §2.5 defaults apply)
| # | Question | Demo default |
|---|---|---|
| FQ1 | Barcodes need a GS1 number range. A real GS1 India prefix (starting 890) costs a yearly membership, and every shop and marketplace accepts it. The free in-store range (20-29) works only in your own stores and website. Which one? | D1: in-store `2000000`, shown with a note. Changing it later keeps the barcodes already printed. |
| FQ2 | Do you need GS1-128 labels on cartons or fabric rolls (with lot or dye-lot numbers), for example for a 3PL or a large buyer? | D2: not built. Cartons and bins keep large text codes. |
| FQ3 | Some bought-in items arrive with the supplier's own barcode. Should one SKU accept several barcodes (ours and the supplier's), or always one? | D3: one, ours. Supplier items are relabelled at receipt. |
| FQ4 | One picture per colour, or also one for the whole style? Do you need more than one picture per colour (front, back)? | D4: one per colour. Lists show the first colour that has one. |
| FQ5 | Pictures are kept in this browser. Is 480 px and 120 KB each good enough to recognise a garment on the till and the pick list? | D5: 480 px, 120 KB, uploads under 10 MB. About 50 pictures fit next to the demo data. |
| FQ6 | Do fabric, trims or packaging need barcodes (for example to scan rolls at the factory)? | D6: no. Only sellable SKUs. Services never get one. |
| FQ7 | Which label printer and label size do you use: A4 sheets of stickers, or a thermal roll (for example 50 × 25 mm)? | D7: the current A4 sheet, 2-3 across, barcode 37.3 mm wide. |
| FQ8 | Should discontinued styles still get barcodes (for example to sell old stock)? | D8: no new ones. Barcodes already given stay. |
| FQ9 | Once printed, may a barcode ever be changed (V1 allowed it with a reason)? | D9: no. A given barcode is permanent. |
| FQ10 | Do you need a log of who printed which labels and when? | D10: no. |

## 9. Retrospective
Approved by the founder 2026-12-21 as built, with every demo default (FQ1-FQ10). Built by track session I on `track/i-e6`, merged by the main session (c5c4a8c4).
- 5 stories: E6.2 and E6.1 first, then E6.3, then E6.4 and E6.5 in parallel; at most 3 agents, cut to 2 after the machine ran out of memory. Track gate on the tip rebased onto main: domain 10,230, web slice 2,071, lint, typecheck; e2e 9/9 (E6 spec + till, company GSTIN, transfers, counts).
- Edge tests: 27 (E6.1), 29 (E6.2), 22 (E6.3), 19 + 1 e2e (E6.4), 26 (E6.5).
- Fix rounds: none. One e2e timed out in page setup at the gate (body never ran); it passed on a lone re-run.
- Kept: GTINs live on the style keyed by SKU id, so no store version bump and no seed GTINs; one shared scan lookup replaced four local ones, and removed a crash path in the handheld count.
- Deviations accepted: the picture resize sits in its own file so tests can mock it; "Give barcodes" shows without a prefix and refuses until one is set; the labels raw-colour check allows `var(--swatch-*)`; `gtin.ts` and `style.ts` import each other lazily.
- Change: E6.1 reformatted a shared type export by accident (caught in E6.3); brief developers to leave untouched lines of shared files as they are. After a rebase, wait for the test browsers and the heavy queue rather than retrying in a loop.
