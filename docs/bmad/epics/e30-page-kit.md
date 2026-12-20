# E30 Page kit: reusable screen building blocks (plan, awaiting founder approval)

## Why

ENZI already has a design system: `@enzi/ui` (shadcn/ui on Radix, Tailwind v4 tokens, ADR-003/R6). Buttons, inputs, selects, dialogs, badges, the data table, filter chips, toasts and empty states all come from it, and the screens use it (108 screens use `DataTable`, 108 use `Field`).

The repetition that is left sits one level higher, in **whole screen patterns** that every module writes again by hand:

| Pattern written by hand | Screens |
|---|---|
| "We could not find this …" not-found block with a back link | 47 |
| Permission guard → read-only notice, loading header, not-found | 11 forms + many details |
| Form: one `useState` per field, a zod `safeParse`, an error map, Save/Cancel | 26 forms |
| List: page header + filter row + data table + count caption | ~100 lists |
| Select filter with an "All …" first option | 8 |
| Raw `<table>` (print and summary tables) outside the design system | 20 |

A developer agent also spends tokens finding which component exists and how it is called, because there is no catalogue.

## Goal

A new screen is assembled from a few ready blocks, so a list page is about 40 lines, not 110, and a form about half its size today. Agents read one catalogue page instead of searching the code. Old screens are **not** rewritten in bulk (YAGNI, risk): they move to the kit only when a story already touches them.

## Stories (6 stories, 11 points, 2 developers)

| Id | Story | Pts | Where |
|---|---|---|---|
| E30.1 | **Catalogue.** `packages/ui/CATALOG.md`: every `@enzi/ui` export and every kit block, one line of purpose and one short usage snippet each, plus three page recipes (list, form, detail). Every developer brief from now on points to it. | 1 | docs |
| E30.2 | **`RecordGate`** (shell): takes `can`, `isPending`, `record`, `back`; renders the read-only notice, the loading header or the not-found block, else its children. | 2 | `apps/web/src/shell` |
| E30.3 | **`ListScreen`** (shell) = PageHeader + filter row + DataTable + "N of M" caption; and **`SelectFilter`** in `@enzi/ui` (Select with an "All …" first option). | 2 | shell + `@enzi/ui` |
| E30.4 | **`useZodForm`** hook + **`FormScreen`** layout: one values object, typed field setters, `safeParse` → errors by field path, error summary, Save/Cancel footer with the pending state. | 3 | shell |
| E30.5 | **`SimpleTable`** in `@enzi/ui` for small fixed tables (print, summaries), plus a lint rule that refuses raw `<table>`, `<button>`, `<input>`, `<select>` in `apps/web/src/modules` for new code (existing files listed as exceptions until touched). | 2 | `@enzi/ui` + eslint config |
| E30.6 | **Pilot.** Move the Suppliers list, form and detail and the Expenses list onto the kit, with their existing tests unchanged and green, and report the line count before and after. | 1 | buying, money |

Order: E30.1 and E30.2 first (in parallel), then E30.3 and E30.4, then E30.5 and E30.6. Each story: developer → Opus edge tests (about 10-15) → runner, as usual. Epic e2e: the existing suppliers and expenses specs, unchanged.

## Rules after E30 (proposed ADRs)

- **ADR-210** New screens are built from the page kit and `@enzi/ui`; a brief names the kit blocks to use and links `CATALOG.md`.
- **ADR-211** Existing screens move to the kit only inside a story that already changes them; no bulk rewrite.
- **ADR-212** No raw `<table>/<button>/<input>/<select>` in module code; the lint rule enforces it for new and touched files.

No new dependency (shadcn and Radix are already in), no CI workflow change, no seed or domain change.

## Founder questions (defaults apply if you just approve)

- FQ1: Migrate old screens only when touched (default), or schedule a full sweep later as its own epic?
- FQ2: Run E30 now, before the remaining nine business epics (default: yes, so they all benefit), or after?
