# Hand-off

**Updated:** 2026-12-10 — Phase 0 setup

## State
Rules frozen (CLAUDE.md), plan (docs/plan.md), todo, ADR-001..008 written. Repo initialised locally.

## In flight
Phase 0 foundation sub-tasks (see todo.md).

## Next step
Finish Phase 0, then wait for the user's ERP brief (modules, sources of truth, design details).

## Resources
cpu 16 logical | ram 15.4 GB (3.6 free at probe) | GTX 1650 4 GB | developers 3 | heavy jobs at once 1

## Tools
present: git, gh (vjk7989), node 22.18, pnpm 9.15.9, trail, graphify, headroom, agent-reach, agent-desktop, cargo
missing: graft (fallback: trail), firecrawl (fallback: `npx -y firecrawl-cli@latest`, keyless), winget unavailable

## Gotchas
- Worktrunk latest needs rustc 1.99; local rustc 1.95 → pinned `worktrunk 0.67.0`.
- `wt` lives in `G:/cargo/bin` (not on PATH by default): `export PATH="/g/cargo/bin:$PATH"` in Git Bash.
- No low-priority wrapper in repo; Haiku runner uses `nice -n 19`.
- CI invariants: `python scripts/check_ci_workflow.py` must pass after any approved CI change.

## Commands
- `pnpm install` · `pnpm turbo run lint typecheck test build` · `pnpm turbo run test --filter=@enzi/ui`
- worktree: `wt switch --create <branch> --no-cd --no-hooks --format json` · merge: `wt merge main --yes --no-hooks --no-squash`
