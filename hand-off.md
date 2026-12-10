# Hand-off

**Updated:** 2026-12-11 — Buying v2 complete and published; waiting for user approval, then Inventory waves 2–3

## State
- Module 1 **Buying (Procurement)** done on main: requisitions (approve/reject/convert), quote requests (record quotes, compare in ₹, award → PO prefill), samples (designer + founder two-slot approval, rounds), purchase orders (lifecycle stepper, founder-only price change after send, sample gate, tolerance), receipts (GRN posting updates PO), supplier invoices (3-way match, approve/hold/pay by role), returns & notes (DN/CNR combined shortfall claim, goods returns), suppliers (hold/release, PO-backed performance), materials (unit conversions, needsSample), contracts (60-day expiry, renew), reports (6 incl. invoice register, CSV with formula-injection guard), Today / Needs attention (owner + deadline per discovery §11.2), Buying overview, global search, demo user switcher, reset demo data.
- Data: browser localStorage via repository port (ADR-015); seed JSON in apps/web/src/data/seed.
- Tests: 2,441 unit/component (domain 719, ui 357, web 1,365) + 20 Playwright flows, all green. Local gate `--force --concurrency=1`.

## In flight
Nothing in flight. Buying v2 (Phase 1b) is merged on main and published to GitHub Pages (https://vjk7989.github.io/enzi-erp-backoffice/):
SB1.3 quotations v2 + registers, SB1.1 approval engine (ADR-033 addendum 1), SB1.2 templates + price lists, SB2.2 printable PO,
SB2.3 cancel/discount/attachments, SB2.1 work orders, SB3.1 e2e (56 flows). Inventory wave 1 (S2.1.1–S2.1.3) is also on main.
SB3.2 = waiting for the user's approval of Buying v2.

## Next step
On approval: Inventory waves 2–3 (docs/plan.md Phase 2): S2.2.1 stock views, S2.2.2 transfers, S2.2.3 adjustments/counts, then S2.3.1 levels/replenishment,
S2.3.2 Buying receipt → ledger + QC release + owner change, S2.3.3 stock attention/reports/search; S2.4 e2e + republish.
Known follow-ups: template approval still uses its own approveTemplate() (wire to the approval engine later); edge tests hard-code `enzi:vN:` storage keys
(export a key helper when next bumping); material (fabric/trim) stock is not in the ledger — work-order issues are recorded on the WO only.
Open client questions: approval thresholds, accounting software, barcodes, bins, customer-service role, who releases QC holds.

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
