# Hand-off

## NOW (2026-12-27, newest; wins over older text below)
- E33 and E25+E26 are built (23 of 23) and wait for the founder's approval. Approved version = commit 5e25e1a3 ONLY (full run on 4bee746d green except one outdated e2e, fixed in 5e25e1a3 and green). Publish from that commit (`pnpm build:pages` in the e24-3-rights worktree), not from main: main already holds E39.1 and E39.2.
- E39.1 and E39.2 are merged and tested. Next, in parallel: E39.3 attendance, E39.5 staff claims and trips, E39.6 pay and rates (epic section 7; read "Amendments before the build" first). Then .4, .7, .8, .9, .10; E29 last.
- No agent is running. Next free ADR number: 270.

**Updated:** 2026-12-27. E31 (stock and money fixes), E36 (policies) and E37 (speed) are approved and on the demo. E31.12 (average cost) and E32 (quality control) are approved and on the demo too. E38 (leftover fixes), E34, E35 and E40 are approved and on the demo.

## State
- Approved: E1-E7, E9, E10, E12, E13, E14, E17, E18, E19, E20, E21, E22, E23, E24, E28, E30, E31, E32, E34, E35, E36, E37, E38, E40 (see todo.md). E27 dropped.
- Demo: https://vjk7989.github.io/enzi-erp-backoffice/ (gh-pages 6ef016af = main 51040e4c, 2026-12-27; 215 pages answered): everything approved, incl. E31, E32 quality control (`/making/defects`, `/making/actions`, `/stock/inspection`), E36 policies (`/settings/policies`), E37, E23 bank and cash (`/money/bank`), E5 CSV import (`/stock/styles/import`) and E24 controls (`/money/fx`, `/settings/roles/edit`), E7 bundles/conversions, E20 TDS (`/money/tds`), E22 reports. Pages build needs NODE_OPTIONS=--max-old-space-size=4096.
- E7 (track I) merged at 952779fa; E20 (track B, PR #5) at 12f06928; E22 (main) last story 5d8234bd + gate fix 94a976ff. Approval ADR section appended 2026-12-23.
- Page kit (E30, ADR-210/211/212): `packages/ui/CATALOG.md`; `RAW_HTML_TODAY` now 42 exempt files (E20.6 migrated one).
- Tracks: track-i `local_3d9df4a9-4065-4b04-a18d-f0a32ebb03d6`, track-b `local_df2f99b9-acf6-48c0-a6aa-d6af45bdcab6`. Track I idle; track B idle.
- Disk 2026-12-27: G: about 3 GB free (a build needs 0.5 GB); earlier the founder ran `cleanup-old-worktrees.ps1` (repo root, git-excluded; lists by default, `-Delete` deletes leftover worktree folders git no longer knows).

## In flight
- **E34 (buying and making top-up) and E35 (store and sales top-up): built, approved and published 2026-12-27.** ADR-250 to ADR-258. Full run on 6fca4e38: domain 11,807, ui 538, web 15,648 of 15,649, lint, typecheck, both builds, e2e 237, pages 2. The one failure (`money/posting-points.edge.test.tsx`) spent points inside the return window; its earning date was moved, no app code changed. The pages build is in `enzi-erp-backoffice.e24-3-rights/apps/web/out`.
- **E40 (stock in the material's own unit, ADR-259): built and merged 2026-12-27, approved and published 2026-12-27.** docs/bmad/epics/e40-stock-units.md. Full run on 51040e4c: domain 11,880, ui 538, web 15,684, lint, typecheck, both builds, e2e 236 of 237, pages 2. The one failure (e19) expected jersey at the old cost per kilo; its figures were corrected and it passes (b9cfc3b1, test only). The pages build is in `enzi-erp-backoffice.e24-3-rights/apps/web/out`.
- **E33 (incoming shipments) and E25+E26 (selling to businesses) are in build** since 2026-12-27, side by side; waves and files in the two epic files, status in todo.md, ADR-260 to ADR-269. E33.7 and E26.7 both edit `money/posting.ts`: never at the same time. Also one at a time: `shell/nav.ts`, `shell/links.ts`, `attention/*`. Then E39 (E39.1 first closes two leaks), E29 last. ADRs from 270.
- E32 and E31.12 gate green 2026-12-26 (code 5b93427c, test fix 818062b3): domain 11,437, ui 490, web 15,159, lint, typecheck, e2e 230, pages 2. Two web files timed out under load and passed alone; one e2e was updated for the Late actions column. The pages build is ready in `enzi-erp-backoffice.e24-3-rights/apps/web/out`. Approved and published 2026-12-26.
- Leftover work folders (merged stories stay on disk): founder runs `cleanup-old-worktrees.ps1 -Delete`. A build needs about 0.5 GB.
- By hand still (founder): one real Excel round trip for E5.

## Next step
1. Finish E33 and E25+E26, one full run, founder approval, publish.
   Waiting for the founder: does a goods return always lower what we owe (ADR-217)? A real server and database? CI actions on Node 24 (R7)?
   For the accountant: E31 FQ2 and FQ8, late freight on used fabric, import IGST, waste as garment cost (ADR-252), goodwill without GST (ADR-255), rounding on credit notes of points orders (ADR-249).
2. Follow-ups:
   - `standardOf` uses INR standard cost in the SG book.
   - Jobber bill double-click Approve shows an "already approved" toast.
   - E2 e2e start date 2027-04-01; E10 e2e uses PO-IN-000202 seed dates.
   - E19 FQ10: finished-goods average cost excludes fabric and job work.
   - E13.7 packing-list scans live only on the page.
   - Money posting counts customs transfer costs and Finance stock value counts landed costs; neither counts both.

## Lessons this phase
- **Units (E40):** stock and cost are in the material's own unit; a receipt line carries `stock` only when it was converted (`stockQtyOf`, `stockUomOf`). Ember jersey costs ₹1,435.20 a kg in the seed (₹312 a metre).
- **Points rule (E35.5):** a test or e2e that spends points must earn them before the 15-day return window. The till, customer page and order form wait for orders and shipments before they offer points.
- **Rolls (ADR-258):** a roll keeps its number at the factory; only a leftover return keeps it on the way back, a write-off comes back loose. Material cost is worked out per material and day (`perDay`), never per roll.
- **Stacked stories:** run the joint tests on the top branch before merging the lower ones; a signature change (E34.6) broke an edge test of the story below (E34.5).
- **Locks:** a slot can be left behind when a run is killed. If one is old, list the `vitest.mjs` processes and their worktrees before freeing it. `/g/enzi-locks-take.sh` overwrites the shell variable `n`. Agent logs never go to `/tmp`.
- **Two green stories can break main together (E38.1 + E38.6).** After the rebase on main, re-run the tests both touch before merging. A test that replaces `toast` needs `Object.assign(vi.fn(), { error: vi.fn() })`: full storage is reported through `toast.error` in AppProviders.
- **Full run in parts:** scratchpad `gate38.sh <commit>`: 8 unit parts through the three light slots beside lint, builds and browser tests under the heavy lock; 35 minutes. It stops when the checkout is not the asked commit. A build folder with a local edit refuses the checkout, and tests then pass on the old code.
- One lock, one job: a job releases its own slot when it ends; never free a slot early that a trap will free again.
- **Table rows (E38.3):** a row is keyed by its own string `id`; give rows an `id` when a row button can remove or move the row. **Dialogs (E38.2)** give the focus back by themselves; no `opener` code in screens. **Save errors (E38.1):** `toastFailure(e)` from `src/shell/toast-failure.ts`.
- **Posting (E38.15, .16):** a later shipment, credit or points entry has its own key; `posted-events.ts` works out what an old key covers and which points belong to a return or a cancel.
- **Check scope again (E31.10):** money tests alone were green, but `modules/attention` reads pending postings, so nine tests there broke on main. A change to `money/posting.ts` or `landed-costs/data.ts` also runs `src/modules/attention`.
- **The Today count and the search load after the page (E37.3).** Tests that read the badge need `beforeAll(() => import("@/src/shell/today-count"))` and a `waitFor`; tests that search wait for the loaded box (`show()` in `global-search.test.tsx`).
- **Stored rows are shared (E37.1):** never change a row from a repository in place. `saveAll` writes the audit trail first, then the rows, each once (E37.2).
- **Limits are policies (E36):** read `policy("key")` at the moment of use, never in a module constant; memoised values need `usePolicies()`.
- Whole suites run in two halves at once (web shard 1/2 beside domain + web shard 2/2, `--maxWorkers=1` each): about 38 minutes, no load timeouts. A third half does not fit in memory.
- Builds and e2e fetch Google fonts: a `fonts.googleapis.com` error means the internet is down.
- E24 rulings: a forward lock counts only items it would newly shut out (L1); a Singapore month with open foreign payables closes only after `postRevaluation`; every new journal source type goes in `MODULE_BY_SOURCE` (`finance/locks.ts`).
- Check scope: a story's pre-merge run covers every web folder whose tests import the changed files (E22.2 broke chart-reports tests otherwise).
- Full web suite with --maxWorkers=1 takes about an hour under load; expect 3-4 timeouts (settings, buying returns, suggested buys, manual journals) that pass alone.
- `buying/integration.edge.test.ts` bans `toISOString().slice` for calendar dates; only domain `tsc` shows edge-test type errors.
- **Memory is the bottleneck.** The user-level `buckleson` (hypertrade) MCP started a ~0.6 GB Python server in every Claude session and agent, which ate 13 GB.
  - It is disabled for this project (`~/.claude.json`, `projects["G:/enzi-erp-backoffice"].disabledMcpServers`).
  - Idle sessions from other projects were stopped with the founder's OK.
  - Worker crashes (exit 134, 2147483651, 3221226505, "Fatal process out of memory") mean memory, not test failures. Re-run the file alone.
- **Heavy queue.** Run heavy jobs through the FIFO queue. Take the ticket and run the job in ONE command: `source /g/enzi-heavy-take.sh <name> && trap 'source /g/enzi-heavy-release.sh' EXIT && …`. The release now works from any shell: it removes the recorded ticket, or the head ticket. A dead waiter's ticket blocks the queue until it is removed or turns 4 h old.
- **Story checks** (ADR-075 addendum 3): domain suite plus the web folders that import the change, under a light slot (`source /g/enzi-locks-take.sh`, then `rmdir /g/enzi-locks/light-$SLOT`). The whole suite runs once per epic.
- **Pages e2e.** `pnpm e2e:pages` only matches `*.pages.ts`. Epic e2e runs use `pnpm e2e <specs> --workers=1`, the default config, which builds and serves on port 3100.
- **Rulings that hold.**
  - A month cannot close until opening balances are posted. Tests that close a period call `openBooks()`, as in `periods.edge.test.tsx`.
  - Supplier advances post in the SG book, because Singapore pays every supplier (ADR-058 addendum 1).
- **Rulings that hold (E19).** WIP is a report; only job work sits in 1330, cleared at close (1300/1320) or write-off (5300); a clearance waits for the exact `jobber-bill:<id>:in` (co-in) or `jobber-bill:<id>` (co-sg) journal. Runner-only posting for advances, credit settlements, refunds (ADR-183). A blank write-off "back" box is refused. Card dates use local time.
- **Restarts and network drops** cut background runs and agents: after one, check /g/enzi-locks for stale slots (no vitest running = stale) and resume agents by SendMessage.
- **Page kit (E30).** Migrating an old screen pays only when the kit covers its shape; a re-indent with no gain is not worth it (E30.6 round 1). Track PRs that add raw HTML in modules now fail lint: use `@enzi/ui` or add the file to the exempt list only with a reason.
- **Menu-count pins** (`nav.test.ts`, `sidebar.test.tsx`) collide when two tracks add menu items. Fix them at merge. Buying now has 16 sub-pages and the sidebar shows 18 links.

## Resources
cpu 16 logical | ram 15.4 GB (memory-bound; see lessons) | GTX 1650 4 GB | agents: 2 per track for now | heavy jobs at once: 1 (FIFO queue)

## Tools
- Present: git, gh (vjk7989 and buckleson; switch to vjk7989 before every push), node 22.18, pnpm 9.15.9, wt 0.67.0, trail, graphify, headroom, agent-reach, agent-desktop, cargo.
- Missing: graft (fallback: trail), firecrawl (fallback: `npx -y firecrawl-cli@latest`, keyless), winget.

## Gotchas
- `wt` lives in `G:/cargo/bin`: run `export PATH="/g/cargo/bin:$PATH"` in Git Bash.
- `wt merge` commits untracked files, so delete `apps/web/.vitest`, `packages/domain/.vitest` and `apps/web/test-results` first.
- A safety check blocks `rm -rf` on G:\ top-level folders. Leftover worktree folders need the founder to delete them:
  - `G:\enzi-erp-backoffice.gate-i-e4`
  - `G:\enzi-erp-backoffice.track-i-e6-research`
  - the `e4-4-*.log` files at G:\
- Load timeouts happen when runs overlap. Re-run the single file before calling it a failure.
- Playwright waits only 10 minutes for its own build. On a busy PC run `pnpm build` first, start the server, then `pnpm e2e` reuses it. In Git Bash start `static-server.mjs` with `MSYS_NO_PATHCONV=1`, or the base path is rewritten.
- Dates: never use `toISOString().slice(0,10)` for a calendar date (guard test S1.17.1). Use `localToday()` from `@enzi/domain/dates`.
- Pages publish:
  1. Run `pnpm build:pages && pnpm e2e:pages` in apps/web, under the heavy queue.
  2. Copy `out/` into a detached worktree of origin/gh-pages in the scratchpad, at `scratchpad/ghp`.
  3. Add `.nojekyll` and commit.
  4. `git push origin HEAD:gh-pages`.
- main and gh-pages are protected. Pushes from this PC must be as vjk7989 (`gh auth switch -u vjk7989`).
- Zod 4: `.omit()` throws on a refined object, so export an unrefined base schema.
- Developers must not edit `*.edge.test.*`. Spec changes go back to the test writer.
- Chart: system accounts are appended last in `STARTER_CHART`, while `chartFrom` sorts by code. Counts are now 42 system accounts and 50 seeded (6010 goodwill, 6210 store expenses).

## Commands
- Worktree: `wt switch --create <branch> --base main --no-cd --no-hooks --format json`, then `pnpm install --frozen-lockfile --offline`.
- Merge, from the worktree:
  1. `git rebase -q main`
  2. Re-run the touched folders.
  3. `wt merge main --yes --no-hooks --no-squash`
  4. `gh auth switch -u vjk7989 && git push origin main`
- Track branch merge: create a `gate-<x>` worktree from the track branch, rebase it on main, run the epic gate, then `git merge --ff-only gate-<x>` on main.
