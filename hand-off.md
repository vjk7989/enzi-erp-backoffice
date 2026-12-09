# Hand-off

**Updated:** 2026-12-10 — wave 1 merged; wave 2 in flight

## State
- Rules frozen in `CLAUDE.md` (R1–R10). Plan `docs/plan.md`. ADR-001..011.
- `main` @ GitHub `vjk7989/enzi-erp-backoffice` (public): pnpm + turbo monorepo, `apps/web` (Next.js 16.5, React 19), `packages/ui` (`@enzi/ui`: shadcn new-york on Tailwind v4, OKLCH tokens light/dark, Button/Input/Card/Badge), `.github/workflows/ci.yml` (affected-only, frozen).
- Local gate green: 131 tests (126 ui + 5 web), `turbo run lint typecheck test build --force` 7/7. CI invariant script 67/67.

## In flight
Wave 1 merged to main (1,667 tests green): POs, receipts, suppliers, materials, contracts, requisitions, quotes (compare/award), samples (2-slot approval), demo user switcher, reset demo data.
Wave 2 worktrees (same developer agents continued via SendMessage):
- p1-inv (dev A): S1.17.1 integration (shared master hooks, subpath imports, localToday everywhere, PO-backed supplier performance, sample gate, PO prefill from quote/requisition) → S1.12 invoices (3-way match) → S1.13 returns & notes
- p1-rep (dev B): S1.14.1 Buying reports + CSV export
- p1-today (dev C): S1.15 attention engine, Today, Needs attention, Buying overview, global search

## Next step
Per sub-task: Opus edge tests → Haiku gate (--concurrency=1) → commit per sub-task → rebase → gate → wt merge --no-squash → push. Then wave 2 (invoices, returns, reports, Today/attention/overview/search), Playwright flows, Vercel preview, report to user for approval.

## Resources
cpu 16 logical | ram 15.4 GB | GTX 1650 4 GB | developers 3 | heavy jobs at once 1

## Tools
present: git, gh (vjk7989), node 22.18, pnpm 9.15.9, wt 0.67.0, trail, graphify, headroom, agent-reach, agent-desktop, cargo
missing: graft (fallback: trail), firecrawl (fallback: `npx -y firecrawl-cli@latest`, keyless), winget unavailable

## Gotchas
- Worktrunk latest needs rustc 1.99; local rustc 1.95 → pinned `worktrunk 0.67.0`.
- `wt` lives in `G:/cargo/bin` (not on PATH by default): `export PATH="/g/cargo/bin:$PATH"` in Git Bash.
- No low-priority wrapper in repo; Haiku runner uses `nice -n 19`.
- CI invariants: `python scripts/check_ci_workflow.py` must pass after any approved CI change.
- Old merged worktree folders (p1-ui, p1-data, p1-shell, s0-foundation…) were not removed by wt on Windows; clean with `git worktree prune` after checking `git worktree list`.
- Merge CI-affecting branches after the lockfile exists on main (pnpm/action-setup reads `packageManager`).
- `@enzi/ui` is source-only; apps consume it via `transpilePackages`.

## Commands
- gate (local, low RAM): `nice -n 19 pnpm turbo run lint typecheck test build --force --concurrency=1` (ADR-026) · dev: preview "web" from .claude/launch.json — never while a gate runs
- worktree: `wt switch --create <branch> --base main --no-cd --no-hooks --format json`
- merge (from the worktree): `wt merge main --yes --no-hooks --no-squash`, then `git push origin main`
