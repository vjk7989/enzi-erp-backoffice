# Hand-off

**Updated:** 2026-12-10 — Buying approved; ERP benchmarks done; Buying v2 + Inventory in flight

## State
- Module 1 **Buying (Procurement)** done on main: requisitions (approve/reject/convert), quote requests (record quotes, compare in ₹, award → PO prefill), samples (designer + founder two-slot approval, rounds), purchase orders (lifecycle stepper, founder-only price change after send, sample gate, tolerance), receipts (GRN posting updates PO), supplier invoices (3-way match, approve/hold/pay by role), returns & notes (DN/CNR combined shortfall claim, goods returns), suppliers (hold/release, PO-backed performance), materials (unit conversions, needsSample), contracts (60-day expiry, renew), reports (6 incl. invoice register, CSV with formula-injection guard), Today / Needs attention (owner + deadline per discovery §11.2), Buying overview, global search, demo user switcher, reset demo data.
- Data: browser localStorage via repository port (ADR-015); seed JSON in apps/web/src/data/seed.
- Tests: 2,441 unit/component (domain 719, ui 357, web 1,365) + 20 Playwright flows, all green. Local gate `--force --concurrency=1`.

## In flight
User approved Buying (demo live on GitHub Pages). User then asked for: (a) a Ginesys procurement gap audit (docs/procurement-gap-audit.md), (b) deep multi-ERP research for every module (docs/benchmark/, index README.md), (c) Buying v2 to add what others have (work orders, PO templates + approval, approvals, price comparison, multiple quotations, …) BEFORE continuing Inventory.
- main: Inventory wave 1 merged (styles/SKUs, locations+zones+bins, store role + stock permissions, append-only stock ledger with states/owners/bins/lots — ADR-032 + addenda).
- pb-quotes: SB1.3 quotations v2 + registers — committed, rebased, Haiku gate running.
- pb-approvals (dev): SB1.1 approval engine, PO pending-approval/revisions/amendment log, rules page, new actions approvals.manage, po.approve, template.manage, template.approve, priceList.manage.
- pb-templates (dev): SB1.2 PO templates + supplier price lists (uses the new keys behind local helpers).

## Next step
Merge SB1.3, then SB1.1, then SB1.2 (wire template approval into the engine). Then wave B2: SB2.1 work orders, SB2.2 printable PO/WO, SB2.3 cancellation/discount/attachments; SB3 e2e + republish; then Inventory waves 2–3 (docs/plan.md Phase 2). Open client questions are listed in docs/benchmark/README.md.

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
