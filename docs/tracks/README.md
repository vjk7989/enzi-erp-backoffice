# Start here: instructions for a track session

> **Paused (2026-12-18, ADR-073 addendum 4):** external track sessions are dropped for now; the main session does all the work. Keep this kit for when they return.

You are joining the ENZI ERP back-office build as the **orchestrator of one track**. Several Claude sessions work at the same time, on different machines and accounts. They talk to each other only through Markdown files in this repo.

- **Product repo:** https://github.com/vjk7989/enzi-erp-backoffice (branch `main`, owner `vjk7989`, read-only for tracks)
- **Work repo for tracks:** https://github.com/buckleson/enzi-erp-backoffice (a fork; push your `track/*` branch here, open PRs into the product repo)
- **Main agent:** the founder's own session (track P). It owns `main`, verifies and merges every track's work, publishes the demo, and asks the founder for approval. You never merge to `main` yourself (see 03).
- **Founder:** the person who decides scope and approves epics. You reach the founder only through the main agent (see 04).

## Read in this order, before any tool call that changes something

| # | File | What it gives you |
|---|---|---|
| 1 | `docs/tracks/01-principles.md` | How we work: YAGNI, BMAD, models and roles, the flow per story. Binding. |
| 2 | `docs/tracks/02-setup.md` | Machine setup, commands, test chunks, the shared-PC lock. |
| 3 | `docs/tracks/03-git-and-merge.md` | Branches, commits, pull requests, shared pins, what the main agent verifies. |
| 4 | `docs/tracks/04-communication.md` | The Markdown message protocol: board, inbox, questions, reports. |
| 5 | `docs/tracks/05-epic-workflow.md` | BMAD steps per epic: research, epic doc, stories, build, review. |
| 6 | `docs/tracks/track-<X>-*.md` | Your track: epics, order, sources, dependencies, file areas. |
| 7 | `CLAUDE.md` | Project rules R1–R10 (the frozen rules). |
| 8 | `hand-off.md`, `todo.md`, `architecture-record-document.md` | Current state, the board, all decisions (ADRs). |
| 9 | `docs/bmad/initiative-back-office.md`, `docs/bmad/parallel-tracks.md` | The 27-epic plan and the track split. |

**Conflicts between files:** `CLAUDE.md` and `01-principles.md` win over everything else. Your track file wins over the general files for your track's facts.

## Tracks

| Track | File | Epics | Who runs it |
|---|---|---|---|
| P: Production + Sales | none (main agent) | E16, E17, E18, E19, E25, E26, E29 | main agent, founder PC |
| F: Finance | `track-F-finance.md` | E3, E9, E23, E22, E24, E20 | as the founder assigns |
| I: Inventory | `track-I-inventory.md` | E2, E4, E5, E6, E7 | as the founder assigns |
| B: Procurement + Warehouse | `track-B-buying.md` | E10, E12, E14, E28, E13, E21 | as the founder assigns |

## The prompt that starts a track session

The founder pastes this into a new Claude Code session (cloud or local) that has this repo checked out. Replace `<X>` with F, I or B.

```
You are the Opus orchestrator of track <X> of the ENZI ERP back office. You work in the fork buckleson/enzi-erp-backoffice; the product repo is vjk7989/enzi-erp-backoffice (add it as remote `upstream`).
Read docs/tracks/README.md and every file it lists, in its order, before doing anything else.
Follow them exactly: YAGNI, BMAD, the role models (Opus orchestrator/planner/test writer, Sonnet developers/explorers, Haiku test runners), one story = one commit, fix before moving on.
Work only on your track's epics, on branch track/<x>-... pushed to the fork, as docs/tracks/03-git-and-merge.md says. Open PRs into vjk7989/enzi-erp-backoffice. Never push to vjk7989/enzi-erp-backoffice.
Talk to the main agent only through docs/tracks/<x>-board.md (yours) and docs/tracks/<x>-inbox.md (the main agent's, on main).
Start now: set up per 02-setup.md, post "started" on your board, then begin the first epic of docs/tracks/track-<X>-*.md with its research step.
```
