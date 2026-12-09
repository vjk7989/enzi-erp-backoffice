# Hand-off

**Updated:** 2026-12-10 — end of Phase 0 (foundation)

## State
- Rules frozen in `CLAUDE.md` (R1–R10). Plan `docs/plan.md`. ADR-001..011.
- `main` @ GitHub `vjk7989/enzi-erp-backoffice` (public): pnpm + turbo monorepo, `apps/web` (Next.js 16.5, React 19), `packages/ui` (`@enzi/ui`: shadcn new-york on Tailwind v4, OKLCH tokens light/dark, Button/Input/Card/Badge), `.github/workflows/ci.yml` (affected-only, frozen).
- Local gate green: 131 tests (126 ui + 5 web), `turbo run lint typecheck test build --force` 7/7. CI invariant script 67/67.

## In flight
Nothing. Repo made public 2026-12-10 (user's choice) to unblock Actions. CI green: run 48397786327 (code) 7/7 tasks, 0 cached, 15 s; run 48397967764 (docs only) 0 tasks, proving affected-only.

## Next step
**Hold.** The user said: do not start building the ERP until they say so. Wait for their resources, sources of truth and design system details. Then: ingest sources (Firecrawl → `sources/`), write Phase 1 in `docs/plan.md`, add sub-tasks to `todo.md`, run the pipeline (R2).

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
- Merge CI-affecting branches after the lockfile exists on main (pnpm/action-setup reads `packageManager`).
- `@enzi/ui` is source-only; apps consume it via `transpilePackages`.

## Commands
- gate (local, low RAM): `nice -n 19 pnpm turbo run lint typecheck test build --force --concurrency=1` (ADR-026) · dev: preview "web" from .claude/launch.json — never while a gate runs
- worktree: `wt switch --create <branch> --base main --no-cd --no-hooks --format json`
- merge (from the worktree): `wt merge main --yes --no-hooks --no-squash`, then `git push origin main`
