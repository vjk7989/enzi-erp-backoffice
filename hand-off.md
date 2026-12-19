# Hand-off

**Updated:** 2026-12-19, late evening. E4, E9, E12 and E17/E18 are built, merged, published (gh-pages 80ff27c0, from main 1754fdc7) and approved. E6 is approved as a plan and is being built in track-i. Track-b is building E14, E28 and E13.

## State
- Approved:
  - Buying, Stock, Warehouse, Selling, wave G, Phase 5, Phase 6;
  - E1, E2, E3, E8, E10, E11, E16;
  - **E4, E9, E12, E17, E18** (all 2026-12-19).
- Demo: https://vjk7989.github.io/enzi-erp-backoffice/ (republished 2026-12-19 with E4, E9, E12, E17/E18). Browsers that used the demo before need **Reset demo data** to see Threadline, account 5300 and account 1330.
- Last gates (each one green; files that crashed for lack of memory passed when re-run alone):
  - E4: domain 9,839, all web chunks, lint, typecheck, e2e 11/11.
  - E12: domain 9,917, all web chunks, lint, typecheck, e2e 13/13.
  - E9 + E17/E18: domain 9,839, all web chunks, lint, typecheck, e2e 16/16.
- Parallel tracks (ADR-073 addenda 5-6): two local Claude sessions; main reviews and merges every track branch.
  - track-i: `local_3d9df4a9-4065-4b04-a18d-f0a32ebb03d6`.
  - track-b: `local_df2f99b9-acf6-48c0-a6aa-d6af45bdcab6`.
- Agent cap: **2 agents per track for now**, set because of memory. The founder can raise it again; 10 in total is the rule in ADR-073 addendum 5.

## In flight
- **track-i, E6** (GS1 barcodes, labels and item images; plan approved with defaults FQ1-FQ10, ADR-190 to ADR-193) on `track/i-e6`.
  - Merged on the track: E6.1 and E6.2.
  - E6.4 is committed.
  - E6.3 and E6.5 are in edge tests.
  - Still to come: the e2e, then main runs the epic gate and merges.
- **track-b** (procurement):
  - `track/b-e14` (services and expenses) is rebased on main 4308fd49. Its e2e passes 2/2 and the rebase checks are finishing. Main runs the epic gate and merges.
  - E12 percent rounding fix (`budget.ts:45`, multiply before dividing) is queued with E14.
  - `track/b-e28` (size curve and store split): E28.1 and E28.2 are green on story branches and not yet merged.
  - `track/b-e13` (payables controls, ADR-176 to ADR-182): E13.1 is green; E13.4 (advances) is being built.
  - Then E21.
- Main session: nothing building. Next candidate: **E19** (WIP value, stuck-WIP clearance, cost sheet to MRP), which builds on 1330. It needs a plan and founder approval first.

## Next step
1. When track-i reports E6 done: rebase on main, run the epic gate (whole suite plus the E6 e2e and the till/handheld specs), merge, then ask the founder.
2. When track-b reports E14 done: the same. Then E28 and E13 in order.
3. Ask the founder whether main should plan E19.
4. Follow-ups:
   - `standardOf` uses the INR standard cost, so SG shrinkage/COGS lines for style SKUs with no SG cost event post INR amounts.
   - The opening-balances table holds 25 rows per page, and 25 accounts exist today.
   - A double click on Approve for a jobber bill shows an "already approved" error toast.
   - The E2 e2e start date is 2027-04-01.
   - The E10 e2e uses the PO-IN-000202 seed dates.

## Lessons this phase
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
- Dates: never use `toISOString().slice(0,10)` for a calendar date (guard test S1.17.1). Use `localToday()` from `@enzi/domain/dates`.
- Pages publish:
  1. Run `pnpm build:pages && pnpm e2e:pages` in apps/web, under the heavy queue.
  2. Copy `out/` into a detached worktree of origin/gh-pages in the scratchpad, at `scratchpad/ghp`.
  3. Add `.nojekyll` and commit.
  4. `git push origin HEAD:gh-pages`.
- main and gh-pages are protected. Pushes from this PC must be as vjk7989 (`gh auth switch -u vjk7989`).
- Zod 4: `.omit()` throws on a refined object, so export an unrefined base schema.
- Developers must not edit `*.edge.test.*`. Spec changes go back to the test writer.
- Chart: system accounts are appended last in `STARTER_CHART`, while `chartFrom` sorts by code. Counts are now 39 system accounts and 47 seeded.

## Commands
- Worktree: `wt switch --create <branch> --base main --no-cd --no-hooks --format json`, then `pnpm install --frozen-lockfile --offline`.
- Merge, from the worktree:
  1. `git rebase -q main`
  2. Re-run the touched folders.
  3. `wt merge main --yes --no-hooks --no-squash`
  4. `gh auth switch -u vjk7989 && git push origin main`
- Track branch merge: create a `gate-<x>` worktree from the track branch, rebase it on main, run the epic gate, then `git merge --ff-only gate-<x>` on main.
