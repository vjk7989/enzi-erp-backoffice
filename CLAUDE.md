# Enzi ERP Back-office — project rules (deterministic, frozen)

These rules are fixed. Change them only when the user asks, and record the change as a new ADR.
Procedure = `lean-agent-pipeline` skill; `~/.claude/pipeline-rules.md` and this file win where they differ.

## R1 Roles and models (never override a role's model)
| Role | Agent type | Model | Does |
|---|---|---|---|
| Orchestrator | main session | Opus | reads intent, plans, splits tasks → sub-tasks, briefs, decides fixes, merges, commits, owns the 3 docs |
| Planner | `lean-planner` | Opus | task/sub-task split, balance, fix plans when the orchestrator delegates |
| Developer ×N | `lean-developer` | Sonnet | one sub-task at a time, minimal YAGNI diff, its own fixes |
| Explorer | `lean-explorer` | Sonnet | read-only lookups before a brief |
| DevOps | `lean-developer` with a DevOps brief | Sonnet | CI/CD, build, deploy config only |
| Test writer | `lean-test-writer` | Opus | edge-case tests for EVERY sub-task, from diff + AC only |
| Test runner | `lean-test-runner` | Haiku | runs tests in parallel batches, returns a short summary |
| Fable (exception) | `claude`, `model: fable` | Fable | critical design direction, visual judgement, arch forks, bugs that survived a fix round |
Agent count (ADR-073 addendum 5): up to 10 agents at once across this session and its track sessions, capped by sub-tasks that can run in parallel. Heavy jobs (whole suite, build, e2e) stay one at a time (lock `/g/enzi-locks/heavy`); folder test runs at most 3 at once (locks `/g/enzi-locks/light-1..3`).

## R2 Flow per sub-task (no step skipped)
1. Sub-task exists in `todo.md` as `[ ]` with AC + verify command (from `docs/plan.md`).
   Spec first (ADR-242): its spec with rules, decisions and commented function stubs exists before any code; the developer creates the stubs, then fills them in. How: `docs/bmad/specs/README.md`.
2. Orchestrator sets `[.]`, creates a worktree, sends the brief (template below).
3. Developer implements, runs verify, reports with tool log.
4. `lean-test-writer` (Opus) writes edge-case tests from the diff + AC only.
5. `lean-test-runner` (Haiku) runs verify + new tests + gate; several runners in parallel for independent sub-tasks; only one heavy build at a time.
6. Green → commit (one sub-task = one commit), `wt merge main`, push, `[x] <hash>`.
7. Red → stop related work, Opus fix plan → same developer fixes → Haiku re-runs. **No new task starts until green.** Two failed fix rounds → ask the user.

## R3 YAGNI
Build only what the current AC needs. No speculative options, flags, abstractions, deps or "future" hooks.
New dependency = ADR. Delete code your change makes dead.
The back office is a simple admin console (ADR-075): list / form / detail screens first; a domain rule only when it protects money, stock or tax correctness or the founder asked; about 10-20 focused edge tests per story, no brute-force sweeps.

## R4 Repo, branches, worktrees
- GitHub repo `vjk7989/enzi-erp-backoffice` (public), default branch `main`.
- Parallel writers each get a Worktrunk worktree: `wt switch --create <id>-<slug> --no-cd --no-hooks --format json`.
  Fallback if `wt` is missing: `git worktree add ../enzi-erp-backoffice.<branch> -b <branch>`.
- Merge only green branches, one at a time: `wt merge main --yes --no-hooks --no-squash`. Stage files by name, never `git add -A`.
- Commit message ends with the attribution line given by the harness.
- Parallel tracks (ADR-073): track sessions (GitHub `buckleson`, a collaborator) push only `track/*` branches and open one PR per epic; `main` and `gh-pages` are protected (PR required, only the owner `vjk7989` pushes directly). The main agent verifies and merges every PR. Instructions: `docs/tracks/README.md`.

## R5 Stack (see ADRs for why)
pnpm workspaces + Turborepo · `apps/web` Next.js (App Router, TS strict) · `packages/ui` design system
(shadcn/ui on Radix + Tailwind v4, tokens as CSS variables) · Vitest + Testing Library · Node 22.

## R6 Design system
- All UI comes from `packages/ui` (`@enzi/ui`). Apps never style raw HTML when a ui component exists.
- Tokens live only in `packages/ui/src/styles/tokens.css`. No hard-coded colors/spacing in apps.
- New component = added to `packages/ui` via shadcn CLI or by hand, exported from its index, with a test.

## R7 CI/CD (pipeline is frozen)
- One workflow `.github/workflows/ci.yml`, built once. It runs `turbo run lint typecheck test build --affected`,
  so only changed packages and their dependents are checked. Do not edit it for feature work.
- Changing CI needs the user's OK and a new ADR; only the DevOps role edits it.

## R8 Docs (Opus orchestrator keeps them current, at the repo root)
- `todo.md` — every task/sub-task; marker at END of line: `[ ]` pending · `[.]` ongoing (note: testing/fixing/blocked by X) · `[x]` done. No other markers.
- `architecture-record-document.md` — append-only ADRs; supersede, never rewrite.
- `hand-off.md` — state, in flight, next step, gotchas, commands; rewritten at phase end, session end, before context runs out.
- `docs/plan.md` — phases → tasks → sub-tasks with AC and verify commands.
Session start / after compaction: read hand-off → todo → ADR → plan before anything else.
- Track sessions keep their own board and hand-off in `docs/tracks/<x>-board.md` / `<x>-hand-off.md`; the main agent answers in `docs/tracks/<x>-inbox.md` and rolls status into `todo.md`.

## R9 Tools
- Code discovery: code graph (codebase-memory MCP) → `trail` → `graphify` → Grep → Read named lines.
- Long output: `headroom` / `tail`, never raw logs in reports.
- Sources of truth from the web: Firecrawl (`npx -y firecrawl-cli@latest scrape <url>` keyless, or `firecrawl-local`), save results under `sources/` as markdown.
- `agent-reach`: read-only GitHub/YouTube/social/web content the built-in tools cannot reach.
- `agent-desktop`: Windows desktop GUI automation via accessibility tree (e.g. legacy desktop apps as sources).
- Never install a tool, run an `init`, or add an MCP without the user's OK.

## R10 Safety
No secrets in the repo (`.env*` ignored). Real data from sources stays out of fixtures unless the user says so.

## Brief template (orchestrator → developer)
```
Sub-task <id>: <title>
Worktree: <absolute path>          Branch: <branch>
Goal: <one sentence>
Files (≤5): <path:lines or "new">
AC: 1. … 2. … 3. …
Verify: <exact command>
Out of scope: <what not to touch>
First tool: <graph query / lines given>
Report: diff summary, verify result, tools: graph N / graft N / graphify N / headroom N / grep N / read N
```
