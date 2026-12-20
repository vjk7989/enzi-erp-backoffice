# Hand-off

**Updated:** 2026-12-21. E28 approved (2026-12-21); E21 plan approved and E21.1-E21.4 merged on track/b-e21 (tip 849bc911, green; e2e spec 6db9ff0e unrun). Earlier, 2026-12-20: E14 approved. E19 (all 5 stories) and E28 merged to main; E28 awaits founder approval; E19's epic gate is green except its e2e, which could not start (Playwright browsers missing). E6 (track-i) and E13 (track-b) are green except their e2e for the same reason. Track-b is planning E21.

## State
- Approved: everything up to E18, plus E4, E9, E12, E17, E18 (2026-12-19) and **E14** (2026-12-20).
- Demo: https://vjk7989.github.io/enzi-erp-backoffice/ (gh-pages 80ff27c0 = main 1754fdc7: E4, E9, E12, E17/E18). **Not yet published:** E14, E19, E28. The founder was asked whether to publish now or after E19.
- On main (2fb92632 + docs): E14 (b335c44a), E19.1-E19.5 (2e099434, c4984331, 8c3a0bdf, c8d00297, 3171a966), E28 (399ffa2d).
- Gates:
  - E14: green (domain 10,041, all web chunks, lint, typecheck, e2e 16/16).
  - E28: green with no failures (domain 10,250, web 13,342, lint, typecheck, e2e 14/14). Awaits founder approval (6 FQs, demo defaults; doc on main).
  - E19: domain 10,250, web 13,360, lint, typecheck all green. **e2e not run** (7 specs incl. e19-wip-cost-sheet; it passed 16/16 in E19.5's own run before the browsers vanished).
- Tracks: track-i `local_3d9df4a9-4065-4b04-a18d-f0a32ebb03d6`, track-b `local_df2f99b9-acf6-48c0-a6aa-d6af45bdcab6`. 2 agents per track (memory).

## In flight / blocked
- **Blocker: Playwright browsers missing.** `PLAYWRIGHT_BROWSERS_PATH=D:\Caches\playwright` (user and machine env), and that folder vanished about 13:30 on 2026-12-20 (likely the disk cleanup). Every e2e fails at `browserType.launch` for chrome-headless-shell-1255. Reinstalling is a download: founder's OK needed (`cd apps/web && pnpm exec playwright install chromium`). Both tracks hold their e2e and must not install.
- When browsers are back:
  1. Re-run the E19 e2e on main (`pnpm build` then the 7 specs, `--workers=1`), then ask the founder to approve E19 (FQ1-FQ11 were approved as a plan).
  2. Tell track-i: re-run `warehouse-transfers.spec.ts:148` (timed out in page setup), push `track/i-e6`; main merges (gate-worktree, ff-only) and asks the founder (E6 plan FQ1-FQ10 approved).
  3. Tell track-b: run the E13.8 e2e (`f2c55829`), merge, send the E13 report; main gates and merges; E13 FQ10 ("Mark as settled" removed on debit notes and credited CNRs) goes to the founder.
- Track-b E21: plan approved 2026-12-21 (FQ1-FQ8 defaults); E21.1-E21.4 merged on `track/b-e21` (849bc911, edge tests 115, one fix round). E21.5 e2e (6db9ff0e) and E13.8 e2e (f2c55829) wait for browsers. Then main gates E13 and E21.
- `D:\\Caches\\playwright` now holds only `ffmpeg-1013` (added 23:28 by something else); `chromium_headless_shell-1255` is still missing.
- **Disk:** about 4-6 GB free on C: and G:. The founder holds a cleanup script `C:\Users\vijay\AppData\Local\Temp\claude\s\629899816019\scratchpad\cleanup-leftover-worktrees.ps1` (72 leftover merged worktree folders + 3 stray logs). Also by hand: `G:\enzi-erp-backoffice.gate-b-e28`, `gate-b-e14`, `gate-e9-e18`, `track-i-e6-research`, and `git worktree remove --force ..\enzi-erp-backoffice.track-b-e14`. A safety check blocks agents from `rm -rf` on G:\ top-level folders.

## Next step
1. Get the browsers back (founder), then the three e2e runs above.
2. Founder approvals: E28 (now), E19, E6, E13 as their gates finish; E21 plan.
3. Republish the demo after approvals (Pages steps in Gotchas).
4. Follow-ups:
   - `standardOf` uses INR standard cost in the SG book.
   - Opening-balances table holds 25 rows per page; 25 accounts exist.
   - Jobber bill double-click Approve shows an "already approved" toast.
   - E2 e2e start date 2027-04-01; E10 e2e uses PO-IN-000202 seed dates.
   - E19 FQ10: finished-goods average cost excludes fabric and job work (later story).
   - E13.7 packing-list scans live only on the page (a reload loses the scan).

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
