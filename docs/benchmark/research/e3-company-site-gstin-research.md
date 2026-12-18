# E3 research: company, site and GSTIN settings, GST accounts mapped automatically (read-only)

Epic: E3, size S, no dependencies, blocks track B's E21 (`docs/tracks/track-F-finance.md:12,19`). Founder answers that apply: Q1 B2B in scope,
Q2/Q3 own website and own stores only, Q11 cost centres per store only. Q9 (adviser) is open for E21 only, not for E3.
All GSTINs below are fictional. No personal names are used.

## 1. What each source does

| Source | What it gives E3 |
|---|---|
| Ginesys notes (`docs/benchmark/census/ginesys/notes-video1.md:12,26-30,105-107,133,149`, `gap-matrix.md:20-25,223`) | Setup chain Org Group -> Org Unit -> Org Site -> GSTIN per OU per state with GST ledger mapping. GSTIN list columns (code, OU, GSTIN, PPOB, registration date, state code, state name, extinct). GSTIN edit form needs 8 ledgers + 8 sub-ledgers picked by hand (IGST/CGST/SGST-UTGST/Cess, input and output). Pain points: "Discard changes?" fires on an untouched form; Save disabled with no reason; tenant had blank city/state/PIN on sites. Gap rows A1-A5 all say "-> E3". |
| `docs/benchmark/census/finance.md` | F01 Partial (company has name/country/currency only, no tax IDs, no fiscal year), F43 Built (GST registrations per state, `registrationFor`; Singapore registration not modelled), F52 Built outward only. Peers with multi-GSTIN: Tally, ERPNext, Ginesys, Odoo. Top-17 priority list does not include E3. |
| ENZI-ERP-V1 (read from a local shallow clone; `gh api` also answers) | A1 master data: legal entity with registration ids (GSTIN, UEN, PAN, VAT, TAN, CIN), site tree with GSTIN reference, readiness checklist. Rules RULE-A1-01, -02, -02a, -07, -45. TypeScript worth lifting: `packages/contracts/src/reference/india-gst.ts` (`GST_STATE_CODES`, `gstStateCodeOf`, `gstinState`) and the registration check at `packages/core/src/masters/entity-admin.ts:493-511`. V1 has NO check-digit test and no GST account mapping (it keeps accounts as per-book roles; see review-2 headline). |
| Past V1 reviews (`docs/benchmark/census/enzi-erp-v1-review-2.md:35`) | Already says: take RULE-A1-02 "each India site references exactly one GSTIN of its entity whose state matches" as the validation for E21. Nothing else on E3. |
| Bigcapital study (`docs/benchmark/census/bigcapital/accounting-reports.md:37,82`, `gap-check.md:73`) | Organization settings (name, base currency, fiscal-year month, tax number, address, logo, timezone, date format); tax rates are name/code/rate/inclusive flag. Not India-GST aware: no GSTIN, no state code, no input/output split by head. Fiscal-year month already HAVE (`books.ts:26`). Ported code is not needed for E3 (ADR-074 header/NOTICE not triggered). |
| Our code today | See section 4. |

## 2. Item table

| Item | Source path | Take / adapt / ignore |
|---|---|---|
| Company page (name, short name, country, currency, address, logo) | Ginesys A1/A2, notes-video1:12; Bigcapital organization | ADAPT: one page, two companies (co-in, co-sg), inline edit, no "Discard changes?" on an untouched form. Add legal name, registered address, tax id (UEN for SG, PAN for IN). Skip logo, industry, language, date format (YAGNI). |
| Registration ids list per company (type, value, state, from/to) | V1 RULE-A1-01 `frd.md:79` | ADAPT: only two types needed now, GSTIN (India) and UEN (Singapore). Ignore VAT/TAN/CIN/other. |
| GSTIN format regex | V1 `entity-admin.ts:497`; ours `gst.ts:9` | HAVE (identical regex). |
| State code table (ISO subdivision -> GST code) | V1 `india-gst.ts:14-44` (36 entries, current codes only, 25/28/97/99 refused) | TAKE: replaces our 8-entry `STATE_CODES` (`gst.ts:5`). Keep key `TG` or switch to ISO `TS`: see conflicts. |
| State from GSTIN | V1 `gstinState()` `india-gst.ts:59` | TAKE as is. |
| GSTIN state must equal chosen state | V1 RULE-A1-02, `entity-admin.ts:500-511` | TAKE, simplified: state is derived from the GSTIN prefix, not asked twice (no mismatch possible on the registration itself). |
| Check digit (15th character) | Neither V1 nor Ginesys notes; public GSTIN algorithm | ADD (our own, section 3). Ginesys has a "help" and "reset" icon on GSTIN No only. |
| One GSTIN per state per company | Ginesys 3.7 "one GSTIN per OU per state"; V1 RULE-A1-02 | TAKE. |
| Site must reference exactly one GSTIN of its company, state matching | V1 RULE-A1-02/-07/-45 | ADAPT: a site's state comes from its address; GSTIN is derived (the company's GSTIN of that state), with an override only when two exist (cannot, because of one-per-state). So no per-site GSTIN pick at all. |
| Site city/state/PIN required for store and warehouse | Ginesys A3, gap-matrix:22 | TAKE: add `state` (abbreviation) and `pin` (6 digits) to stores/warehouses/offices in India. |
| Registration end date, `REGISTRATION_IN_USE` | V1 RULE-A1-02a | IGNORE for E3 (no ending of GSTINs; nobody asked). Mark "extinct" later if needed. |
| Readiness checklist for activating a store (terminal, channel, grants) | V1 RULE-A1-07, -45 | IGNORE (POS terminals/channels not part of E3). Only the "entity + GSTIN + address" line of it applies. |
| Number series per GSTIN x FY | Ours `invoice.ts` `nextNumber` | HAVE, untouched. |
| E-invoice flag, PPOB, Export-with-payment, Cess ledgers, registration date | Ginesys 3.7 | IGNORE (no e-invoice or cess in scope; PPOB = site address). |
| 16 ledger/sub-ledger picks | Ginesys 3.7 | IGNORE the manual picks; replace with a derived read-only map (section 3, rule R6). |
| Tax regions / terms master, 2,729-city master | Ginesys A4/A6 | IGNORE (gap-matrix marks N/R). |
| Intercompany SG->IN | `intercompany.ts` | HAVE, outside E3. |

## 3. Rules to port, with worked examples

R1 GSTIN shape. 15 characters: 2-digit state code, 10-character PAN (5 letters, 4 digits, 1 letter), 1 entity number (1-9 or A-Z), literal `Z`, 1 check character.
Regex (have): `^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$` (`gst.ts:9`). Input is trimmed and upper-cased before testing.

R2 Check digit (our addition, standard GSTN algorithm, verified here). Charset `0-9A-Z` = values 0..35. For each of the first 14 characters, index i from 0:
factor = 1 if i is even else 2; p = value x factor; term = floor(p/36) + (p mod 36). Sum all terms; check = charset[(36 - sum mod 36) mod 36].
Worked: `27AAPFU0939F1Z` -> check `V`, so `27AAPFU0939F1ZV` is valid (widely quoted sample). Worked: `27AAEZD1234A1Z` -> sum gives check `2`, so `27AAEZD1234A1Z5` (our current demo) FAILS.
Refusal sentence: "This GSTIN's last character is wrong. It should be 2."

R3 State from GSTIN. State code = first two characters; look up in the table; unknown (00, 25, 28, 39, 97, 99) is refused.
Worked: `27AAEZD1234A1Z2` -> 27 -> Maharashtra (MH). `29...` -> Karnataka (KA). `36...` -> Telangana. `28...` -> refused "28 is not a state code in use (Andhra Pradesh is 37)".

R4 One GSTIN per state per company. Saving a second GSTIN with the same state code in the same company is refused.
Worked: ENZI India has `27AAEZD1234A1Z2` (MH); adding `27AAEZD1234B1Z0` (also MH) -> "ENZI India already has a GSTIN for Maharashtra (27AAEZD1234A1Z2)." Another company (ENZI Singapore) never holds a GSTIN (UEN instead). The same GSTIN value cannot appear twice anywhere. Different states may share the same PAN (chars 3-12): MH `27AAEZD1234A1Z2` and DL `07AAEZD1234A1Z4` are the same legal entity, as in the seed.

R5 Site to GSTIN. A site in India (store, warehouse, office, factory we own) takes the GSTIN of its company for its state; none = "Add a GSTIN for Karnataka before this store can sell." (V1 RULE-A1-02/-07, simplified). Sites in other countries need no GSTIN (V1 RULE-A1-02 last sentence). Supplier mills/factories are not ENZI sites for GST (supplier-owned locations in `locations.json`): no GSTIN asked.
Worked: Mumbai Bandra store (state MH) -> `27AAEZD1234A1Z2`; Bhiwandi warehouse (MH) -> same one; Delhi Khan Market store (DL) -> `07...`; head office Mumbai (MH) -> same MH GSTIN, as in `GST_REGISTRATIONS` today. Moving a store's state changes its GSTIN automatically and is refused once the store has posted documents (default D2 below).

R6 GST accounts per GSTIN, automatic, zero picks. Each company book has one set of tax accounts in the starter chart: output 2200 CGST, 2210 SGST, 2220 IGST (`books.ts:75-77`), input 1400 GST input, 1410 Import IGST recoverable (`books.ts:69-70`). The map for a GSTIN is therefore derived, never stored:
`{ gstin, company, outputCgst:"2200", outputSgst:"2210", outputIgst:"2220", input:"1400" }`, shown read-only on the GSTIN row so a user sees "your GST sales tax goes to 2200/2210/2220". Per-GSTIN amounts come from journal lines that carry the site (`JournalLineSchema.locationId`, `journal.ts:10`) joined to the site's GSTIN (R5). Postings choose the output account by the existing split (`gstSides` in `post-selling.ts:56-60`): same state = 2200 + 2210; other state = 2220.
Worked: sale of Rs 1,050 at Bandra (MH), 5%: taxable 1,000, CGST 25 -> 2200 Cr, SGST 25 -> 2210 Cr, tagged location loc-store-bandra -> GSTIN 27... Same sale shipped to Karnataka from Bhiwandi: IGST 50 -> 2220 Cr, GSTIN 27...
A user who renames or retires a chart account must still see the map correct: map reads codes from `STARTER_CHART` (system accounts are never retired, `chart.ts:35`).

R7 Company record. A company keeps `name`, `legalName`, `country`, `currency` (fixed once any journal exists, Bigcapital "base currency locked"), `fiscalStartMonth` (April for both, in `books.json`), registered address, registration ids. Currency and country never change after books exist (V1 `PatchBody` allows only name and address, `legal-entities.controller.ts:63`).

R8 Save UX (Ginesys pain): closing an untouched form never asks to discard; a disabled Save always shows why.

## 4. What already exists here (do not build twice)

| Area | Where |
|---|---|
| Company master: `{id,name,country,currency}`; seed co-sg (SGD), co-in (INR) | `packages/domain/src/masters.ts:20-26`, `apps/web/src/data/seed/companies.json` |
| Location master: kind mill/factory/warehouse/store/office, country, city (optional), zones/bins; 17 seeded sites; no state, no PIN, no company link | `masters.ts:27-75`, `seed/locations.json`; screens `apps/web/src/modules/stock/locations/` (`location-form.tsx:55-141`, city field `:140`) |
| GST registrations: 4 demo (MH, DL, KA, TG), schema with `gstin`, `state`, `stateCode`, `legalName`, `address`, `locationIds`, `demo`; `registrationFor(locationId)`; `splitGst`; `STATE_CODES` of 8 states; GSTIN regex | `packages/domain/src/sales/gst.ts:5-93`, seed `apps/web/src/data/seed/selling/gst-registrations.json`, seed test `apps/web/src/data/gst-registrations-seed.edge.test.ts` |
| Users of registrations | `selling/tax-invoices/data.ts:85`, `tax-invoice-list.tsx`, `tax-invoice-print.tsx`, `selling/till/data.ts`, `sales/invoice.ts` (series per GSTIN x FY) |
| Books per company: `companyId`, currency, `fiscalStartMonth`, settings; starter chart of 37 accounts incl. 1400/1410/2200/2210/2220; editable chart, system accounts locked | `packages/domain/src/finance/books.ts:23-100`, `chart.ts:12-60`, `seed/money/books.json`, `accounts.json` |
| Journal lines with `locationId`; posting of GST output on sales and input on buys | `finance/journal.ts:7-17`, `post-selling.ts:56-120`, `post-buying.ts:144,188` |
| Settings area: only users, roles, approvals, audit and a reset-demo card; no company or GSTIN page | `apps/web/app/(console)/settings/*`, `apps/web/src/modules/settings/` (no company screen) |
| Money has a Books page showing company books | `apps/web/src/modules/money/books/detail.tsx` |
Not existing: Company edit screen, GSTIN register screen/store, check-digit rule, state and PIN on sites, UEN, any page that shows the GST account map.

## 5. Conflicts with our ADRs and existing code

1. Our demo GSTINs fail the check digit (R2): `27AAEZD1234A1Z5`, `07...Z6`, `29...Z3`, `36...Z8`. Valid replacements: `27AAEZD1234A1Z2`, `07AAEZD1234A1Z4`, `29AAEZD1234A1ZY`, `36AAEZD1234A1Z3`. They appear in `gst.ts:12-52`, seed JSON, tax-invoice data and print, the invoice-series and gst tests, and are the series key in `nextNumber`. Changing them touches already green tests and demo invoice numbers (ADR-055 series per GSTIN). Option: enforce the check digit only on newly entered GSTINs and flag the four demo GSTINs `demo: true` as exempt (recommended), or migrate them in one commit.
2. Telangana key: ours `TG` (`gst.ts:5`, tests), V1 uses ISO `TS`. Keep ours (changing breaks stored data) and map TG as an alias, or migrate; propose keep `TG`.
3. ADR-055 and ADR-068: the starter chart (37 system accounts, locked codes) has ONE input account 1400, not CGST/SGST/IGST input as Ginesys splits it. Splitting needs new system accounts (an ADR-068 addendum, track F range ADR-100+). Proposal: not in E3; the per-head ITC split belongs to E22 "GST summary".
4. ADR-066: "automation: every automatic step explains itself and can be undone". The derived map satisfies it (nothing to undo), and states its reason in the row.
5. ADR-066 principle "one record carries data once": GSTIN state is derived from the prefix, so `stateCode` and `state` in `GstRegistrationSchema` are duplicate data; keep them in the schema but compute and verify on write.
6. The `demo: z.literal(true)` on `GstRegistrationSchema` (`gst.ts:19`) blocks a real or user-entered GSTIN. E3 must relax it to boolean, with new entries not demo.
7. Seed registrations are code constants (`GST_REGISTRATIONS`), not a store: editing needs a localStorage store `enzi:v1:gst-registrations` seeded from the JSON, and `registrationFor` and `build()` in tax-invoice data must read it. Existing `gst.ts` consumers use the constant directly; that is the main blast radius.
8. ADR-073/track rule: area includes `apps/web/src/modules/settings/**` (company/site screens), so the Company and GSTIN pages go there; the location form lives in `modules/stock` (track F's list does not name it): check with the main agent before editing `location-form.tsx`.

## 6. YAGNI-minimal scope proposal for E3 (S)

In: (a) Company page `/settings/company`: edit name, legal name, address, registration id (UEN for co-sg, PAN for co-in); country and currency read-only. (b) GSTIN register `/settings/gstins` (India company only): add/edit GSTIN with R1-R4, state shown from the prefix, registered address, the sites it covers (derived by R5), and the read-only GST account map (R6). (c) Sites: add `state` and `pin` (6 digits) to India stores, warehouses and offices; required for store and warehouse (R5); location form shows the derived GSTIN, refuses "no GSTIN for this state". (d) State code table replaced by V1's 36 entries; `gstinState`, `isValidGstin` (format + check digit) and `gstAccountMap` as pure functions in `packages/domain/src/sales/gst.ts` or a sibling `gstin.ts`, with edge tests for every refusal above.
Out: e-invoice, PPOB, cess, registration end dates, GSTIN extinct flag, per-head input accounts, city master, terminals/channels readiness, number-series screens, VAT/GST for Singapore, any new chart accounts, logo/language/date format.
Demo defaults (labelled, founder undecided): D1 fiscal year starts April for both companies (as in `books.json`). D2 a site's state is locked once it has posted documents. D3 the four existing GSTINs stay exempt from the check digit (conflict 1). D4 Singapore holds a UEN, not a GSTIN.
Stories (draft): E3.1 domain functions + tests (S); E3.2 GSTIN store, register page, account map (M-); E3.3 Company page (S); E3.4 site state/PIN and derived GSTIN in location form (S). Verify: `pnpm --filter @enzi/domain test` and `pnpm --filter web test`.
Unblocks E21 by giving it `registrationFor(location)` over an editable store and a "same GSTIN or not" test between two sites (R5).

## 7. Open points for the main agent
- Confirm conflict 1 option (exempt the four demo GSTINs, recommended).
- Confirm that `modules/stock/locations/location-form.tsx` may be edited by track F for E3 (conflict 8).
- Confirm no per-head input accounts in E3 (conflict 3).
