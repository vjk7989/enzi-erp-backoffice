# Hand-off

**Updated:** 2026-12-21 (late). Founder approved E19, E28, E6, E13 and E21 today. E30 (page kit, the founder's design-system request) is fully merged on main; its epic gate is running. Both tracks are idle, waiting for the next epic.

## State
- Approved: everything up to E19 that was planned, i.e. E1-E4, E6, E9, E10, E12, E13, E14, E17, E18, E19, E21, E28 (see todo.md for the full list). E27 dropped.
- Demo: https://vjk7989.github.io/enzi-erp-backoffice/ (gh-pages 3788fea0 = main 70a34c7f, 2026-12-22): everything approved up to E30, plus E22.1. Pages build needs NODE_OPTIONS=--max-old-space-size=4096 when RAM is tight.
- Closing docs merged: E6 (PR #2, ea792643), E21 (PR #1, 26c48887), E13 status line (130e3a29).
- E30 page kit on main, approved 2026-12-22 (todo line 442, ADR-210/211/212):
  - E30.1 `packages/ui/CATALOG.md` + drift test (79a97101)
  - E30.2 `RecordGate` (5366b611); E30.6 adds `gateFor()` for screens that cannot nest their body
  - E30.3 `ListScreen` + `SelectFilter` (bc152243); E30.6 adds `back`, `error`/`onRetry`, `empty`
  - E30.4 `useZodForm` + `FormScreen` (61a54884)
  - E30.5 `SimpleTable` + lint rule against raw table/button/input/select/textarea in modules (94297294); 43 older files are exempt in `RAW_HTML_TODAY` (`apps/web/eslint.config.mjs`) and migrate only when a story touches them
  - E30.6 pilot (a509b18b): supplier form/detail and expenses page on the kit; 19 edge tests
- Playwright browsers reinstalled 2026-12-21 (`D:\Caches\playwright`, `--only-shell`).
- Tracks: track-i `local_3d9df4a9-4065-4b04-a18d-f0a32ebb03d6`, track-b `local_df2f99b9-acf6-48c0-a6aa-d6af45bdcab6`. Both idle. 2 agents per track (memory).

## In flight
- E30 approved 2026-12-22. Dev-mode crash (missing "use client" in field.tsx and data-table.tsx) fixed e206b474.

## Next step
1. E30 done.
2. Republish the demo (Pages steps in Gotchas).
3. Next epics, each needs a plan approved first: E5, E7, E20, E22, E23, E24, E25, E26, E29. New screens are built with the page kit; briefs link `packages/ui/CATALOG.md`.
4. **Disk:** G: about 1 GB free. The founder holds the cleanup script `C:\Users\vijay\AppData\Local\Temp\claude\s\629899816019\scratchpad\cleanup-leftover-worktrees.ps1` (92 lines: track-B folders, gate-i-e6, gate-b-e21/e13/e28/e14, gate-e9-e18, track-i-e6-research, stray logs). Merged E30 worktrees (`e30-1` to `e30-6`) and `track-i-e6-docs` can also go.
5. Follow-ups:
   - `standardOf` uses INR standard cost in the SG book.
   - Opening-balances table holds 25 rows per page; 25 accounts exist.
   - Jobber bill double-click Approve shows an "already approved" toast.
   - E2 e2e start date 2027-04-01; E10 e2e uses PO-IN-000202 seed dates.
   - E19 FQ10: finished-goods average cost excludes fabric and job work (later story).
   - E13.7 packing-list scans live only on the page (a reload loses the scan).
   - Pre-existing (flagged by track I in E7.5): Money posting counts customs transfer costs and Finance stock value counts landed costs, but neither counts both, so a stock value can differ between the two pages.
   - Check scope (E22.2 lesson): a story's pre-merge run covers every web folder whose tests import the changed files (`grep -rl <module> apps/web/src --include=*.test.tsx`).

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
