# Epic E37: Faster and safer storage

Status: **started 2026-12-25 on the founder's request (by voice): faster loading, better caching, storage, reliability and security.** Scope set by the orchestrator from measurements. **4 stories, 5 points.** This file is also the build spec.

## 1. What we measured (2026-12-25)
| What | Result |
|---|---|
| Live Stock page on the founder's PC | Loaded in 0.7 s; longest stall 0.22 s |
| Moving between four screens | No stall over 0.05 s seen |
| Code each module page downloads | About 528 KB compressed, 32 files. The sidebar badge and the search box load the data of almost every module |
| Reading 500 / 5,000 / 10,000 stock movements | 4 / 12 / 28 ms **per read**, because every read parses and checks all rows again |
| 25,000 movements | Do not fit in browser storage |
| Known security problems in our packages | 0 (`pnpm audit`) |

Reads were timed in a test environment, not a browser; use them to compare, not as exact times.

**Faults found**
1. No memory cache between the screens and browser storage.
2. A stock update with several rows saves them one by one. If storage fills up halfway, part of it stays saved, although the code promises all or none.
3. Sign-in, rights and data live in the browser, so they are not real security (ADR-030 says so). Only a server fixes that: section 4.

## 2. Stories

### E37.1 Read cache (S)
**File:** `apps/web/src/data/local-store.ts`.
```ts
let cache: { raw: string | null; rows: T[] } | undefined;
/** Rows for the stored text. Parses and checks only when the text changed. Same pattern as readRights. */
const load = (): T[] => …
```
- Compare the stored text on every read, so another tab, a reset or a direct write is still seen.
- `load` returns a new array each time; callers may sort or push. The row objects are shared, so nothing may change a row in place: search for code that does, and report it.
- `save` does not touch the cache: the stored text has changed, so the next read parses once. If `setItem` throws, text and cache both stay as they were. (Changed while building E37.1.)
- `seeded()` is cached the same way (raw `null`).

**AC:** 1. A second read of unchanged data does not parse or run the schema. 2. A change from another tab or a direct write shows on the next read. 3. Unreadable data still falls back to the seed. 4. Changing the returned array does not change the store. 5. A failed save leaves the old data and the old cache.
**Verify:** `cd apps/web && npx vitest run src/data --maxWorkers=1`, lint, typecheck. Whole suites in E37.4.

### E37.2 Stock updates are all or none (S)
**Files:** `apps/web/src/modules/stock/ledger/data.ts`, `apps/web/src/data/local-store.ts`.
- `append` writes with one `store.saveAll({ create: batch, update: [] })`.
- `saveAll` uses the store's id prefix already; keep ids like `mv-…`.
- When the browser's storage is full, a save throws an `Error` with "This browser's storage is full. Export what you need, then reset the demo data." and writes nothing.

**AC:** 1. A batch of n rows writes the stock store once. 2. If the write fails, no row is saved. 3. The audit trail still has one line per row.
**Deps:** E37.1.

### E37.3 Less code on first load (M)
**Files:** `apps/web/src/shell/topbar.tsx`, `apps/web/src/shell/sidebar.tsx`, `apps/web/src/modules/search/global-search.tsx`, one small new badge file.
- The search box shows at once; its data and code load on first focus or shortcut (`next/dynamic`). The first key typed must not be lost.
- The sidebar count becomes its own small component, loaded after the page is ready. The menu never waits for it or jumps when it appears.

**AC:** 1. The Stock page downloads **at most 400 KB** compressed at first load (from 528), measured on the static build and written in the report. If that cannot be reached, report what is left and why. 2. Search and the badge work as before, also by keyboard. 3. No layout shift from the badge.

### E37.4 Measure again and gate (S)
Repeat every row of section 1 and put before and after side by side here. Then the epic gate.

**Measured 2026-12-25** (page code: gzip of the static build's scripts, 1 kB = 1,000 bytes; reads and saves: test environment, median of 7, on a loaded machine; use them to compare only)

| What | Before | After |
|---|---|---|
| Stock page, code needed before it works | 486 kB | **341 kB** |
| Stock page, total once the Today count has loaded | 486 kB | 497 kB (main gained other work in between) |
| Today page, needed before it works / total | not measured | 490 / 499 kB |
| Buying, Selling and Money lists, needed before they work / total | not measured | 329-359 / 494-497 kB |
| Reading 10,000 movements again | 29 ms | **0.1 ms** |
| Reading 10,000 movements the first time or right after a save | 33 ms | 38-42 ms (no difference claimed; the ranges overlap) |
| Saving 20 rows onto 5,000 movements | 546 ms | **8.5 ms** |
| Saving 200 rows onto 5,000 movements | 6.3 s | **11 ms** |
| Movements that fit in browser storage | 11,578 to 15,339 | the same |

The 528 KB in section 1 used another method; compare only the rows here. **Not improved:** the total download, the first read, and how much fits. The first needs a lighter Today count (logged in `todo.md`), the other two a real database (section 4). **Live pages (2026-12-26, built-in browser):** Stock loaded in 1.5 s on the first visit with nothing cached, and in under 0.1 s on three later visits, with no stall over 0.05 s seen. How the 0.7 s in section 1 was cached is not recorded, so do not read these as a before and after.

## 3. Out of scope
A new cache library (TanStack Query already keeps screens' data for 30 seconds), IndexedDB, service workers, visual redesign.

## 4. The bigger step: a real server and database
Needs the founder's decision; nothing here starts it.
- **Why:** shared data between people, real sign-in, rights checked by a server, backups, and more than a few thousand records.
- **We are ready for it:** screens use a `Repository` port and the rules live in `packages/domain` (ADR-015), so storage can be swapped without rewriting screens.
- **V1 to learn from:** Postgres, an append-only stock ledger, row-level access, one audit trail.
- **To decide first:** where it runs, who pays for it, and whether real company data goes in.

## 5. Retrospective
(Empty until built and approved.)
