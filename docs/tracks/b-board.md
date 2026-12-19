# Track B board: E28 size curve and store split on receipt

Integration branch `track/b-e28` (cut from `track/b-e14`) · plan `docs/bmad/epics/e28-size-curve-store-split.md` · ADR-173 to ADR-175
E12 is done on `track/b-e12` and E14 on `track/b-e14` (both handed to the main session).

- E28.1 Sales rate without sold-out days, size curve, size split on Suggested buys (Dev A): domain fbc21d98 green; screen waits for rebase onto main [.]
- E28.2 Store split of a warehouse receipt: domain (Dev B): green, branch b-e28-2 94bcb942, merges after E28.1 [.]
- E28.2 Store split page (Dev B): green with domain, edge 26 cases, 1 fix round [.]
- E28.3 Overview link (Dev A) [ ]
- E28.3 e2e spec e28-size-curve-store-split and the gate (Dev A) [ ]
