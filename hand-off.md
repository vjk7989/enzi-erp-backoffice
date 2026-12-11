# Hand-off

**Updated:** 2026-12-11 — Phase 3 Selling: wave 1 merged, wave 2 in flight

## State
- Module 1 **Buying (Procurement)** done on main: requisitions (approve/reject/convert), quote requests (record quotes, compare in ₹, award → PO prefill), samples (designer + founder two-slot approval, rounds), purchase orders (lifecycle stepper, founder-only price change after send, sample gate, tolerance), receipts (GRN posting updates PO), supplier invoices (3-way match, approve/hold/pay by role), returns & notes (DN/CNR combined shortfall claim, goods returns), suppliers (hold/release, PO-backed performance), materials (unit conversions, needsSample), contracts (60-day expiry, renew), reports (6 incl. invoice register, CSV with formula-injection guard), Today / Needs attention (owner + deadline per discovery §11.2), Buying overview, global search, demo user switcher, reset demo data.
- Data: browser localStorage via repository port (ADR-015); seed JSON in apps/web/src/data/seed.
- Tests: 2,441 unit/component (domain 719, ui 357, web 1,365) + 20 Playwright flows, all green. Local gate `--force --concurrency=1`.

## In flight
Phase 3 Sales & Distribution (plan in docs/plan.md, ADR-034). User approved Buying v2 and Inventory (2026-12-11).
Wave 1 merged: S3.1.1 access + `support` role (Neha Kulkarni / support-demo), S3.1.2 ledger sale kinds + web order domain,
S3.1.3 pricing/GST/invoice numbering, S3.1.4–5 customers/points/store credit/messages.
Wave 2 building (worktrees): p3-customers-ui (S3.2.1–2), p3-orders-ui (S3.2.3), p3-invoices (S3.2.6), p3-till (S3.2.5 + S3.2.7).
Fixed seed customer ids cus-001…cus-040 (001–028 members, 001–006 Founding, 029–040 guests). S3.2.4 (order view + demo order) waits for S3.2.2 + S3.2.3.

## Next step
Edge tests → fixes → gate → merge per sub-task (one heavy job at a time), then S3.2.4, then waves 3–4, S3.5.1 e2e, S3.5.2 republish + approval.
Known follow-ups: template approval still uses its own approveTemplate(); edge tests hard-code `enzi:vN:` storage keys; fabric/trim stock not in the ledger.
Gotchas: subagents that leave background jobs can't send a final report — check their worktree directly; stop them with TaskStop before gating.
On this machine the full web suite can hit vitest "Failed to start forks worker" under load — re-run the named files in isolation.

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
- Memory: run only ONE heavy job (full gate/e2e/build) at a time; devs verify with targeted vitest + lint + typecheck only.
- Developers must not edit *.edge.test.*; spec changes go back to the test writer.
- Old merged worktree folders (p1-ui, p1-data, p1-shell, s0-foundation…) were not removed by wt on Windows; clean with `git worktree prune` after checking `git worktree list`.
- Merge CI-affecting branches after the lockfile exists on main (pnpm/action-setup reads `packageManager`).
- `@enzi/ui` is source-only; apps consume it via `transpilePackages`.

## Commands
- gate (local, low RAM): `nice -n 19 pnpm turbo run lint typecheck test build --force --concurrency=1` (ADR-026) · dev: preview "web" from .claude/launch.json — never while a gate runs
- worktree: `wt switch --create <branch> --base main --no-cd --no-hooks --format json`
- merge (from the worktree): `wt merge main --yes --no-hooks --no-squash`, then `git push origin main`
