# To-do

Markers at END of line: `[ ]` pending · `[.]` ongoing · `[x]` done.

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
- S1.16.2 Demo deploy (GitHub Pages, ADR-029) + user approval (published; awaiting user approval) [.]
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
