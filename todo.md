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

## Phase 1+ — ERP (do NOT start until the user says so)
- Receive ERP brief, sources of truth, design details from user [ ]
