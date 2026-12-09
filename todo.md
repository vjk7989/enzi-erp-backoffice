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
- Ginesys module feature inventory (sonnet) [.]
- CodeCanyon shortlist + 47 reference screenshots [x]
- Design system spec docs/design-system.md (Fable) [x]
- Architecture ADR-013..023 [x]
- Phase 1 plan: foundation tasks [x]
- Phase 1 plan: Procurement screens (after Ginesys) [ ]

## Phase 1 — T1.1 Design system (dev A)
- S1.1.1 Tokens + formatters [ ]
- S1.1.2 Primitives [ ]
- S1.1.3 Display composites [ ]
- S1.1.4 Navigation + overlays [ ]
- S1.1.5 DataTable [ ]

## Phase 1 — T1.2 Domain + data (dev B)
- S1.2.1 @enzi/domain + masters [ ]
- S1.2.2 Repository port + local adapter [ ]
- S1.2.3 Query layer + session + permissions [ ]
- S1.2.4 Master seed data [ ]

## Phase 1 — T1.3 App shell (dev C)
- S1.3.1 Root layout, fonts, console shell [ ]
- S1.3.2 Page header, placeholders, sign-in [ ]
- S1.3.3 Demo controls [ ]
