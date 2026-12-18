# Hand-off

**Updated:** 2026-12-19 — E16, E3, E2 and E10 built and published (gh-pages c275e69, main 5b11521d). All four wait for founder approval. Browser track sessions are dropped (ADR-073 addendum 4); this session runs every track.

## State
- Approved: Buying, Stock, Warehouse, Selling, wave G, Phase 5, Phase 6, E1, E8, E11.
- Demo: https://vjk7989.github.io/enzi-erp-backoffice/
- Built and published, awaiting approval (each epic doc has founder questions with demo defaults):
  - **E16** Stage list + multi-level BOM (docs/bmad/epics/e16-stage-list-multilevel-bom.md §6, 6 questions).
  - **E3** Company, site and GSTIN settings (docs/bmad/epics/e3-company-site-gstin.md §8, FQ1-FQ6).
  - **E2** Tax master (docs/bmad/epics/e2-tax-master.md §8, FQ1-FQ6). Stock > Styles > Tax master: HSN codes, dated GST rates (never back-dated), bulk rate change, move styles; invoices use the rate on their date; credit notes copy the invoice line; ITC on materials.
  - **E10** Suppliers (docs/bmad/epics/e10-supplier-onboarding.md §8, FQ1-FQ11). New suppliers wait for founder approval (derived KYC checklist); MSME micro/small pay-by limit on supplier invoices; scorecard (QC pass, claims, lead-time variance, standing); lead days on price lists drive suggested-buy due dates. Suppliers store is v2.
- Last gate (2026-12-19, main before the UTC-date fix): domain 9,588 · web 12,529 (7 chunks + app/scripts) · lint · typecheck · e2e 185/185. The one red test (S1.17.1 no UTC dates) was fixed in 5b11521d and re-run (93 tests). Pages 2/2.
- ADR-075 (founder, 2026-12-18): simple admin console. CRUD screens first, rules only for money/stock/tax, about 10-20 edge tests per story, one e2e per epic, whole suite once per epic.

## In flight
- Nothing building.
- Old merged worktree folders G:\enzi-erp-backoffice.<branch> may remain on disk (wt removes most in the background).

## Next step
1. Founder approval of E16, E3, E2, E10 (answers to the founder questions; defaults apply if unchanged). On approval: record approval + retrospective (§9 of each epic doc), mark [x] in todo.md Done epics.
2. Next epics, planned with lean-planner in parallel (worked well): Thread A E17 + E18 (BOM shortage to buys; production stage board) → E19 WIP value. Track F next after E3: E20 (blocked by E10, now unblocked). Track I next after E2. Track B next after E10: E12.
3. Follow-ups: E2 e2e hard-codes start date 2027-04-01 (refresh before then); E10 e2e asserts PO-IN-000202 seed dates; tax master search box no longer matches "Used by" text.

## Lessons this phase
- Plan the next epics with two lean-planner agents in parallel while the current epic builds; extract the doc from the session jsonl (planner cannot write) with scratchpad/extract_epic.py, which also appends the ADR section.
- Merge only after reading the failure count: a `grep | head` chain returns 0 even when tests fail (E2.5 was merged with 2 load timeouts that later passed).
- A store version bump (suppliers v2) breaks every test helper that writes `enzi:v1:<store>`; grep test helpers (`storeKey`) for the store name before the whole-suite run.
- Seed changes that give a seeded row a new property (Metro now micro) break tests that used that row as the "plain" case.
- Agents waiting on the heavy lock: tell them to take the lock, run and release in one step.

## Resources
cpu 16 logical | ram 15.4 GB | GTX 1650 4 GB | developers 3-5 | heavy jobs at once 1

## Tools
present: git, gh (vjk7989 and buckleson; switch to vjk7989 before every push), node 22.18, pnpm 9.15.9, wt 0.67.0, trail, graphify, headroom, agent-reach, agent-desktop, cargo
missing: graft (fallback: trail), firecrawl (fallback: `npx -y firecrawl-cli@latest`, keyless), winget unavailable

## Gotchas
- `wt` lives in `G:/cargo/bin`: `export PATH="/g/cargo/bin:$PATH"` in Git Bash.
- `wt merge` commits untracked files: delete apps/web/.vitest and packages/domain/.vitest first.
- One heavy job at a time: lock `until mkdir /g/enzi-locks/heavy; do sleep 30; done` … `rmdir /g/enzi-locks/heavy`. vitest `--maxWorkers=1` under `nice -n 19`; web suite in chunks (selling · money/attention/search/reports · buying/stock · warehouse/making · data/shell/next.config · approvals/handheld/settings/app/scripts).
- Load timeouts (~18-20 s) happen when two runs overlap; re-run the single file before calling it a failure.
- Dates: never `toISOString().slice(0,10)` for a calendar date (guard test S1.17.1); use `localToday()` from `@enzi/domain/dates`.
- `pnpm e2e <files>` (no "--"). Run `pnpm build` before a plain e2e run.
- Pages publish: `cd apps/web && pnpm build:pages && pnpm e2e:pages`, copy `out/` into a detached worktree of origin/gh-pages (scratchpad), add `.nojekyll`, commit, `git push origin HEAD:gh-pages`, remove the worktree. Pages takes a few minutes to go live.
- main and gh-pages are protected; pushes from this PC must be as vjk7989 (`gh auth switch -u vjk7989`).
- Zod 4: `.omit()` throws on a refined object; export an unrefined base schema (SupplierInputBaseSchema). Non-integer numbers are `invalid_type` with expected "int".
- Developers must not edit *.edge.test.*; spec changes go back to the test writer.

## Commands
- worktree: `wt switch --create <branch> --base main --no-cd --no-hooks --format json`, then `pnpm install --frozen-lockfile --offline`
- merge (from the worktree): `git rebase -q main`, re-run touched folders, `wt merge main --yes --no-hooks --no-squash`, then `gh auth switch -u vjk7989 && git push origin main`
- e2e: `cd apps/web && pnpm build && nice -n 19 pnpm e2e --workers=1`
