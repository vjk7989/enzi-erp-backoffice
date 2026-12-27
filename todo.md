# To-do

Markers at END of line: `[ ]` pending · `[.]` ongoing · `[x]` done.

## Live board (updated by the orchestrator each time an agent starts or finishes)
**Updated:** 2026-12-27 · **In build:** E33 (incoming shipments) beside E25+E26 (selling to businesses) · E34, E35 and E40 approved and published 2026-12-27 · **Approved, next:** E39, then E29 (founder 2026-12-27: "Approve all six") · E38 approved and published 2026-12-27 (founder 2026-12-26: "finish all the remaining tasks"); E31.12 and E32 approved and published 2026-12-26; E31, E36 and E37 approved and published 2026-12-26; E23 approved 2026-12-25, E24 and E5 2026-12-24 · finished epics are listed under "Back-office initiative"

### Agents now
| Agent | Role | Working on | Worktree / branch | Status |
|---|---|---|---|---|
| Orchestrator (Opus) | plans, briefs, merges, keeps docs | E33 and E25+E26 built, full run done on 4bee746d + e2e fix 5e25e1a3; waiting for founder approval to publish | main | [.] |
| Developer V (Sonnet) | fixes E39.2 | four small points in the staff list | e39-2-staff-list | [.] |
| Session track-i | builds E5 | E5 merged; standby | track/i-e5 | [x] |
| Session track-b | builds E23 | E23 merged; standby | track/b-e23 | [x] |

### Kanban — main: E33 Incoming shipments (docs/bmad/epics/e33-incoming-shipments.md)
| Story | Dev | Status |
|---|---|---|
| E33.1 Shipment rules | A | [x] 8e227537 |
| E33.6 Claim rules and posting | B | [x] b4a6f429 |
| E33.9 Lost parcel rules | C | [x] 5f5a29f4 |
| E33.2 Shipment list and menu | H | [x] bb3f09d4 |
| E33.7 Claims page and posting | G | [x] 51a63d4a |
| E33.10 Lost parcel screens | M | [x] e3754e6f |
| E33.3 Shipment form and page | O | [x] ffd24a17 |
| E33.8 Claim from a receipt or a parcel | Q | [x] 5129597a |
| E33.5 Expected arrivals and reminders | R | [x] e2f3cb88 |
| E33.4 Arrival and receipt from a shipment | U | [x] 19d0ba41 |
| E33.11 E2e | – | [x] c3d8e0cd |

### Kanban — main: E25+E26 Selling to businesses (docs/bmad/epics/e25-e26-b2b.md)
| Story | Dev | Status |
|---|---|---|
| E25.1 Business customers | D | [x] 5cb69e77 |
| E25.2 One ageing and one statement | E | [x] c62d29fb |
| E25.3 Tax invoices with prices without GST | F | [x] 3706712d |
| E25.5 Business orders | J | [x] 62dd0df9 |
| E25.4 Accounts and journals | I | [x] f86e3797 |
| E26.6 What customers owe: rules | K | [x] fae1d862 |
| E26.7 Posting | N | [x] ab9e5e6d |
| E26.9 Receivables screens | L | [x] d8752d66 |
| E25.8 Deliver | P | [x] c2e4dbde |
| E26.11 Overdue item, sales reports and margin | T | [x] ed2c6032 |
| E25.10 Goods back | S | [x] c244b49e |
| E26.12 E2e | – | [x] 6e18aac0 |

### Kanban — main: E39 Staff and payroll (docs/bmad/epics/e39-staff-and-payroll.md)
| Story | Dev | Status |
|---|---|---|
| E39.1 HR role, rights and hidden audit values | V | [.] |
| E39.2 Staff list and record | V | [.] testing |
| E39.3 Attendance | – | [ ] after .2 |
| E39.4 Leave | – | [ ] after .3 |
| E39.5 Claims and trips | – | [ ] after .2 |
| E39.6 Pay and rates | – | [ ] after .2 |
| E39.7 Payroll run and journals | – | [ ] after .3, .5, .6 |
| E39.8 Payroll screens | – | [ ] after .7 |
| E39.9 Payslip, bank list and reports | – | [ ] after .8 |
| E39.10 E2e | – | [ ] after all |

### Kanban — main: E40 Stock in the material's own unit (docs/bmad/epics/e40-stock-units.md)
| Story | Dev | Status |
|---|---|---|
| E40.1 Receipts post in the material's own unit | K | [x] d6a39053 |
| E40.4 Suggested buys and tech packs | L | [x] 0b0b76f8 |
| E40.2 Rolls and inspection show the stock unit | M | [x] 51040e4c |
| E40.3 Returns convert back | N | [x] 6fca61ef |
| E40 full run | – | [x] b9cfc3b1 |

### Kanban — main: E34 Buying and making top-up (docs/bmad/epics/e34-buying-making-topup.md)
| Story | Dev | Status |
|---|---|---|
| E34.1 Smallest order quantity | A | [x] 5a8f95f1 |
| E34.4 New finish date for production | B | [x] 467469d6 |
| E34.7 Leftover at factories | D | [x] ac2b6801 |
| E34.2 Smallest order on screens | F | [x] d30a75f2 |
| E34.5 Close and write off by roll | B | [x] cd3da412 |
| E34.3 A reason on every order change | A | [x] e08196eb |
| E34.6 Close-out screen by roll | G | [x] 017962d0 |
| E34.8 E2e and gate | I | [x] 6fca4e38 |

### Kanban — main: E35 Store and sales top-up (docs/bmad/epics/e35-store-sales-topup.md)
| Story | Dev | Status |
|---|---|---|
| E35.1 Cash in and out: rule and posting | C | [x] a36a571d |
| E35.6 Monthly sales targets | A | [x] c5cb95ac |
| E35.7 Margin report | D | [x] 03430d57 |
| E35.2 Cash in and out: screens | C | [x] 531203c6 |
| E35.3 Goodwill credit: rule and posting | E | [x] 4657d32e |
| E35.5 Points wait for the return window | C | [x] bf730ef7 |
| E35.4 Customer page, till and order form | H | [x] e123be13 |
| E35.8 E2e and gate | J | [x] 02c79f6b, 79bf0a56 |

### Kanban — main: E38 Leftover fixes (docs/bmad/epics/e38-leftovers.md, also the build spec)
| Story | Dev | Status |
|---|---|---|
| E38.1 Failed save shown once | A | [x] 78e05dbd |
| E38.2 Dialogs give the focus back | B | [x] af7b52f7 |
| E38.4 Jobber bills when paying and late | C | [x] 5b5a891c |
| E38.5 MRP cut respects bundles | D | [x] a62b5824 |
| E38.6 Defect types in two tabs | A | [x] a58253c3 |
| E38.3 Table cells not rebuilt | B | [x] 65eabe75 |
| E38.9 Store split counts like Replenishment | C | [x] 479e2313 |
| E38.7 Remove Membership rules page | C | [x] 17fb263d |
| E38.11 Reasons: both holds, customer returns | A | [x] d7fce40b |
| E38.12 Find corrective actions | C | [x] b8617cdd |
| E38.13 PO notes, tile link, demo statement | D | [x] 7f743dda |
| E38.10 Dispatch names the item | C | [x] 6abb6340 |
| E38.8 Two membership policies | C | [x] 96ae5873 |
| E38.15 Later events of one order also reach the books | D | [x] c03ce31b |
| E38.16 Points given back reach the books once | D | [x] 9d8d5e9b |
| E38.14 E2e and gate | C | [x] 904fd884, 84375ddc |

### Kanban — main: E31 Stock and money fixes (docs/bmad/epics/e31-stock-money-fixes.md; logic: docs/bmad/specs/e31-build-spec.md)
| Story | Dev | Status |
|---|---|---|
| E31.1 Send a goods return: rules and stock | B | [x] e40bd543 |
| E31.2 Send dialog | B | [x] 5c5ac25a |
| E31.3 Post a sent return | A | [x] 7fe2f2be |
| E31.4 Replenishment counts open transfers | C | [x] 2fe42125 |
| E31.5 Control accounts in manual journals | C | [x] bf6633e3 |
| E31.6 Reject a supplier invoice | C | [x] 0fe6adad |
| E31.7 Inspection queue takes transfers | B | [x] 2cf0dd4b |
| E31.8 Store returns wait for inspection | C | [x] 01c1e054 |
| E31.9 One set of cost events | A | [x] 7dc4ffbe |
| E31.10 Split late landed cost | A | [x] 0cff5acd |
| E31.11 Epic e2e and gate | C | [x] 2786a456 (whole-suite gate still to run) |
| E31.12 Average cost counts what has left | A | [x] 531a8ec2 |

### Kanban — main: E32 Quality control (docs/bmad/epics/e32-quality-control.md)
| Story | Dev | Status |
|---|---|---|
| E32.1 Defect list | B | [x] 124ef954 |
| E32.2 Reason on hold and reject (after .1) | B | [x] 55f68a58 |
| E32.3 Defect types on inspections (after .1) | C | [x] 38a7d2fb |
| E32.4 Fabric score (after .2) | C | [x] d06d692d |
| E32.5 Corrective actions | D | [x] 51a1e1d7 |
| E32.6 Send rejected goods back (after .2) | B | [x] 81972fe6 |
| E32.7 Defect report (after .2, .3, .5) | D | [x] 6f886448 |
| E32.8 E2e and gate | C | [x] 5b93427c |

### Kanban — main: E36 Policies the founder can change (docs/bmad/epics/e36-policies.md)
| Story | Dev | Status |
|---|---|---|
| E36.1 Policy register | D | [x] 331a5603 |
| E36.2 Policies page | D | [x] ba226a65 |
| E36.3 Use the policies (after E31.1 and E31.6) | F | [x] 614607d6 |
| E36.4 E2e and gate | F | [x] 148c0dd4 |

### Kanban — main: E37 Faster and safer storage (docs/bmad/epics/e37-speed-reliability.md)
| Story | Dev | Status |
|---|---|---|
| E37.1 Read cache | E | [x] a773dc95 |
| E37.2 Stock updates are all or none | D | [x] 05e206fa |
| E37.3 Less code on first load | E | [x] 6819d4e3 |
| E37.4 Measure again and gate | E | [x] measured, gate green, live pages timed 2026-12-26 |

### Kanban — main: E24 Controls (docs/bmad/epics/e24-controls.md)
| Story | Status |
|---|---|
| E24.1 Module locks: rules and enforcement | [x] ea68c6a2 |
| E24.2 Locks section on the Periods page | [x] 57e87d44 |
| E24.3 Rights: defaults plus stored differences | [x] 6b77ed1f (whole suites: domain 10,942, web 14,243) |
| E24.4 Edit what a role can do | [x] 90f6cb1e |
| E24.5 Exchange rates | [x] e23d2bf3 |
| E24.6 Unrealised FX: calculation and posting | [x] 343b79a9 |
| E24.7 Revaluation screen and checklist row | [x] 36ffaed7 |
| E24.8 Epic e2e and gate | [x] 72f82990 (e2e 37/37; gate: domain 10,971, web 14,336, lint, tsc, build) |

### Tracks (story boards: docs/tracks/i-board.md and b-board.md on each track branch)
| Epic | Status |
|---|---|
| E5 CSV, saved lists, copy (track-i) | [x] merged fec46d75 (PR 7; gate: domain 11,003, web 14,495); approved 2026-12-24 |
| E23 Bank reconciliation (track-b) | [.] all 12 stories and the track gate green (domain 11,143, web 14,665, e2e 221); PR 8 reviewed, one fix made, merged 3fc5f5ee; approved 2026-12-25 |

## Phase 0 — Setup (orchestrator)
- Project rules frozen in CLAUDE.md [x]
- Plan file docs/plan.md [x]
- Git repo + GitHub remote (github.com/vjk7989/enzi-erp-backoffice, private) [x]
- Worktrunk installed (0.67.0 at G:/cargo/bin/wt.exe) [x]

## Phase 0 — Foundation
- T0.1 Monorepo + web app [x]
  - S0.1.1 Workspace root (pnpm + turbo) 023c0f1 [x]
  - S0.1.2 Next.js app shell 6607b92 [x]
- T0.2 Design system package [x]
  - S0.2.1 @enzi/ui package + tokens eed8b77 [x]
  - S0.2.2 Base components + tests (1 fix round: unknown variant fallback) bce5918 [x]
- T0.3 CI/CD [x]
  - S0.3.1 Affected-only workflow 235b2fe (GitHub green: code push 7/7 tasks, docs push 0 tasks) [x]

## Phase 0 — Follow-ups
- Selling > Membership rules saves point value, multiplier, expiry and founding members, but the app still uses fixed numbers; make them policies or remove the page (found in E36.3): done in E38.7 and E38.8 [x]
- The Today count in the menu still downloads about 143 KB of code and data right after every first page load; a count that reads less would cut the total, not only the start (found in E37.3; record both figures in E37.4) ; left as is: it loads after the page is ready (E38 FQ5) [x]
- For the accountant, with E31 FQ8: late freight on fabric stays wholly in inventory even when part was used (buy 100 m at Rs 100, use 40 m, then Rs 1,000 freight: Rs 400 has no stock behind it); import IGST that cannot be recovered is posted to inventory but left out of the average cost (found in E31.10) [ ]
- A failed save (storage full) shows nothing on the till sale, till return and exchange, customer returns, bank import, and material issue to a factory; twelve other places show a general sentence instead of the real one. Show the error once, app-wide (found in E37.2): done in E38.1 [x]
- Founder question: a goods return lowers what we owe in the books (2000/2500) but is not on the supplier statement, aging or open credits (ADR-217, "not money off"). Either the supplier credits every return and all of them show it, or only a credit or debit note lowers the balance; also check a return plus a debit note for the same goods does not count twice (found in E31.3) [ ]
- Work in progress shows material at the average rounded to 2 decimals, the books post the exact share: 14 paise apart on 60 kg (wip.ts `wipOf`, valuation.ts `cogs`; older than E40) [ ]
- Fabric ordered in metres but kept in kilos goes into stock without conversion: receiving 400 m adds 400 kg (`receiptMovements` and the cost events take the order line's figure as it is; ten demo orders are like this). The value is right, but quantity, average cost per kilo, stock counts and the fabric cost of production orders are wrong. Suggested: turn it into the material's own unit when it goes into stock and cost, rolls included; built as E40, approved and published 2026-12-27 [x]
- E32 small notes: customer returns, adjustments and counts can hold or reject goods with no reason; corrective actions are not in global search, nor listed on their inspection; the queue shows only the latest reason when one size is held twice; the Inspection subtitle names only garments though rolls appear.: done in E38.11 and E38.12 (adjustments and counts already ask for a reason) [x]
- Average cost ignores goods that left: costEvents never emits `issue` rows, though averageCosts handles them and the approved rule is a moving average. Example: buy 10 at 100, 5 leave, buy 10 at 130: books 1,800, stock value 1,725. Affects sales, returns, write-offs. Fixed in E31.12 (531a8ec2) [x]
- Inspection: one batch deciding two items of the same SKU from bins is refused whole (backToReceiving works each item out from the same start); fix before adding a "decide all" button (found in E31.7) ; not built: no screen can send such a batch (E38 FQ7) [x]
- Store split counts any owner's transfers, and the requested quantity of a transfer picked short, so it can differ from replenishment (found in E31.4) 479e2313 [x]
- ENZI-ERP-V1 review 3 (docs/benchmark/census/enzi-erp-v1-review-3.md): lead time days + MOQ on the price-list row, so the E11 due date (D2, 21 days) and an MOQ round-up come from data ; lead days exist, the MOQ round-up is in E34 [x]
- Supplier scorecard rules from ENZI-ERP-V1 RULE-B1-34 (OTIF, QC pass rate, claim rate, lead-time variance) for the buying report and E11 supplier choice ; already in supplier-performance.ts [x]
- Late PO milestone attention item (ENZI-ERP-V1 RULE-B1-21) ; already the late-po item [x]
- E28 size curve: leave stockout days out of the sales-velocity window (ENZI-ERP-V1 RULE-C3-03) [x] built in E28.1
- PO detail page does not show the notes; suggested-buy reasons are visible only on edit (found by the E11.8 e2e): done in E38.13 [x]
- Dialogs opened by state (no DialogTrigger) send focus to <body> on close, e.g. money/chart/chart-page.tsx:96; fix app-wide: done in E38.2 [x]
- Epic E8 R5 says "bring back always allowed"; the heading rule refuses a child under a retired heading. Reword R5 ; reworded [x]
- Demo seed: PO-IN-000224 shows "materials issued" though prd-000001 has stage reports (the app moves the PO on the first report entered in the app; changing the seed breaks 11 tests and the all-statuses seed check — needs another materials-issued PO first) ; left as is: sample data only (E38 FQ6) [x]
- DataTable remounts its rows when a screen passes inline columns with cell functions, so an input above the table can detach row controls (found in S6.20 day close, fixed there with useMemo); check other screens or fix once in @enzi/ui: done in E38.3 [x]
- E23 "Load demo statement" gives headings only on a fresh demo (no 1100 entries until a settlement is posted), with no hint why; say what to post first, or offer a fixed sample (found on the live demo 2026-12-25): done in E38.13 [x]
- Demo seed: GRN-000012 (PO-SG-000001) has no stock movements, so posting draft LC-000002 raises SG GL inventory but not stock value (found in S6.24 e2e) ; left as is: sample data only (E38 FQ6) [x]
- No UI makes a customs (owner-change) transfer; only the seeded 8 Dec one exists (found in S6.24 e2e) done: stock/inspection/customs-change.tsx [x]
- Web unit tests time out at the 5 s default under full-run load (they pass alone, every gate); raise vitest testTimeout for apps/web or split the run 25fcf31 81fef1d [x]
- "Orders not shipped" tile (Today, Selling overview) counts all time but its report link defaults to the last 30 days; make the link open the same range: done in E38.13 [x]
- Promotion dates and style launchOn accept impossible dates (format-only check, promotion.ts:10, style.ts); validate real calendar dates 6bb4504 [x]
- Domain `dispatchTransfer` refusal ("Put every picked piece of <sku>…") still names the raw SKU id; use the item label like other sentences 6abb6340 [x]
- Bump actions to Node-24 majors (v4 runs forced onto Node 24; deprecation warning) — needs user OK per R7 [ ]

## Phase 1 — Research and plan (orchestrator)
- Receive ERP brief, sources, design details from user (2026-12-10) [x]
- Save discovery answers + PDF text/images to sources/ (gitignored) [x]
- Ginesys module feature inventory (sonnet; 46 pages via agent-reach) [x]
- CodeCanyon shortlist + 47 reference screenshots [x]
- Design system spec docs/design-system.md (Fable) [x]
- Architecture ADR-013..023 [x]
- Phase 1 plan: foundation tasks [x]
- Phase 1 plan: Procurement screens T1.4–T1.16 [x]

## Phase 1 — T1.1 Design system (dev A)
- S1.1.1 Tokens + formatters (1 fix round) 7519367 [x]
- S1.1.2 Primitives (1 fix round) df42516 [x]
- S1.1.3 Display composites (1 fix round) 945cb3e [x]
- S1.1.4 Navigation + overlays (1 fix round) 632ac68 [x]
- S1.1.5 DataTable (1 fix round) 7af038d [x]

## Phase 1 — T1.2 Domain + data (dev B)
- S1.2.1 @enzi/domain + masters (1 fix round) b913e34 [x]
- S1.2.2 Repository port + local adapter (1 fix round) 25fefdb [x]
- S1.2.3 Query layer + session + permissions (1 fix round) e6a3107 [x]
- S1.2.4 Master seed data (1 fix round) 2f1ec3e [x]

## Phase 1 — T1.3 App shell (dev C)
- S1.3.1 Root layout, fonts, console shell (1 fix round) 74c53e5 [x]
- S1.3.2 Page header, placeholders, sign-in (1 fix round) 552f6fb [x]
- S1.3.3 Demo controls + catch-all excludes Buying sub-routes (1 fix round) b42e2d3 [x]

## Phase 1 — Procurement (Buying)
- S1.4.1 Activity log + attention model (1 fix round) 9e58207 [x]
- S1.4.2 Domain subpath exports (1 fix round) b0ce576 [x]
- S1.5.1 PO domain + seed + hooks (1 fix round) dd18b8c [x]
- S1.5.2 PO list (1 fix round) 6664efb [x]
- S1.5.3 PO detail + actions (1 fix round) c965661 [x]
- S1.5.4 PO create/edit form (1 fix round) 3cc3851 [x]
- S1.6.1 Receipt domain + posting (1 fix round) d6981e0 [x]
- S1.6.2 Receipt screens (1 fix round) c996233 [x]
- S1.7.1 Suppliers list + detail (1 fix round) 6be94f2 [x]
- S1.7.2 Supplier form + on-hold (1 fix round) daeced4 [x]
- S1.7.3 Materials (1 fix round) 2d16fe5 [x]
- S1.8.1 Contracts (1 fix round) 6d6b7cb [x]
- S1.9.1 Requisitions (1 fix round) 84ecdb7 [x]
- S1.9.2 Requisition convert (1 fix round) 74e177d [x]
- S1.10.1 Quote requests (1 fix round) 7ec2930 [x]
- S1.10.2 Compare and award (1 fix round) 5502a8c [x]
- S1.11.1 Samples (1 fix round) 9497047 [x]
- S1.12.1 Invoice domain + 3-way match (dev A) (1 fix round) 717dc6f [x]
- S1.12.2 Invoice screens (dev A) (1 fix round) 44a52be [x]
- S1.13.1 Returns and notes (dev B) (1 fix round) 4df2af4 [x]
- S1.14.1 Buying reports (dev B) (1 fix round) 55e7664 [x]
- S1.15.1 Attention engine (dev C) (1 fix round) 94fa18b [x]
- S1.15.2 Today (dev C) (1 fix round) fadb9a1 [x]
- S1.15.3 Needs attention + Buying overview (dev C) (1 fix round) 6ac4c2a [x]
- S1.15.4 Global search (dev C) (1 fix round) b00da34 [x]
- S1.17.1 Wave-1 integration: shared master hooks, subpath domain imports, PO-backed supplier performance + delete check, sample gate from samples, PO prefill from quote/requisition, all modules use localToday() (dev A) (1 fix round) f715989 [x]
- S1.17.3 Attention: claimed shortfalls drop out, invoice differences + unacknowledged returns become items, credit-note action links to returns form (1 fix round) cda4a0f [x]
- S1.17.2 PO list `status=` filter so overview pipeline tiles open exactly what they count (1 fix round) b1d128f [x]
- S1.16.0 Playwright harness + smoke spec 285d2ee [x]
- S1.16.1 Playwright flows: 10 specs, 20/20 pass after S1.18 fixes 84c952f [x]
- S1.18.1 E2E fixes: invoice credit-note link uses supplier number + returns permission, finance can record invoices, hold reason punctuation + shown on select 09e2586 [x]
- S1.18.2 E2E fixes: invoice register report, returns reason prefill, RFQ answer-by default ad1e381 [x]
- S1.18.3 E2E fixes: attention invoice link number, fixtures keep state on reload, search Enter before results cda4a0f [x]
- S1.16.2 Demo deploy (GitHub Pages, ADR-029) + user approval (approved by user 2026-12-10) [x]
- S1.19.1 Static-export foundation: links.ts helper, ?id= view wrapper, next.config GitHub Pages mode, catch-all export-safe (1 fix round) 6f9a70d [x]
- S1.19.2a Convert PO, receipt, invoice routes + links to ?id= (dev A) d821835 [x]
- S1.19.2b Convert supplier, material, contract, return routes + links, reports links (dev B) d821835 [x]
- S1.19.2c Convert requisition, quote, sample routes + links, attention + search links (dev C) d821835 [x]
- S1.19.3 Update e2e specs to new URLs; static-export build smoke (37/37 + pages 2/2) fb7be1d [x]
- S1.19.5 Base-path-safe links in ui (LinkProvider → next/link for KpiStripItem, ListRow) + static-export prefetch flake probe fb7be1d [x]
- S1.19.4 Publish out/ to gh-pages, enable Pages, verify live link (orchestrator) — live at https://vjk7989.github.io/enzi-erp-backoffice/ [x]
- S1.20.1 Access model: roles incl. auditor, action catalogue, areas, matrix, can/canSee; seed users with emails, demo passwords, status (1 fix round) 5e40d1c [x]
- S1.20.2 Demo sign-in: email+password + one-click demo accounts, session, console guard, sign out, inactive refused (1 fix round) b993871 [x]
- S1.20.3 Settings: Users admin (founder) + Roles and permissions matrix page (1 fix round) b23b548 [x]
- S1.20.4 Adopt can()/canSee() in every module, nav and route guard; auditor read-only everywhere 0b45a0d [x]
- S1.20.5 Edge tests + e2e: sign-in per role, menu/page/button visibility per role (test writer) fb7be1d [x]

## Phase 2 — Inventory (Stock)
- Research: Ginesys inventory deep dive (19 pages) + ENZI stock designs [x]
- Phase 2 plan + ADR-032 [x]
- Procurement gap audit vs Ginesys docs (user request): docs/procurement-gap-audit.md — 91 features: 14 built, 33 partial, 34 missing, 7 N/A [x]
- ERP benchmark for all six modules → docs/benchmark/ (index README.md; ~200 pages, ~100 screenshots) [x]
- Buying v2 plan (Phase 1b) + ADR-033 [x]
- SB1.1 Approval engine + PO approvals + rules page (dev A) af1a498 [x]
- SB1.2 PO templates + supplier price lists (dev B) 24327a5 [x]
- SB1.3 Quotations v2 (per-line award, validity, last paid) + registers (dev C) 709a2e1 [x]
- SB2.1 Work orders (job-work POs, components, issue materials → stock ledger, WO print) 942e24a [x]
- SB2.2 Printable PO (WO print moves to SB2.1; discount column added after SB2.3 merges) 706c43d [x]
- SB2.3 PO cancellation reasons, line discount, attachments (dev C) 50f40f0 [x]
- SB3.1 E2E Buying v2 (test writer) cfb01a3 [x]
- SB3.2 Republish + user approval (approved by user 2026-12-11) [x]
- S2.1.1 Styles and sizes f2a312c [x]
- S2.1.2 Locations, zones, bins + store role + Stock actions in access 9d8513b [x]
- S2.1.3 Stock ledger domain + seed 594bd80 [x]
- S2.2.1 Stock views: lookbook, size grid, where, state, sellable, accounting, SKU page + availability card (benchmark P1-5) 6d9efbe [x]
- S2.2.2 Transfers with resolve-the-difference + bin moves (P1-2), owns Stock nav + `stock.move` 23fd45a [x]
- S2.2.3 Adjustments and counts + recount and moved-since-freeze (P1-1) dc1ea27 [x]
- S2.3.1 Stock levels + replenishment (dev A) 693d6ec [x]
- S2.3.2 Buying receipt → ledger, QC release, owner change at customs + shipped-vs-received carrier claim (P1-6) cb6eb83 [x]
- S2.3.3 Stock attention, reports, search (dev C) 5d86d02 [x]
- S2.4.1 E2E per role (test writer) b3e3ab9 [x]
- S2.4.2 Republish GitHub Pages + user approval (approved by user 2026-12-11) [x]

## Phase 3 — Sales & Distribution (Selling)
- Phase 3 plan + ADR-034 (orchestrator) [x]
- S3.1.1 Selling access: `support` role, Selling actions + areas, nav children, link kinds (dev A) 19bdad8 [x]
- S3.1.2 Ledger `sale`/`sale-return` kinds + web order domain (reserve at payment, buffer 2, waiting lines, cancel/change size) + `./sales/*` export + seed registration (dev B) 66945a4 [x]
- S3.1.3 Pricing (same price, member price), GST split + place of supply, invoice/credit-note numbering per GSTIN×FY (dev C) 2ff8a92 [x]
- S3.1.4 Customers, membership, points ledger, store credit domain (dev D) 512429b [x]
- S3.1.5 Customer messages domain (demo outbox) (dev D) 512429b [x]
- S3.2.1 Customers data + seed + messages outbox data (dev A) 9dcba47 [x]
- S3.2.2 Customers and members screens, enrol with demo OTP, membership rules page, messages panel (dev A) 9dcba47 [x]
- S3.2.3 Orders data + seed + list (dev B) bcc6009 [x]
- S3.2.4 Order view + demo paid web order + cancel / change size / reserve waiting (dev B) 5107723 [x]
- S3.2.5 Till sale + till session domain (dev C) 2bfdc45 [x]
- S3.2.6 Tax invoices data + register + print view (dev C) ac9dc2a [x]
- S3.2.7 Member price on styles (dev A) 2bfdc45 [x]
- S3.3.1 Customer returns domain: web, RTO, store; inspect; store-credit refund; credit note; points; exchange (dev A) f5902c6 [x]
- S3.3.2 Customer reviews + negative review (dev A) c620306 [x]
- S3.3.3 Shipment domain: partial shipment, pick/pack/invoice/ship, attempts, RTO (dev B) b453511 [x]
- S3.3.4 Fulfilment panel + shipments screens + shipped-order seed (dev B) 47cd648 [x]
- S3.3.5 Till screen + receipts + till sales seed (dev C) 2e4a01e [x]
- S3.3.6 Till sessions and end of day + finance review (dev C) 50a5e37 [x]
- S3.4.1 Customer returns screens: web + RTO, inspection, refund, exchange (dev A) caa8e7d [x]
- S3.4.2 Selling attention items: late shipment, failed delivery, negative review, till difference (dev A) aeb2ddb [x]
- S3.4.3 Real store sales replace the 4-week stand-in in replenishment (dev B) 0a988df [x]
- S3.4.4 Selling overview + reports (dev B) 957a939 [x]
- S3.4.5 Returns at the till (dev C) ba57c86 [x]
- S3.4.6 Search covers Selling (dev C) 3e62de2 [x]
- S3.5.1 E2E Selling flows per role (test writer) dd38225 [x]
- S3.5.2 Republish GitHub Pages + user approval (published 74a688c; approved by user 2026-12-11) [x]

## Phase 4 — Warehouse
- Phase 4 plan + ADR-035 (orchestrator) [x]
- S4.1.1 Warehouse access (auditor read), nav children, link kinds (dev A) 2b0df3f [x]
- S4.1.2 ScanField (ui) + handheld shell and /m home (dev A) 82f2ac8 [x]
- S4.1.3 Ledger: putaway from no bin, no bin-move of reserved, bin rules fields, ./warehouse/* export, empty putaway seed (dev B) deef79e [x]
- S4.1.4 Putaway domain: queue, bin suggestion, rules (dev B) 00690c1 [x]
- S4.1.5 Scan classify/apply, pick path, transfer pick rows, pick-short records (dev C) 6058d82 [x]
- S4.1.6 Transfer pick reserves per bin, cartons, dispatch from reservation, cancel releases (dev C) 41bd996 [x]
- S4.1.7 Arrival (gate entry, documents) + manifest domain (dev A) 91bf1a9 [x]
- S4.2.1 Put away screen + binned Bhiwandi seed (dev B) e989918 [x]
- S4.2.2 Bin storage rules on locations (dev B) 70b8975 [x]
- S4.2.3 Transfer batches domain + data + requested transfers seed (dev C) ebc1d8a [x]
- S4.2.4 Transfer batch screens: pick, short pick, cartons, dispatch (dev C) cb31a9a [x]
- S4.2.5 Online picks: start picking, combined pick list, pack (dev A) fa20d0a [x]
- S4.2.6 Arrivals screens with documents checklist (dev A) 12f3eee [x]
- S4.2.7 Receipt links its arrival (dev A) 8fbaa42 [x]
- S4.2.8 Manifests by courier (demo), close and hand over (dev B) f6bbbb2 [x]
- S4.2.9 Labels: SKU, bin, carton print pages (dev B) 26acd3a [x]
- S4.2.10 Buying fixes found in Phase 4 tests: GRN number taken before the receipts list loads (receipt-form.tsx:118/163), unknown ?status= hides every row in receipt and invoice lists (dev A) e14b86a [x]
- S4.3.1 Handheld receive transfer (dev C) c303691 [x]
- S4.3.2 Handheld put away (dev B) fca7989 [x]
- S4.3.3 Handheld pick (dev A) bde247d [x]
- S4.3.4 Handheld count (dev C) f30dade [x]
- S4.3.5 My tasks builder + page (dev B) c7f69a1 [x]
- S4.3.6 Handheld home shows my tasks (dev A) e8012dd [x]
- S4.4.1 Warehouse attention items (dev A) 33a95ef [x]
- S4.4.2 Warehouse overview (dev B) 138ad9d [x]
- S4.4.3 Warehouse reports (dev B, reassigned) 6c5c474 [x]
- S4.4.4 Search covers Warehouse (dev A, reassigned) 078513f [x]
- S4.6.1 Handheld goods receipt against an arrival or PO (dev A) dcab976 [x]
- S4.6.2 Count plans: weekly section / quarterly full (dev C) bd0e9cf [x]
- S4.6.3 Packing slip print (dev C) 906a072 [x]
- S4.5.1 E2E Warehouse flows per role (test writer) fc6b29d [x]
- S4.5.2 Republish GitHub Pages + user approval (gh-pages 093bbd0; approved 2026-12-12) [x]

## Phase 4b — Wave G gap closure (starts after Warehouse approval)
- S-G.1 Access + nav pre-registration (dev A) f5262e7 [x]
- S-G.2 Supplier address, contacts, bank, tax IDs (dev A) 3085b14 [x]
- S-G.3 Send PO/RFQ + RFQ print (dev A) fb9356d [x]
- S-G.4a Late delivery domain (dev A) 719e824 [x]
- S-G.4b Late delivery screens + penalty debit note (dev A) 1582639 [x]
- S-G.5 Unit conversion on receipts + PO print (dev A) 6be5380 [x]
- S-G.6 Promotions, birthday, early access domain (dev B) d8ffcde [x]
- S-G.7 Promotions screens + seed (dev B) 1af6d86 [x]
- S-G.8 Promotions + early access at the till (dev B) 01c5a63 [x]
- S-G.9 Promotions on web orders (dev C) f74de68 [x]
- S-G.10 Birthday + early access screens (dev C) 9aabbb6 [x]
- S-G.11 Similar item when sold out, web (dev C) cad5da6 [x]
- S-G.12 Similar item at the till (dev B2) c444c5e [x]
- S-G.13 E-receipt by WhatsApp/email (dev B) 7d544c0 [x]
- S-G.14 UPI/QR tender at the till (dev B) efc1b4d [x]
- S-G.15 Customer service cases (dev C) 5b277ad [x]
- S-G.16 Opening stock screen (dev C) 69eae9c [x]
- S-G.17a Reverse a movement (dev C) d21f112 [x]
- S-G.17b Stock ageing report (dev C) 0a068c3 [x]
- S-G.18 Five morning numbers on Today (dev B) c1eae05 [x]
- S-G.19 Scheduled reports (demo) (dev B, reassigned) b5dde8b [x]
- S-G.20 Audit trail with before/after (dev A) 2e14594 [x]
- S-G.21 E2E wave G (test writer) cf63d43 [x]
- S-G.22 Republish Pages + user approval (gh-pages f22fb77; approved 2026-12-13) [x]

## Module census (user request 2026-12-12: research every module/sub-module of reference ERPs, check past phases, then continue)
- R.1 Procurement census + ENZI match (sonnet) [x]
- R.2 Inventory census + ENZI match (sonnet) [x]
- R.3 Sales & distribution census + ENZI match (sonnet) [x]
- R.4 Warehouse census + ENZI match (sonnet) [x]
- R.5 Production census (Phase 5 input) (sonnet) [x]
- R.6 Finance census (Phase 6 input) (sonnet) [x]
- R.7 Platform / cross-cutting census (masters, admin, HR, integrations) (sonnet) [x]
- R.8 Gap plan: P1 gaps in phases 1–4 → fix tasks; Phase 5 plan from R.5 (orchestrator; docs/benchmark/census/README.md) [x]

## Phase 5 — Production and Quality (after wave G; plan from docs/benchmark/census/production.md)
- Plan Phase 5 tasks (planner; census top-up blocked — pages only) [x]
- S5.1 Making access, nav, links, attention kinds, domain export (A) 331b5a1 [x]
- S5.2 Tech pack domain (A) b9d0fed [x]
- S5.3 Cost sheet domain (A) bc07062 [x]
- S5.4 Materials in the ledger (B) fcf0954 [x]
- S5.5 Sample stage and tech-pack version (A) 63e290a [x]
- S5.6 Production order domain (C) 5894f79 [x]
- S5.7 Inspection domain with AQL (B) fb47a9a [x]
- S5.8 Tech pack screens (A) 3a551d6 [x]
- S5.9 Cost sheet tab and style link (A) d0e5f60 [x]
- S5.10 Issue materials through the ledger (C) 9230001 [x]
- S5.11 Production orders: data, list, create (C) ce4546f [x]
- S5.12 Production order detail: stages, T&A, late (C) 743985b [x]
- S5.13 Inspection screens (B) 515b3ac [x]
- S5.14 Final inspection gate on receipts (B) 4019fc1 [x]
- S5.15 Close-out: consumption vs plan (C) 220ccf7 + 9fa674c [x]
- S5.16 Factory scorecard + weekly report hook (A) 263f281 + dced5ef [x]
- S5.17 Making attention items (A) 9dd9099 [x]
- S5.18 Search covers Making (B) 2c78941 [x]
- S5.21 Colour-specific BOM lines on tech packs + cost sheet per colour (ADR-052) (A) 82bfaa0 [x]
- S5.7a AQL 4.0 small-lot rows corrected from ENZI-ERP-V1 table (ADR-049 addendum 1) (B) f574ae8 [x]
- S5.7b Port inspection judgement (suggested result, missing items) from ENZI-ERP-V1 (B) 520a63f [x]
- S5.19 E2E Making (test writer) f32df57 [x]
- S5.20 Republish Pages + user approval (gh-pages f4421d9; approved 2026-12-14) [x]

## Phase 6 — Finance (plan from docs/benchmark/census/finance.md)
- Plan Phase 6 tasks (research top-up docs/benchmark/census/finance-topup.md) [x]
- S6.1 Money access, nav, links, attention kinds, domain export (A) 90c459c [x]
- S6.2 Money units and FX (B) e3e86e8 [x]
- S6.3 Books, chart, fiscal calendar, period rules (C) cb25d7d [x]
- S6.4 Journal core (A) e6068e6 [x]
- S6.5 Landed cost allocation (B) 2dd14bd [x]
- S6.6 Stock valuation and COGS (B) 2db6199 [x]
- S6.7 Posting rules: buying (A) dee7856 [x]
- S6.8 Posting rules: selling (C) f8bf7c7 [x]
- S6.9 Posting rules: stock and intercompany (B) 366b224 [x]
- S6.10 Payables and payment-run domain (C) 26afe90 [x]
- S6.11 Money data layer, books screens, seeds (A) 84779ae [x]
- S6.12 Journals screens and trial balance (A) 9e02424 [x]
- S6.13 Posting runner, exceptions, Money overview (B) 24c5edd [x]
- S6.14 Periods screen (C) f9deb08 [x]
- S6.15 Supplier bank verification (A) 401de4f [x]
- S6.16 Payables screen: due, ageing, credits, GRNI (C) 9cee190 [x]
- S6.17 Payment runs screens (C) 54e6245 [x]
- S6.18 Landed cost and stock value screens (B) b5d2118 [x]
- S6.19 Intercompany screen, adviser confirmation, customs seed (B) 603b966 [x]
- S6.20 Store money: day close, deposits, gateway settlement (C) a8100d9 [x]
- S6.21 Statements: P&L pack, balance sheet, scheduled report (A) a890043 [x]
- S6.22 Liabilities and retention export (A) 9ffbf7b [x]
- S6.23 Money attention items and search (B) a2a8603 [x]
- S6.24 E2E Money (test writer) 49af86f [x]
- S6.25 Republish Pages + user approval (gh-pages 3659ab5; approved 2026-12-15) [x]

## Back-office initiative (BMAD, ADR-065/066; replaces Phases 6c and 6d — S6C.*/S6D.* mapped into epics)
Spec: docs/bmad/initiative-back-office.md · flows: docs/bmad/ux-flows.md · research: docs/benchmark/census/ginesys/, bigcapital/
- Research: Ginesys demo videos (frames + transcript), procurement research, Bigcapital finance study, gap matrix (133 rows) [x]
- UX flow design (Fable) and initiative with 28 epics + founder questions Q1–Q15 [x]
- Founder answers: B2B yes; own website + stores only; CSV + Save as PDF; stage split across jobbers allowed; rest demo defaults [x]
Thread A — founder's test thread (order → stock → buy → make → deliver)
- E1 Product hierarchy + named attributes per department (S6C.1, S6C.2) [x] f1ca51b (approved 2026-12-17)
  - E1.1 Hierarchy domain (division/section/department schemas, path, retire rule) [x] 42ed62c
  - E1.2 Field catalogue + founder field definitions + value checks [x] 5740e85
  - E1.3 Seed (2 divisions, 5 sections, 11 departments) + data layer [x] e037899
  - E1.4 Product setup screen: hierarchy and department defaults [x] b1c2c55
  - E1.5 Product setup screen: founder fields [x] 79750b3
  - E1.6 Style form and detail by department [x] 462734e
  - E1.7 Stock report "By product level" [x] 661dabf
  - E1.7a Styles list: level filters, field filter, columns, setup link [x] c30d435
  - E1.8 Per-SKU values on the SKU page [x] dd53fd1
  - E1.9 E2E and Pages publish [x] f1ca51b (gh-pages 838fcc5)
- E8 Editable chart of accounts + store P&L (ADR-068) [x] 7a55fc7 (approved 2026-12-18)
  - E8.1 Chart domain: sub-types, account records, rules [x] 5bc5ba1
  - E8.2 Chart-aware journal, statements, store P&L function, store tag [x] 1a2274e
  - E8.3 Chart seed (45 accounts) and data layer [x] 69b9530
  - E8.4 Posting runner: live chart, store tags, all-lines refusal [x] 1c2a381
  - E8.5 Reports and trial balance on the live chart [x] eb1fe18
  - E8.6 Chart of accounts screen [x] 7edfb79
  - E8.7 Store P&L report [x] d9d0f53
  - E8.8 Manual journal: live accounts, store per line [x] 9ac5330
  - E8.9 E2E and publish [x] 7a55fc7 (gh-pages 51ac41e)
- E11 Suggested buys (ADR-069) [x] approved 2026-12-18
  - E11.1 @enzi/ui Checkbox + DataTable row selection [x] 7ebf882
  - E11.2 Domain: reorder levels + suggestion engine [x] 335ab4af
  - E11.3 Domain: overrides + draft POs from ticked lines [x] 2e6a6e3f
  - E11.4 Seed + data layer (useSuggestedBuys) [x] 000f9f4
  - E11.5 Suggested buys screen + nav [x] 7fa2087
  - E11.6 Reorder levels page [x] 4eeb11c
  - E11.7 Replenishment uses Checkbox selection [x] 940cb251
  - E11.8 E2E and publish [x] e5359f5
- E16 Stage list on the style + multi-level BOM, shrinkage, MTO/MTS (S6D.1, S6D.2; ADR-070..072) approved 2026-12-19 [x]
  - E16.1 Domain: BOM module, shrinkage, semi-finished kind [x] 96bd048
  - E16.2 Domain: stage lists on the style [x] 5161f8d
  - E16.3 Domain: production order follows its stage list [x] 96c271e
  - E16.4 Domain: make-to-order / make-to-stock [x] 55bc7d4
  - E16.5 Domain: cost sheet + consumption plan use explode [x] 0fd53b4
  - E16.6 Seed: printed panel, ink, hoodie BOM, Pace Tee alternate list [x] (epic approved 2026-12-19)
  - E16.7 Tech pack: shrinkage, semi-finished lines, exploded cost sheet [x] b28ab03
  - E16.8 Material form: semi-finished items [x] (epic approved 2026-12-19)
  - E16.9 Style detail: stage lists [x] (epic approved 2026-12-19)
  - E16.10 Production screens follow the order's stages [x] (epic approved 2026-12-19)
  - E16.11 Plan production: stage list, made to order or stock [x] (epic approved 2026-12-19)
  - E16.12 Order detail: raw materials, Made for [x] (epic approved 2026-12-19)
  - E16.13 Close-out uses exploded materials [x] (epic approved 2026-12-19)
  - E16.14 E2E and publish [x] (epic approved 2026-12-19)
- E17 BOM shortage feeds Suggested buys built and merged 2026-12-19 (epic gate green) [x] approved 2026-12-19
- E18 Production order with stage board per jobber, job-work challan, jobber bill (S6D.3–S6D.5) built and merged 2026-12-19 (epic gate green) [x] approved 2026-12-19
- E19 WIP value, stuck-WIP clearance, cost sheet to MRP (S6D.6–S6D.8): plan docs/bmad/epics/e19-wip-cost-sheet.md (5 stories, 12 pts, no new account), FQ1-FQ11 with the founder: plan approved with defaults FQ1-FQ11 2026-12-19; all 5 stories merged 2026-12-20 (main 3171a966); epic gate green 2026-12-21 (domain 10,250; web 13,360 in 6 chunks; lint; typecheck; e2e 20/20) [x] approved 2026-12-21
- E25 Deliver as an action on the order: planned together with E26, see Thread D [ ]
Thread B — masters and buying controls
- E2 Tax master: HSN, ITC, bulk update with effective date (S6C.7) [x] approved 2026-12-19
- E3 Company, site and GSTIN settings, GST accounts mapped automatically [x] approved 2026-12-19
- E4 Batch, serial, expiry, fabric roll/lot/shade (S6C.5) built and merged 2026-12-19 (rolls only; serial and expiry cut) [x] approved 2026-12-19
- E5 CSV import/export, saved lists, copy (S6C.3, S6C.4): planned 2026-12-23 (docs/bmad/epics/e5-csv-saved-lists.md, 6 stories, 13 pts, ADR-218 to ADR-222, FQ1-FQ7); plan approved with defaults 2026-12-24; built and merged 2026-12-24 (PR 7, fec46d75; track gate green) [x] approved 2026-12-24
- E6 GS1 barcodes, labels, item images (S6C.6, S6C.10): plan approved with defaults FQ1-FQ10 2026-12-19; built on track-i, merged 2026-12-21 (epic gate green: domain 10,291; web 5,127; lint; typecheck; e2e 9/9); approved 2026-12-21 [x]
- E7 Bundles, conversion and split (S6C.8, S6D.9): planned 2026-12-22 on track-i (docs/bmad/epics/e7-bundles-conversion.md, 5 stories, 12 pts, ADR-140 to ADR-143, FQ1-FQ11); plan approved with defaults 2026-12-22; built 2026-12-22 on track-i, merged to main at 952779fa (track gate: domain 10,661, web 13,944, lint, typecheck, build, e2e 13/13; main gate after rebase on E22: money/stock/warehouse web 3,872, domain finance/stock 2,345, lint, typecheck, build, e2e 10/10); approved 2026-12-23 [x]
- E9 Opening balances + stock adjustments to shrinkage; month close checklist page built and merged 2026-12-19 (epic gate green) [x] approved 2026-12-19
- E10 Supplier onboarding/KYC + MSME 45-day due date + scorecard standing [x] approved 2026-12-19
- E12 Open-to-buy budget on the PO; approval delegation + phone approval built and merged 2026-12-19 [x] approved 2026-12-19
- E13 Payables controls: advances, tolerance, duplicate check, DN/CN matching, vendor credit apply/refund, packing-list scan receipt: built on track-b, merged 2026-12-21 (epic gate green: domain 10,579; web 8,760; lint; typecheck; e2e 15/15); FQ10 retires "Mark as settled" on DNs; approved 2026-12-21 [x]
- E14 Services and expenses: service PO, bill without PO, direct expenses built and merged 2026-12-20 (epic gate green; budget % rounding fix included) [x] approved 2026-12-20
- E28 Size curve and store split on receipt built and merged 2026-12-20 (epic gate green: domain 10,250, web 13,342, lint, typecheck, e2e 14/14) [x] approved 2026-12-21
Thread C — statutory and finance depth
- E20 TDS on purchases and job work: planned 2026-12-22 on track-b (docs/bmad/epics/e20-tds.md, 9 stories, 17 pts, ADR-187 to ADR-189, FQ1-FQ10); plan approved with defaults 2026-12-22; built 2026-12-23 on track-b, merged to main via PR #5 at 12f06928 (track gate: domain 10,896, web 14,136, lint, typecheck, e2e 19/19; CI pass; main spot check money payables/payment-runs/opening/tds 257/257); follow-ups: run dialog labels jobber bill "Invoice", overdue jobber bills raise no attention item, sweep DataTable page reset; approved 2026-12-23 [x]
- E21 Transfer documents between own GSTINs + e-way bill fields: plan approved with defaults FQ1-FQ8 2026-12-21 (track/b-e21, docs/bmad/epics/e21-gstin-transfer-ewaybill.md); built on track-b, merged 2026-12-21 (epic gate green: domain 10,347; web 5,885; lint; typecheck; e2e 20/20); approved 2026-12-21 [x]
- E22 Reporting depth incl. inventory turns (S6C.9), cash flow, GST summary: planned 2026-12-22 (docs/bmad/epics/e22-reporting-depth.md, 7 stories, 13 pts, ADR-213 to ADR-217, FQ1-FQ8); plan approved with defaults 2026-12-22; built 2026-12-22 on main (E22.1-E22.7, last 5d8234bd, gate fix 94a976ff; gate: domain 10,706, web 13,865/13,869 with 3 load timeouts passing alone, lint, typecheck, build, e2e 16/16); approved 2026-12-23 [x]
- E23 Bank and cash with reconciliation: planned 2026-12-23 (docs/bmad/epics/e23-bank-reconciliation.md, 12 stories, 24 pts, ADR-223 to ADR-227, FQ1-FQ8); plan approved with defaults 2026-12-24; built on track-b, merged 2026-12-24 (PR 8, 3fc5f5ee); approved 2026-12-25 [x]
- E24 Controls: lock by module, editable roles, import mapper, saved views, unrealised FX: planned 2026-12-23 (docs/bmad/epics/e24-controls.md, 8 stories, 13 pts, ADR-228 to ADR-232, FQ1-FQ8); plan approved with defaults 2026-12-24; built and merged 2026-12-24 (epic gate green) [x] approved 2026-12-24
Thread E — storefront (last)
- E29 Basic ENZI customer website from the brand material (Zara/H&M/HRX/Puma as pattern references) (planned: docs/bmad/epics/e29-customer-website.md, 9 stories, 17 points; plan approved with defaults 2026-12-27; last) [ ]
Thread D — B2B (founder: in scope)
- E26 B2B receivables: planned with E25 2026-12-26 (docs/bmad/epics/e25-e26-b2b.md, 12 stories, 25 pts); after E35; plan approved with defaults 2026-12-27 [ ]
- E31 Stock and money fixes from ENZI-ERP-V1 review 4 (supplier return moves stock, replenishment counts open transfers, control accounts, reject invoice, store returns inspected, landed cost on sold goods): plan approved 2026-12-25; built and merged; epic gate green 2026-12-25 on add9d44f (domain 11,315; ui 490; web 14,985, 3 timeouts under load passed alone; lint; typecheck; e2e 229, one test wait fixed; pages 2); approved and published 2026-12-26 [x]
- E32 Quality control: planned 2026-12-26 (docs/bmad/epics/e32-quality-control.md, 8 stories, 19 pts, ADR-245, FQ1-FQ5); plan approved with defaults 2026-12-26; built and merged; epic gate green 2026-12-26 (domain 11,437; ui 490; web 15,159; e2e 230; pages 2); approved and published 2026-12-26 [x]
- E34 Buying and making top-up: planned 2026-12-26 (docs/bmad/epics/e34-buying-making-topup.md, 8 stories, 14 pts); includes the fix for closing an order whose fabric was issued by roll; plan approved, built and merged 2026-12-27; full run green after one test date fix; approved and published 2026-12-27 [x]
- E33 Incoming shipments: planned 2026-12-26 (docs/bmad/epics/e33-incoming-shipments.md, 11 stories, 22 pts); after E34; plan approved with defaults 2026-12-27 [ ]
- E35 Store and sales top-up: planned 2026-12-26 (docs/bmad/epics/e35-store-sales-topup.md, 8 stories, 14 pts); plan approved, built and merged 2026-12-27; full run green after one test date fix; approved and published 2026-12-27 [x]
- E30 Page kit: catalogue, RecordGate, ListScreen, useZodForm/FormScreen, SimpleTable + lint rule, pilot (docs/bmad/epics/e30-page-kit.md, 6 stories, 11 pts): plan approved with defaults FQ1-FQ2 2026-12-21; all 6 stories merged (pilot a509b18b); epic gate green 2026-12-21 (ui 490; web 13,808; lint; typecheck; build; e2e 17/17); approved 2026-12-22 [x]
- E27 Franchise and marketplace sales — N/R (founder: own website and stores only) [x]

## Phase 7 — HR and payroll (user decision 2026-12-12, ADR-036 addendum 1)
- E39 Staff and payroll (planned: docs/bmad/epics/e39-staff-and-payroll.md, 10 stories, 22 points; approved 2026-12-27; E39.1 in build beside the end of E33) [.]
- Money pages: one amount style with commas on ageing, payables, journals, trial balance, ledger (statements have it since 2026-12-27; CSV stays plain) [ ]
