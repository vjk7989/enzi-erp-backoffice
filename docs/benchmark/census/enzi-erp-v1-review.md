# Review: Cloudspears-Nik/ENZI-ERP-V1 (2026-12-13)

Read-only review (gh api; no code run). It is a separate vendor build ("ENZI-2") for the same client, from the same sources (requirements v2.0, intro deck, discovery answers).
- Stack: NestJS/Fastify, Postgres 16 + RLS, Drizzle, pg-boss, React/Vite console, Expo mobile. Not our stack.
- No license file, but the user owns it and allows reuse (ADR-052 addendum 1). We port pure logic and rules; framework code is rewritten for our stack. Client-facing rules that differ from approved modules are confirmed with the user.
- Mature (≈9,900 commits, last 2026-12-13). Release 1 there = procurement, QC, production, logistics, finance; selling later.

## Useful (taken as ideas)
| Item | Their source | Us | Action |
|---|---|---|---|
| Colour-specific BOM lines (optional colourway per line) | docs/decisions/enzi-decisions.md DEC-189 | Missing (tech pack BOM is per style) | Phase 5: S5.21 |
| Production rules BR-B3-01..15 | docs/requirements/B3-manufacturing/brd.md | Mostly covered by ADR-045..050 | Checklist (below) |
| Finance rules BR-E1-01..20 + design notes (payment runs/bank files, landed cost, match/GRNI, cost revaluation) | docs/requirements/E1-finance-subledger/brd.md, docs/design/fin-*.md, fn*.md | Phase 6 not started | Phase 6 planning input |
| Workforce rules BR-E2-01..14 | docs/requirements/E2-workforce/brd.md | Phase 7 not started | Phase 7 planning input |

### B3 checklist against our Phase 5
- Stage never exceeds the stage before (BR-B3-05) — have (ADR-048).
- Progress records who and the source (BR-B3-06) — have who; "source" (factory report) implied by ADR-048.
- Packing/dispatch ≤ released (BR-B3-10) — have, as the final-inspection receipt gate (ADR-050).
- No subcontracting; only contracted sites (BR-B3-11) — matches 4.4.
- Leftover fabric stays ENZI-owned at the factory (BR-B3-14) — have (ADR-047).
- Unreleased rolls cannot be allocated (BR-B3-03) — true for roll-tracked fabric since E4 (ADR-137): rolls post awaiting inspection and only passed rolls can be issued. Fabric received without rolls still posts straight to ready stock (ADR-136, FQ4).
- Batch-to-roll trace (BR-B3-08) — out of scope (P3), unchanged.

### Phase 6 rules to carry into planning
Supplier bank change needs a second person + alert (BR-E1-06); bank file generated once, generate ≠ execute permission (BR-E1-05); hold invoices that don't match PO/receipt (BR-E1-03); advance/balance per PO payment schedule (BR-E1-04); landed cost freight by weight, duty by value, recoverable IGST excluded (BR-E1-07); estimated COGS flagged until the invoice (BR-E1-08); realised vs unrealised FX separate lines (BR-E1-11); no reopening a period once a later one closed (BR-E1-15); store day-close variance, gateway payout reconciliation, store credit and points as liabilities (BR-E1-12/13/18); 8-year retention; tax/transfer-pricing values stay labelled placeholders until advisers confirm (BR-E1-10).

### Phase 7 rules to carry into planning
Field allowance per trip with a hard cap, founder-only top-up (BR-E2-06); a missing punch keeps both times with an owner and due date (BR-E2-03); a paid payroll period is locked, corrections are linked adjustments later (BR-E2-09); salary visible to founder and HR only, finance sees totals without names (BR-E2-10); punching for someone else impossible (BR-E2-12); payroll bank file generated once; contract end, visa and probation reminders.

## Their decisions that touch approved modules (need the user's call; not changed)
- Offline POS: answer 8.4 says nothing offline; their C-1/DEC-22 makes offline billing a per-store policy. We follow 8.4.
- Refund for prepaid web orders: their DEC-23 default store credit, original tender available. Ours: refund to store credit (ADR-034).
- Invoice number format `M1A/27-28/000001` (terminal code + FY) — DEC-88(a1).
- No hand entry of SKU at the till; a store sells only in its entity's currency; admin grants need four-eyes; invites valid 24 h — DEC-88.
- Integration assumptions (not client answers): Razorpay + MSG91, Tally/Zoho (IN) and Xero (SG), Shiprocket.

## Not useful
Their framework code (other stack — port logic instead), synthetic seed data, multi-tenant RLS, simulation, agent process, UI (we have our own design system).

## Screen reuse check (2026-12-13, user asked to integrate the screens directly)
Their apps/web is a Vite + react-router SPA, a thin client over the NestJS/Postgres API: every page calls a generated OpenAPI client, uses `t()` ids for every string, `useCan` permission keys, ETag writes and their own UI kit. Business decisions live on the server. Estimated 10–20 % of page code is reusable; data layer, router, strings and components need rewriting, and the pages assume a server this static demo does not have. So pages are used as **layout and state specs**, and their **server rules and tests** are ported as domain code and test vectors:
| Our sub-task | Their source (spec / logic) |
|---|---|
| S5.13 inspections | pages/quality/InspectionPage, ResultForm, ScheduleForm, SubmitDialog, SuggestedResult (layout); packages/supply-chain-qc/src/qc/judgement.ts, defect-limits.ts, aql.ts tests (logic, test vectors) |
| S5.11/S5.12 production orders | pages/production/* (layout); apps/web/src/lib/production.ts `planOf`, supplied-items checklist kinds; production-orders.ts rules (spec) |
| S5.15 close-out | qc/final-rejection.ts, dispositions.ts (spec) |
| S5.16 factory scorecard | pages/procurement/ScorecardPage + its server calculation (spec) |
| Phase 6 finance | pages/finance/*, packages/finance, inventory-logistics ledger/cost-revaluation.ts — read at Phase 6 planning |
Nothing to port for tech packs (S5.8/S5.9): in their app a tech pack is only an attachment. A local shallow clone for developers: C:\Users\vijay\AppData\Local\Temp\claude\s\629899816019\scratchpad\enzi-erp-v1 (read only; never run).

## Running it locally (2026-12-13)
Ran under Kiri 0.3.2 (Docker Desktop's engine would not start: stale socket files in its run folder). Clone in the session scratchpad; Postgres + S3 containers (`enzi2-*`) left running under Kiri; API and web stopped. Seeded with their simulator (`launch-small` + parts of B1/B2/B3). 32 screenshots at 1440 px in `sources/benchmark/enzi-erp-v1-screens/` (gitignored) with `index.md`. Real data on: styles, style detail, inspections list + detail, purchase orders list + detail. Layout only (empty states/forms): production orders list + new, scorecard, rework, corrective actions, QC masters, finance (books, journals, payment runs, periods, supplier invoices, schedules, commitments), stock, reports, Today.
Inspection detail order (layout spec for S5.13): facts (state, check, place, material, sampling plan, lot, sample, scheduled/started/submitted, by) → primary action → what is inspected → results (a correction is a new line; superseded kept) → evidence → suggested result → release and rejection → corrective actions → history (who, what, field changes).
Restart steps and login are in the session scratchpad (`env.sh`, `shots.cjs`, `routes.json`).
