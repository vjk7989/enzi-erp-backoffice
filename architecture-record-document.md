# Architecture Record Document

Append-only. To change a decision, add a new ADR that supersedes the old one.

## ADR-001 Agent pipeline and model roles — 2026-12-10 — Accepted
Opus orchestrates and plans; Sonnet `lean-developer` agents build; a separate Opus `lean-test-writer` writes edge-case tests for every sub-task from diff + AC only; Haiku `lean-test-runner` runs them in parallel and summarizes. Red stops related work until fixed. Rules frozen in CLAUDE.md.
Why: user's standing rules; each model on the work it is best value for; deterministic process.

## ADR-002 Monorepo: pnpm workspaces + Turborepo — 2026-12-10 — Accepted
`apps/web` (Next.js) and `packages/ui` (design system). Turborepo gives task caching and `--affected` runs.
Why: reusable design-system package; CI checks only what changed. Alternatives: single app (no reuse boundary), Nx (heavier).

## ADR-003 Frontend: Next.js App Router + TypeScript strict, Node 22 — 2026-12-10 — Accepted
Why: user preference; server components fit data-heavy ERP screens; strong agent familiarity.

## ADR-004 Design system: shadcn/ui (Radix + Tailwind v4) in `@enzi/ui` — 2026-12-10 — Accepted
Own tokens as CSS variables in `tokens.css`; components owned in-repo; data tables via TanStack Table when first needed.
Astryx (Meta, astryx.atmeta.com) evaluated: rich ERP-friendly set (Table hooks, AppShell, PowerSearch, TransferList) but in Beta, built on StyleX with exact Core version pins; mixing it with Tailwind needs CSS layer bridging. Rejected for now to avoid two style systems and beta churn. Revisit if the user prefers it.

## ADR-005 CI: one frozen GitHub Actions workflow, affected-only — 2026-12-10 — Accepted
`turbo run lint typecheck test build --affected` with full git history and cached turbo artifacts; concurrency cancels stale runs. Feature work never edits the workflow.
Why: user asked that each change only builds/tests the parts it touches and the pipeline is not rebuilt per change.

## ADR-006 Worktrunk worktrees for parallel developers, local merge then push — 2026-12-10 — Accepted
Each parallel developer works in its own `wt` worktree; orchestrator merges green branches one at a time with `wt merge main` and pushes `main`. CI red on `main` counts as red under R2.
Why: isolated diffs, one clean commit per sub-task. Fallback: `git worktree`.

## ADR-007 Testing: Vitest + React Testing Library — 2026-12-10 — Accepted
Unit/component tests in each package. Playwright e2e is added only when the first end-to-end flow exists (YAGNI).

## ADR-008 Source ingestion tools — 2026-12-10 — Accepted
Firecrawl (keyless CLI or `firecrawl-local`, no key in repo; AGPL tool used externally, not linked into app code) to turn source-of-truth pages into markdown under `sources/`; `agent-reach` for read-only GitHub/YouTube/social; `agent-desktop` for desktop GUI sources.

## ADR-009 Variant props fall back to the default at runtime — 2026-12-10 — Accepted
Button/Badge (and future cva components) map a variant or size outside the variant map to `undefined`, so defaults apply. ERP data (statuses) may reach a variant prop untyped; an unknown value must never render an unstyled element. Found by the Opus edge-case tests in S0.2.2.

## ADR-010 Merge with `wt merge main --no-squash` — 2026-12-10 — Accepted
Supersedes the merge command in ADR-006. Keeps one commit per sub-task on `main` (wt's default squash would collapse a task's sub-tasks into one commit).

## ADR-011 Line endings LF via `.gitattributes` — 2026-12-10 — Accepted
`* text=auto eol=lf`: Windows dev machine, Linux CI; avoids CRLF diffs and shell-script breakage.

## ADR-012 Repository is public — 2026-12-10 — Accepted
User's decision, to run GitHub Actions without a billing block. Consequence: never commit secrets, real customer data or licensed source material; `sources/` content must be checked before commit (R10).
