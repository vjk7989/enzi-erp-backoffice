# Hand-off

**Updated:** 2026-12-10 — Phase 1 (Buying / Procurement) complete, awaiting user approval

## State
- Module 1 **Buying (Procurement)** done on main: requisitions (approve/reject/convert), quote requests (record quotes, compare in ₹, award → PO prefill), samples (designer + founder two-slot approval, rounds), purchase orders (lifecycle stepper, founder-only price change after send, sample gate, tolerance), receipts (GRN posting updates PO), supplier invoices (3-way match, approve/hold/pay by role), returns & notes (DN/CNR combined shortfall claim, goods returns), suppliers (hold/release, PO-backed performance), materials (unit conversions, needsSample), contracts (60-day expiry, renew), reports (6 incl. invoice register, CSV with formula-injection guard), Today / Needs attention (owner + deadline per discovery §11.2), Buying overview, global search, demo user switcher, reset demo data.
- Data: browser localStorage via repository port (ADR-015); seed JSON in apps/web/src/data/seed.
- Tests: 2,441 unit/component (domain 719, ui 357, web 1,365) + 20 Playwright flows, all green. Local gate `--force --concurrency=1`.

## In flight
Nothing. Waiting for the user's review/approval of Buying and a decision on the Vercel demo deploy (ADR-019; not deployed yet — needs the user's OK because it publishes a URL).

## Next step
After approval: deploy demo to Vercel (preview), then Phase 2 = Inventory (Stock) per ADR-014: research Ginesys inventory (sources/ginesys/features.md §2), plan T2.x in docs/plan.md, same pipeline.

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
- e2e: `cd apps/web && pnpm e2e` (builds + starts on :3100; workers 1; seed reset once per tab)
- Old merged worktree folders (p1-ui, p1-data, p1-shell, s0-foundation…) were not removed by wt on Windows; clean with `git worktree prune` after checking `git worktree list`.
- Merge CI-affecting branches after the lockfile exists on main (pnpm/action-setup reads `packageManager`).
- `@enzi/ui` is source-only; apps consume it via `transpilePackages`.

## Commands
- gate (local, low RAM): `nice -n 19 pnpm turbo run lint typecheck test build --force --concurrency=1` (ADR-026) · dev: preview "web" from .claude/launch.json — never while a gate runs
- worktree: `wt switch --create <branch> --base main --no-cd --no-hooks --format json`
- merge (from the worktree): `wt merge main --yes --no-hooks --no-squash`, then `git push origin main`
