# Ginesys + procurement research + Bigcapital: one capability matrix for ENZI, and the build order (BMAD analyst/PM pass, 2026-12-17)

Inputs: `notes-video1.md` (V1), `notes-video2-part1.md` (V2a), `notes-video2-part2.md` (V2b), `notes-video2-part3.md` (V2c),
`research-procurement.md` (RP; "must n"/"should n" = its §2 numbers), `../bigcapital/gap-check.md` (BC; sub-phases BC-1..BC-6),
`docs/plan.md` (incl. Phase 6c / 6d), `todo.md`, `architecture-record-document.md`, code on main 2150571.
Paths: `D/` = `packages/domain/src/`, `W/` = `apps/web/src/modules/`.

Status: **HAVE** (built, todo `[x]`; "better" = ENZI does it with fewer steps) · **PARTIAL** (part built; gap named) ·
**PLANNED** (in plan.md, not built; id) · **MISSING** · **N/R** (not relevant; reason given). `*` = not verified in code.
"ENZI way" is filled where the Ginesys way was a pain point in the demo. Ginesys = feature checklist, not a look to copy.
Bigcapital is AGPL: study the logic, never paste its code. Epic ids (E1..E27) refer to §3.

---

## 1. Capability matrix

### 1.1 Admin (organisation, periods, tax registrations)
| # | Ginesys screen / capability | Src | ENZI | Evidence / gap | ENZI way |
|---|---|---|---|---|---|
| A1 | Organization Group (group profile, address, logo) | V1 3.1 | PARTIAL | `CompanySchema` `D/masters.ts`, seed `companies.json`; no screen | One Company settings page, inline edit; closing an untouched form never asks "Discard changes?" -> E3 |
| A2 | Organization Unit (legal entity) | V1 §2 | PARTIAL | companies = books SG/IN (`D/finance/books.ts`); no screen | Same page as A1 -> E3 |
| A3 | Organization Site list (stores, WH, factories, 3PL, e-com, franchise) | V1 3.2 | HAVE | `/stock/locations`; kinds mill/factory/warehouse/store/office `D/masters.ts:27` | City, state, PIN required for store/warehouse (Ginesys tenant had blanks) -> E3 |
| A4 | Site Term / Tax Region | V1 3.2 | PARTIAL | tax derived in code: `registrationFor(locationId)` `D/sales/gst.ts` | Term derived from site state vs GSTIN state; no term master |
| A5 | GSTIN list + edit (per OU per state, e-invoice flag, PPOB, 16 ledger/sub-ledger picks) | V1 3.7 | PARTIAL | `GST_REGISTRATIONS` seed `D/sales/gst.ts:12-52`; no screen; GST accounts fixed (2200/2210/2220/1400) | GSTIN register with format check; GST accounts mapped automatically per book, zero manual picks -> E3 |
| A6 | GST State / City master (2,729 cities) | V1 3.6 | N/R | state code + 6-digit PIN on addresses (`D/sales/customer.ts`) | No city master |
| A7 | Accounting Year (36 years pre-created) | V1 3.3 | HAVE | `D/finance/books.ts:26`, `D/finance/calendar.ts` | Years open on demand |
| A8 | Inventory Months close | V1 3.4 | HAVE | `W/money/periods`, `D/finance/periods.ts` (ADR-057) | Better: one close per book-month; stock valued live (moving average), no inventory month |
| A9 | COGS run + run history | V1 3.4 | HAVE | COGS posted per sale movement `D/finance/post-stock.ts` (5000/1300) | Better: no batch COGS run |
| A10 | Finance Months close with blockers (unposted, invoice pending, unsettled POS) | V1 3.5 | HAVE | blockers in `D/finance/periods.ts` (pending events, drafts, exceptions, placeholders) | One close screen lists every blocker with a link (Ginesys: 3 places) |
| A11 | Year-end balance transfer | V1 3.3 | PARTIAL | 3100 Retained earnings `D/finance/books.ts:66`; no explicit year-end step seen* | Only if the adviser asks; not planned |
| A12 | Security / Utilities (users, roles) | V1 §2 | PARTIAL | `/settings/users`, `/settings/roles` read-only (`D/access.ts`) | Editable roles per report -> E24 |
| A13 | Header "Connected Site" + "Work Date" | V1, V2a | HAVE | own-store scope by role (ADR-030); dates guarded by period lock | No global work date; back-dating into closed periods refused (Ginesys allowed silent back-dating, V2c pain 12) |
| A14 | Number series (prefix/serial/FY; picked by hand on the SO form) | V1 3.13, V2a 3.3 | PARTIAL | `nextNumber()` `D/masters.ts`; GST series per GSTIN x FY `D/sales/invoice.ts` | Numbers always automatic; no series picker, no settings screen (not planned) |

### 1.2 Inventory > Operations
| # | Ginesys screen / capability | Src | ENZI | Evidence / gap | ENZI way |
|---|---|---|---|---|---|
| I1 | Requisition Entry (store asks warehouse) | V1 §2 | HAVE | `/stock/transfers` Requested, action `transfer.request`; min/max suggestions `W/stock/replenishment` | |
| I2 | Miscellaneous Entry (misc issue/receipt) | V1 §2 | HAVE | `/stock/adjustments` reason picklist `D/stock/adjustment.ts` | GL posting of it = E9 |
| I3 | Stock Point Transfer (inside a site) | V1 §2 | HAVE | state changes + bin moves `/stock/moves`, `D/stock/bin-move.ts` | States (ready/held/rejected/rework) replace named stock points |
| I4 | Stock Audit: Audit Plan + Audit Entry | V1 §2 | HAVE | `/stock/counts`, `D/stock/count-plan.ts` (S4.6.2), `/m/count` | |
| I5 | Conversion: Bundle | V1 §2 | PLANNED | S6C.8 | -> E7 |
| I6 | Conversion: Production (item A -> item B) | V1 §2 | PLANNED | S6D.9 | Moved to I1 (it is an Inventory screen) -> E7 |
| I7 | Conversion: Split (one item -> several) | V1 §2 | MISSING | S6D.9 covers 1 -> 1 only | Same screen, 1 -> N -> E7 |
| I8 | Inventory dashboard (Action/Alert/Summary, all empty) | V1 3.8 | HAVE | `/stock` overview, `/needs-attention`, `/today` | Better: exception queues with owner + deadline |
| I9 | Logistics sub-tab | V1 §2 | N/R | never opened in either video | nothing to trace |
| I10 | Negative Stock Method per item (Profile/Ignore/Warning/Stop) | V1 7.1 | HAVE | ledger guard refuses below zero (`D/stock/ledger.ts`) | Simpler: one rule, no per-item switch |

### 1.3 Inventory > WMS
| # | Ginesys screen / capability | Src | ENZI | Evidence / gap | ENZI way |
|---|---|---|---|---|---|
| W1 | Bin Group Master / Bin Master | V1 §2 | HAVE | zones + bins `D/masters.ts`, `/stock/locations` | |
| W2 | Bin Assortment (items a bin may hold) | V1 §2 | PARTIAL | bin rules `oneStyleColour`, `maxPieces` (S4.2.2) | Enough for chaotic storage; per-bin item list not planned |
| W3 | Bin Audit Plan | V1 §2 | HAVE | count plans (zone scope), bin-level `/m/count` | |
| W4 | Put Away | V1 §2 | HAVE | `/warehouse/putaway`, `/m/putaway`, `D/warehouse/putaway.ts` | Suggested bin |
| W5 | Take Away (bin -> floor / damage / receiving) | V1 3.14 | HAVE | bin-move + state change `/stock/moves` | |
| W6 | Bin Adjustment | V1 §2 | HAVE | `/stock/adjustments` (bin optional) | |
| W7 | Stock Reservation (manual, for an order) | V1 §2 | PARTIAL | auto reserve on paid web order (`D/sales/order.ts:22`), transfer pick reserves (S4.1.6); no manual reserve | Only with B2B (F-Q1) -> E25 |
| W8 | Pick List / Confirm Pick List | V1 §2 | HAVE | `/warehouse/transfer-batches`, `/warehouse/order-picks`, `/m/pick` | One confirm step |
| W9 | WMS dashboard | V1 a_0059 | HAVE | `/warehouse` overview, `/warehouse/tasks` | |

### 1.4 Inventory > Product Definition
| # | Ginesys screen / capability | Src | ENZI | Evidence / gap | ENZI way |
|---|---|---|---|---|---|
| P1 | Item hierarchy Division > Section > Department > Article > Item | V1 3.10, V2a 3.7 | PLANNED | S6C.1 | -> E1 |
| P2 | Category 1..6 + Description 1..6 (numbered slots) | V1 3.9, V2b | PLANNED | S6C.2 user-defined fields | Named fields (Colour, Size, Fit...) with pick-lists, never numbered slots (demo item had Color=TOP, Size=CREAM) -> E1 |
| P3 | Article Category Mix (categories an article needs) | V1 §2 | PLANNED | S6C.2 "required or not, per level" | Required fields per department listed before save, not a red icon after -> E1 |
| P4 | Attribute master | V1 §2 | PLANNED | S6C.2 | -> E1 |
| P5 | Season | V1 §2 | HAVE | `season` `D/product/style.ts:29` | |
| P6 | OEM barcode + Generate GS1 code | V1 3.10 | HAVE | GTIN-13 per SKU from the India GS1 prefix, bulk "Give barcodes" on the company page (`D/product/gtin.ts`; ADR-190); the supplier's own barcode on a SKU is not built (E6 FQ3: one barcode, ours) | |
| P7 | HSN/SAC + ITC eligibility on the item | V1 7.1, V2b | PARTIAL | `hsn` `D/product/style.ts:39`; ITC eligibility missing (grep 0) | ITC eligibility defaults from HSN/kind, override per item -> E2 |
| P8 | Tax Group, Material Type, UOM, Expiry, Vendor, General Ledger on item | V1 7.1 | PARTIAL | UOM + preferred supplier on materials (`/buying/materials`); expiry N/R for athleisure (ADR-135, E4 FQ2); GL per item not needed (posting by kind, ADR-055) | expiry N/R (ADR-135) |
| P9 | Pricing: Mark Up basis, WSP / RSP, margin %, standard rate | V1 7.1 | PARTIAL | MRP, cost, member price (`D/sales/pricing.ts`); no WSP | WSP only if B2B (F-Q1) -> E25; markup-to-MRP -> E19 |
| P10 | Item image + department image convention | V1 7.1, V2b | HAVE | one picture per style colour, resized in the browser, in its own store; shown on the style detail, styles list, till, labels preview and pick row (`modules/stock/images`; ADR-193); no department image | |
| P11 | Item Sets (style x colour x size) | V1 §2 | HAVE | style colour x size SKU grid (S2.1.1; ADR-062) | |
| P12 | Print Barcode Label | V1 §2 | HAVE | `/warehouse/labels` SKU labels draw an EAN-13 SVG barcode; bins and cartons keep text codes (ADR-192) | |
| P13 | Unique barcode per quantity (serials) | V2b | N/R | one barcode per SKU is enough for apparel (ADR-135, E4 FQ1); GTINs are E6 | |
| P14 | Conversion Type master | V1 §2 | PLANNED | S6D.9 | One screen, no type master -> E7 |
| P15 | Process master | V1 §2 | PLANNED | S6D.2 route stages | -> E16 |
| P16 | HSN/SAC Master, GST Rate, Tax Region, Tax Group, Tax Rates | V1 §2 | PARTIAL | slab rule in code `splitGst` (`D/sales/gst.ts`); bulk HSN/GST update S6C.7 planned; no HSN master | One HSN master (code, slab rule, effective date); region from site/GSTIN -> E2 |
| P17 | Excise Tariff | V1 §2 | N/R | replaced by GST for apparel (2017) | |
| P18 | GST Additional Cess | V1 §2 | N/R | no compensation cess on apparel | |
| P19 | Stock Point Group / Stock Point | V1 §2 | HAVE | locations + zones + states | |
| P20 | Item list (65,417 rows, 50/page, "search may take time") | V2a 3.7 | HAVE | `/stock/styles` DataTable search/filters | Instant search; style list with SKU drill-down; saved lists -> E5 |

### 1.5 Procurement
| # | Ginesys screen / capability | Src | ENZI | Evidence / gap | ENZI way |
|---|---|---|---|---|---|
| B1 | Purchase Indent | V1 §2 | HAVE | `/buying/requisitions`, `D/procurement/requisition.ts` | |
| B2 | Purchase Order | V1 §2 | HAVE | `/buying/purchase-orders`, `D/procurement/approvals.ts` | |
| B3 | Cancel Purchase Order (separate menu item) | V1 §2 | HAVE | cancel with reason = action on the PO (SB2.3) | Better: a button on the document |
| B4 | Goods Receive Challan against PO | V1 3.11 | HAVE | `/buying/receipts`, `/m/receive-goods`, arrivals `/warehouse/arrivals` | |
| B5 | GRC Adhoc (receipt with no PO) | V1 7.2 | MISSING | RP 1.5 "receipt without a PO" | Founder F-Q6; not planned |
| B6 | Consignment vs non-consignment receipt / invoice | V1 3.13, V2a | MISSING | ENZI buys outright | Founder F-Q5; not planned |
| B7 | Goods In/Out > Returns (= Purchase Return) | V1 7.2 | HAVE | `/buying/returns`, `D/procurement/return-note.ts` | One menu item per screen |
| B8 | Purchase Invoice (Posted / Un-Posted) | V1 3.13 | HAVE | `/buying/invoices` 3-way match; posting `D/finance/post-buying.ts` | Better: approve = posted |
| B9 | TDS Applicable on PI | V1 3.13 | MISSING | grep `tds` 0; RP must 5 | -> E20 |
| B10 | Debit Note / Credit Note | V1 §2 | HAVE | debit note, credit-note request, penalty DN (S-G.4b) | |
| B11 | DN/CN Reconciliation (manual filter-and-tick) | V1 3.12 | PARTIAL | raised -> acknowledged -> settled; supplier CN number not matched | System proposes open debit notes when the supplier CN/invoice arrives -> E13 |
| B12 | Service Order / Cancel Service Order | V1 §2 | MISSING | RP should 10 | Service PO kind, cancel as action -> E14 |
| B13 | Service Invoice Adhoc / Against Document | V1 §2 | MISSING | RP should 10; BC "bill without a PO" | One bill form: from a service PO or with expense lines -> E14 |
| B14 | Service Debit Note | V1 §2 | MISSING | | Same debit-note screen, service kind -> E14 |
| B15 | Procurement dashboard (empty) | V1 3.8 | HAVE | `/buying` overview, attention kinds | |
| B16 | Lists default to "Last 7 Days" (hides data) | V1, V2b, V2c | HAVE | ENZI lists default to Open chips | Keep "open items" as default everywhere |

### 1.6 Sales & Distribution
| # | Ginesys screen / capability | Src | ENZI | Evidence / gap | ENZI way |
|---|---|---|---|---|---|
| S1 | Sales/Transfer Order (approval, delivery status, consignment mode, price type) | V2a 3.2-3.3, V1 7.3 | PARTIAL | web orders `D/sales/order.ts`; store transfers `/stock/transfers`; no B2B / franchise order | -> E25 if F-Q1 = yes |
| S2 | Cancel Order (separate screen) | V1 §2 | HAVE | cancel lines before dispatch = action on the order | |
| S3 | Delivery Adhoc / Against Order / Against Reservation (3 screens) | V1 §2, 7.3 | PARTIAL | shipments from web orders `D/sales/shipment.ts`; transfer dispatch | If B2B: one Delivery screen, source chosen inside -> E25 |
| S4 | Transfer Out / Transfer In | V1 7.3 | HAVE | `/stock/transfers` dispatch, receive, resolve difference | |
| S5 | Site Stock Transfer (transfer as an invoice between own GSTINs) | V1 §2, 7.3 | MISSING | transfers carry no tax invoice / delivery challan; MH warehouse -> DL/KA/TG stores crosses GSTINs | Document made automatically on dispatch when GSTINs differ -> E21 |
| S6 | Sales Invoice (B2B) | V1 7.3 | MISSING | retail/web tax invoices only `D/sales/invoice.ts` | -> E26 (F-Q1) |
| S7 | Sales Return | V1 3.16 | HAVE | `/selling/customer-returns`, till returns | |
| S8 | Sales Debit Note / Sales Credit Note | V1 §2 | PARTIAL | credit notes with GST reversal (`D/finance/post-selling.ts:114`); no sales debit note, no CN applied to an invoice | -> E26 (F-Q1) |
| S9 | Sales Service Invoice | V1 §2 | MISSING | BC "recurring invoice" (franchise fee, rent) | -> E26 (F-Q1 / F-Q2) |
| S10 | Dashboard: Unposted Owned Store / Franchise / E-com sales | V1 3.15, V2a 3.1 | HAVE | own stores + own web posted automatically by the runner (`W/money/posting.ts`) | Better: nothing waits for manual posting |
| S11 | Franchise (consignment / secondary outright) sales | V1 3.15 | MISSING | no franchise channel | F-Q2 -> E27 |
| S12 | E-com fulfilled by seller / by marketplace | V1 3.15 | MISSING | own web shop only (ADR-034) | F-Q3 -> E27 |
| S13 | Retail / Setup sub-tabs | V1 §2 | N/R | never opened | |
| S14 | Generate Production Plan from SO | V2a 3.3 | PLANNED | S6D.1 MTO flag | MTO from a B2B order needs F-Q1 -> E16 |

### 1.7 POS Management
| # | Ginesys screen / capability | Src | ENZI | Evidence / gap | ENZI way |
|---|---|---|---|---|---|
| T1 | POS Management tab | V1 §2 | HAVE | till, sessions, day close, promotions, UPI (`W/selling/till`) | Tab never opened in the demo |
| T2 | Unsettled POS sites (close blocker) | V1 3.4 | HAVE | till sessions open -> closed -> reviewed; period blockers | |
| T3 | POS Behaviour on item (desktop POS only) | V1 7.1 | N/R | browser till | |

### 1.8 Production
| # | Ginesys screen / capability | Src | ENZI | Evidence / gap | ENZI way |
|---|---|---|---|---|---|
| M1 | Master Plan (from SO; entry source) | V2a 3.6 | PLANNED | S6D.1 MTO / MTS | No separate master plan; the production order links the demand -> E16 |
| M2 | Working Plan (lot, plan mode, route group, assembly items, component summary) | V2b | HAVE | production order `D/production/order.ts` (size ratio, T&A, stages); route = S6D.2 | One production order picks route + BOM by style -> E16 |
| M3 | Job Order per process per jobber (6 mandatory fields re-keyed) | V2b, V2c A | PLANNED | S6D.4 | Stage job orders created by the production order; jobber + rate pre-filled; no Previous Process field -> E18 |
| M4 | Job Order Cancel (separate screen) | V2a | PLANNED | S6D.4 | Cancel stage = action; returns/wastage computed -> E18 |
| M5 | WIP Material Transactions (Issue/Return/Wastage, Order vs FIFO mode, Tag Job Order popup per line) | V2c B | PARTIAL | issue to factory `issueToFactory` (S5.10); auto issue S6D.5 planned | Issue from the stage card; order inferred from jobber + item; no tag popup -> E18 |
| M6 | Supply type Push / Pull on Order / Pull on Completion | V2b, V2c | PLANNED | S6D.5 backflush | Plain words "issue before start" / "consume on receipt" -> E18 |
| M7 | Job Receipt (service amount = qty x rate, invoice applicable, gate/logistics refs) | V2c C | PARTIAL | job-work receipt with final gate (S5.14); jobber bill S6D.4 planned | Receipt creates the next stage's issue and the jobber bill line -> E18 |
| M8 | WIP Clearance | V2a, V2c | PLANNED | S6D.8 | -> E19 |
| M9 | Process / Route / Route Group (first jobber, items bound by barcode, effective date) | V2a 3.4, V2b | PLANNED | S6D.2, S6D.3 | Route per style (default + alternates); no route-group master; jobber default per stage -> E16 |
| M10 | Sub Assembly Item master | V2a 3.4 | PLANNED | S6D.1 / S6D.2 semi-finished outputs | Generated from route stage + part, not hand-made (tenant had 176 incl. junk) -> E16 |
| M11 | Cost Sheet | V2a | HAVE | `D/production/costing.ts`, cost tab (S5.9); markup-to-MRP S6D.7 planned | -> E19 |
| M12 | BOM: versioned + approved, operation x component, shrinkage %, tolerance %, mandatory | V2a 3.5, V2b | PARTIAL | tech pack versions + approval + colour lines (`D/production/tech-pack.ts`, S5.21); multi-level S6D.1 planned; shrinkage % not planned | Add shrinkage % per BOM line -> E16 |
| M13 | BOM Alt. Item Group (substitutes) | V2a 3.5 | MISSING | not planned | Founder F-Q12 |
| M14 | Jobber stock point | V2b | HAVE | `Supplier.locationId` (S5.4), stock at factory | |
| M15 | Production dashboard (empty) | V2b | HAVE | `/making` WIP by stage, late flags, attention | Better: stage board with balances |
| M16 | 18 production registers in a separate report app | V2b | PARTIAL | order detail stages, scorecard; WIP valuation S6D.6 planned | Balances on the order; WIP valuation report only -> E19 |

### 1.9 Reports, dashboards, cross-cutting
| # | Ginesys screen / capability | Src | ENZI | Evidence / gap | ENZI way |
|---|---|---|---|---|---|
| R1 | Separate REPORT app with technical filter builder | V2b | PARTIAL | per-module reports + CSV (`/buying/reports`, `/stock/reports`, `/selling/reports`, `/warehouse/reports`, `/money/reports`); no builder | Reports stay inside each module; builder not planned |
| R2 | Saved user filters | V2a | PLANNED | S6C.4 saved lists; BC-6 saved views | -> E5, E24 |
| R3 | Module dashboards Action / Alert / Summary | V1, V2a | HAVE | overviews, `/needs-attention`, morning numbers (S-G.18) | Better: exception queues |
| R4 | Inbox | V1 §2 | HAVE | `/today`, approvals panel | |
| R5 | Processing Status (background jobs) | V1 3.3 | N/R | browser demo; posting is synchronous | |
| R6 | Used / auto-generated documents open read-only | V2c | HAVE | posted journals frozen (ADR-056), posted receipts | |
| R7 | Help "?" on complex fields, keyboard shortcuts | V1 | PARTIAL | `/` focuses search; field hints in `@enzi/ui` | No extra work traced |

### 1.10 Procurement research must / should (RP §2), de-duplicated against 1.5
| # | Capability | RP | ENZI | Evidence / gap | Epic |
|---|---|---|---|---|---|
| X1 | MSME (Udyam, category), due = min(terms, 45 days), alert 7 days before, MSME-1 list | must 1 | MISSING | grep `msme`/`udyam` 0 | E10 |
| X2 | Supplier onboarding with KYC documents; PO Send refused until approved | must 2 | MISSING | P:285 (U5) | E10 |
| X3 | OTB per season x department with live commitment at PO approval | must 3 | MISSING | PLAN:970 lists budgets out of scope | E12 |
| X4 | E-way bill fields + job-work challan print (EWB number pasted back) | must 4 | MISSING | W:358 (H-08) | E21 |
| X5 | TDS section per supplier, deducted in the payment run, quarterly list | must 5 | MISSING | = B9 | E20 |
| X6 | Advances: PO payment schedule triggered by events, netted on the invoice | must 6 | MISSING | Phase 6 demo default 9 | E13 |
| X7 | Warehouse reorder level -> suggested buys -> POs; BOM shortage -> same list | must 7 | MISSING | P:295 (U15); min/max makes transfers only | E11, E17 |
| X8 | Supplier ASN / packing list -> scan-confirm GRN | should 8 | PARTIAL | arrival gate checklist only (S4.2.6) | E15 |
| X9 | Invoice tolerance band + duplicate supplier invoice check | should 9 | MISSING | `D/procurement/supplier-invoice.ts` has neither | E13 |
| X10 | Service PO + bill without a PO | should 10 | MISSING | = B12-B14 | E14 |
| X11 | Weighted supplier scorecard with standing Preferred / Watch / Blocked | should 11 | PARTIAL | `D/procurement/supplier-performance.ts`, `D/production/scorecard.ts` | E15 |
| X12 | Size curve from sales + store allocation of an inbound buy | should 12 | PARTIAL | size ratio typed (S5.11); opening stock (S-G.16) | E15 |
| X13 | Approval delegation + one-screen phone approval | should 13 | MISSING | SB1.1 "delegation not now" | E15 |
| X14 | Roll / lot / shade on fabric receipt | should 14 | HAVE | rolls with dye lot and shade on fabric receipt lines, roll QC, issue by roll with a mixed-shade note (`D/stock/roll.ts`, `/stock/rolls`; ADR-136..139) | E4 |
| X15 | Debit-note <-> supplier credit-note reconciliation | should 15 | PARTIAL | = B11 | E13 |

### 1.11 Bigcapital finance sub-phases (BC), de-duplicated against 1.1-1.10
| # | Capability | BC | ENZI | Evidence / gap | Epic |
|---|---|---|---|---|---|
| F1 | P&L / BS by period with compare and %; GL per account; vendor statements; GST liability by rate/HSN; stock valuation as of a date + item movement; cash flow | BC-1 | PARTIAL | fixed shapes `D/finance/statements.ts`; trial balance HAVE | E22 (absorbs S6C.9 turns) |
| F2 | Chart editing (sub-types, parents, inactive); expense accounts (rent, salaries, shipping, marketing, bank charges, shrinkage, WIP, TDS payable); store dimension on journal lines -> store P&L | BC-2 | MISSING | frozen `STARTER_CHART` `D/finance/books.ts:42-80` (ADR-055) | E8 |
| F3 | Bank/cash accounts per company and currency; money in/out and transfers; statement CSV; match, categorise, rules; reconciliation | BC-3 | MISSING | one 1100 Bank; settlement CSV only (`D/finance/settlement.ts`) | E23 |
| F4 | Expenses without a bill (rent, courier, staff claims with manager check) | BC-4 | MISSING | | E14 (with X10) |
| F5 | Stock adjustments and counts posted to shrinkage / overage | BC-4 | PARTIAL | stock moves only, no GL (I2) | E9 |
| F6 | Opening balances (accounts, vendors, customers) | BC-4 | MISSING | | E9 |
| F7 | B2B receivables (quotation, invoice with due date, payment allocated, A/R ageing, write-off, CN apply/refund, recurring invoice) | BC-5 | MISSING | retail/web only | E26 (F-Q1) |
| F8 | Vendor credit applied outside a run; vendor credit refund | BC-5 | PARTIAL | netted only inside runs (`D/finance/payment-run.ts`) | E13 |
| F9 | Lock by module + unlock window; editable roles per report; import mapper with preview; XLSX/PDF export; saved views; unrealized FX revaluation | BC-6 | PARTIAL | period close per book; CSV only | E24 (XLSX/PDF = new dependency, F-Q7) |

---

## 2. Counts

| Status | Ginesys (109) | Research (15) | Bigcapital (9) | Total (133) |
|---|---|---|---|---|
| HAVE | 45 | 0 | 0 | 45 |
| PARTIAL | 24 | 4 | 4 | 32 |
| PLANNED | 20 | 1 | 0 | 21 |
| MISSING | 13 | 10 | 5 | 28 |
| N/R | 7 | 0 | 0 | 7 |

HAVE includes rows marked "Better"/"Simpler" in the ENZI-way column. Of the 28 MISSING rows, 8 wait on a founder answer (B5, B6, S6, S9, S11, S12, M13, F7); the other 20 are epics in §3. The B2B half of S1, S3, S8, W7, P9 (PARTIAL) is founder-gated too.


---

## 3. Build order: BMAD initiatives and epics

Rules: every epic is one capability a user can see working end to end on seed data, and traces to a row in §1. Epic size:
S = 1-3 sub-tasks, M = 4-6, L = 7+. Every initiative ends with e2e + Pages republish + user approval (ADR-014, memory rule
"module-by-module approval"), and starts with the per-module research pass (memory rule). Phase ids are a suggestion:
I1 keeps the id 6c, I4 keeps 6d, the rest are new; Phase 7 HR moves back behind them (ADR-062/063 pattern).

### I1 Stock and tax masters (replaces Phase 6c)
| Epic | What the user sees working | Traces | Size | Deps | Change to 6c/6d |
|---|---|---|---|---|---|
| E1 Product hierarchy + named attributes | Division > Section > Department > Article (style) > SKU; named pick-list attributes; required fields per department shown before save; lists filter/group by level | P1-P4 | L | - | = S6C.1 + S6C.2; AC adds "named fields only, never numbered slots" |
| E2 Tax master and ITC | HSN master (code, slab rule, effective date); ITC eligibility per item/material; bulk HSN/GST update with preview | P7, P16 | M | E1 | S6C.7 widened (HSN master + ITC) |
| E3 Company, site and GSTIN settings | Company page; GSTIN register with format check and automatic GST account map; store/warehouse needs city/state/PIN | A1-A5 | S | - | new |
| E4 Fabric rolls (done 2026-12-19) | roll + dye lot + shade on fabric receipt, roll-by-roll QC, issue to the factory by roll with a mixed-shade note; serials, expiry and FEFO cut as N/R (ADR-135) | P8, P13, X14 | M | E1 | supersedes S6C.5 |
| E5 Bulk import/export, saved lists, copy | CSV template, dry run, all-or-nothing apply; saved filters; copy style; copy lines from a prior document | P20, R2 | M | E1, E2 | = S6C.3 + S6C.4 |
| E6 GS1 barcodes, labels, images (done 2026-12-21) | GTIN-13 per SKU; EAN-13 SVG labels; scans accept the GTIN (ADR-191); one picture per style colour in lists, till, labels and pick row; GS1-128 carton labels cut (ADR-192, E6 FQ2) | P6, P10, P12 | M | E1 | = S6C.6 + S6C.10 |
| E7 Bundles, conversion and split | bundle SKU (stock = min of children); convert A -> B and split A -> B + C, cost carried over, posted | I5-I7, P14 | M | E1 | S6C.8 + S6D.9 (moved from 6d), widened to 1 -> N |
S6C.9 (inventory turns) moves to E22; S6C.11 (e2e + publish) stays as I1's closing sub-task.

### I2 Finance foundations (new; unblocks expenses, WIP, TDS, shrinkage)
| Epic | What the user sees working | Traces | Size | Deps | Change |
|---|---|---|---|---|---|
| E8 Editable chart and store P&L | chart with sub-types, parents, inactive; new accounts (rent, salaries, shipping, marketing, bank charges, shrinkage, WIP, TDS payable); store on journal lines; P&L per store | F2 | L | - | New ADR superseding ADR-055's frozen chart; replaces the "ADR-055 addendum" S6D.6 expected |
| E9 Opening balances and stock to GL | go-live opening balances (accounts, vendors, customers); adjustments and count corrections post to shrinkage/overage | F5, F6, I2 | M | E8 | new |

### I3 Buying top-up (new)
| Epic | What the user sees working | Traces | Size | Deps |
|---|---|---|---|---|
| E10 Supplier onboarding, KYC and MSME | onboarding status + document checklist; PO Send refused until the founder approves; Udyam + category; MSME due date; alert 7 days before; MSME-1 list | X1, X2 | M | - |
| E11 Suggested buys | reorder level/qty per SKU and material at the warehouse; daily draft requisitions grouped by preferred supplier with the reason; tick to approve -> POs | X7 | M | - |
| E12 Open-to-buy | OTB per season x department; committed / received / remaining live; PO approval shows % used; over budget goes to the founder | X3 | M | E1 |
| E13 Payables controls | PO payment schedule (advance on confirm / final pass / ship, netted on the invoice); tolerance band + duplicate invoice check; open debit notes proposed against the supplier CN; vendor credit apply outside a run, refund | X6, X9, X15, B11, F8 | L | - |
| E14 Services and expenses | service PO (confirm done, 2-way match, cancel action); bill without a PO with expense lines; direct expense / staff claim with manager check; service debit note | B12-B14, X10, F4 | M | E8 |
| E15 Buyer helpers ("should" only) | supplier ASN -> scan-confirm GRN; scorecard standing Watch/Blocked acts on the PO; approval delegation + phone approve view; size curve from sales + store split of an inbound buy | X8, X11-X13 | L | E11, E1 |
E15 can be split off and run after I5 if the founder wants the statutory items first.

### I4 Production top-up (replaces Phase 6d, reshaped by the demo's pain points)
| Epic | What the user sees working | Traces | Size | Deps | Change to 6d |
|---|---|---|---|---|---|
| E16 Routes and multi-level BOM | route per style (default + alternates, any stage names, in-house or job work); multi-level BOM with semi-finished outputs; shrinkage % per line; MTO/MTS flag | M1, M2, M9, M10, M12, P15, S14 | L | E1 | = S6D.1 + S6D.2; no route-group / sub-assembly masters; adds shrinkage % |
| E17 BOM shortage to suggested buys | explode x order qty - stock - on order -> lines in the E11 list | X7 | S | E11, E16 | new (the missing link between S6D.1 and Buying) |
| E18 Stage job work on one board | jobber rate cards; the production order creates one job order per stage, jobber + rate pre-filled; issue / receive buttons per stage card; receipt creates the next stage's issue; backflush in plain words; shortage/excess; jobber bill -> Buying invoice -> Money | M3-M7, M14 | L | E16 | = S6D.3 + S6D.4 + S6D.5; AC adds "no Previous Process field, no Tag Job Order popup, order inferred from jobber + item" |
| E19 WIP value, clearance, cost to MRP | WIP by order/stage (material vs labour) on the WIP account; stuck-WIP clearance with reason + approver; cost sheet -> MRP price point; sample-run actual vs plan | M8, M11, M16, P9 | M | E8, E18 | = S6D.6 + S6D.7 + S6D.8 |

### I5 India statutory (new; "prepare the payload, the user files")
| Epic | What the user sees working | Traces | Size | Deps |
|---|---|---|---|---|
| E20 TDS | TDS section per supplier/jobber; payment run deducts and shows net; quarterly TDS payable list | B9, X5 | M | E8, E10 |
| E21 Movement documents | tax invoice or delivery challan on a transfer between own GSTINs; e-way bill fields above Rs 50,000 with the EWB number pasted back; job-work challan print on issue to a jobber | S5, X4 | M | E3, E18 |

### I6 Finance depth (new; Bigcapital BC-1, BC-3, BC-6)
| Epic | What the user sees working | Traces | Size | Deps |
|---|---|---|---|---|
| E22 Reporting depth | P&L/BS by period with compare and %; GL per account; vendor statements; GST liability by rate/HSN; stock valuation as of a date + movement detail + turns/days on hand; cash flow | F1 | L | E8 |
| E23 Bank and cash | bank/cash accounts per company and currency; money in/out and SG -> IN funding; statement CSV; match, categorise, rules; reconciliation with zero-difference finish and undo | F3 | L | E8 |
| E24 Controls | lock by module with unlock window; editable roles per report; import mapper with preview; saved views; unrealized FX revaluation; XLSX/PDF only if F-Q7 allows a dependency | F9, A12, R2 | M | E22 |

### I7 B2B and channels (founder-gated: build nothing until F-Q1..F-Q3 are answered)
| Epic | What the user sees working | Traces | Size | Deps |
|---|---|---|---|---|
| E25 B2B order to delivery | quotation -> sales order with approval -> manual reservation -> one Delivery screen (source: order / reservation / ad hoc) -> transfer or invoice; WSP price; make-to-order into E16 | S1, S3, W7, P9, S14 | L | E2, E3, E16 |
| E26 B2B receivables | B2B tax invoice with due date; payment received allocated; A/R ageing; write-off; CN apply/refund; sales debit note; recurring/service invoice (franchise fee, rent) | S6, S8, S9, F7 | L | E8, E25 |
| E27 Franchise and marketplace sales | franchise (consignment/outright) and marketplace (seller- or marketplace-fulfilled) sales imported and posted automatically; channel summary | S11, S12 | M | E25, E26 |

### Order and dependency chain
1. **I1** masters: E1 first; then E2, E4, E5, E6, E7 in parallel; E3 parallel from the start.
2. **I2** finance foundations: E8 -> E9 (the chart ADR is the gate for E14, E19, E20).
3. **I3** buying: E10, E11, E12, E13 in parallel; E14 after E8; E15 last (or deferred).
4. **I4** production: E16 -> E17 and E18 -> E19.
5. **I5** statutory: E20 after E10; E21 after E18.
6. **I6** finance depth: E22 and E23 in parallel; E24 last.
7. **I7** only after the founder answers F-Q1..F-Q3.

Epics: 27 (I1 7 · I2 2 · I3 6 · I4 4 · I5 2 · I6 3 · I7 3 gated). Sizes: L 10 · M 15 · S 2.

**Not planned** (no Ginesys screen worth it, no RP must/should, no BC row, or N/R): report builder (R1), number-series screen
(A14), city master (A6), excise / cess (P17-P18), per-bin item assortment (W2), BOM substitutes (M13 unless F-Q12), receipt
without PO (B5 unless F-Q6), consignment purchase (B6 unless F-Q5), year-end step (A11 unless the adviser asks), e-invoice API /
GSTR-2B / OCR, blanket POs, supplier portal, sealed bids, demand forecast (RP could 16-20).

---

## 4. Questions only the founder can answer
| # | Question | Why it matters | Blocks |
|---|---|---|---|
| F-Q1 | Is B2B / wholesale selling in scope (orders from businesses, on credit)? In the demo you asked how "a B2B customer wants 10 T-shirts" works; discovery said prepaid only (7.6) and Phase 3 marked B2B N/A. | quotations, B2B order, reservation, WSP, A/R, e-invoice, make-to-order from an order | E25, E26 |
| F-Q2 | Franchise stores: planned? Consignment (ENZI owns the stock) or outright (franchisee buys)? | channel posting, stock owner at a franchise, franchise fee invoices | E27, S9 |
| F-Q3 | Marketplaces (Myntra, Ajio, Amazon...)? Seller-fulfilled from Bhiwandi, or marketplace-fulfilled (stock at their warehouse)? | channel orders, settlement import, stock at a third-party place | E27 |
| F-Q4 | Which services do you buy (shoots, freight, printing, packaging design)? Does sourcing raise a service PO first, or does finance only record the bill? | service PO vs bill only | E14 scope |
| F-Q5 | Any consignment buying (supplier owns the stock until it sells)? | B6 | only if yes |
| F-Q6 | May the warehouse receive goods without a PO (walk-in, mixed delivery)? | B5 | only if yes |
| F-Q7 | XLSX / PDF report export needs a new library (ADR). Accept one, or keep CSV + browser "Print / save as PDF"? | E24 | E24 |
| F-Q8 | Open-to-buy: who sets budgets; value only or units too; hard block or founder approval when over? | E12 AC | E12 |
| F-Q9 | For the adviser: TDS sections (194Q, 194C, 194J; renumbering under the Income-tax Act 2025); share of MSME suppliers; tax invoice vs delivery challan for transfers between own GSTINs; e-way bill by hand until a GSP is chosen? | E10, E20, E21 AC | E20, E21 |
| F-Q10 | Usual advance terms with factories (e.g. 30 % on confirm, 70 % on final pass)? | E13 demo default | none (placeholder) |
| F-Q11 | Cost centres: per store only, or also per channel / department? | E8 dimension list | E8 |
| F-Q12 | Do BOMs need substitute materials (Ginesys "Alt. Item Group")? | M13 | only if yes |
| F-Q13 | Bank accounts per company: how many, which currencies? | E23 seed | none (demo default) |
