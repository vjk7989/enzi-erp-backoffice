# Plan — Enzi ERP Back-office

Phases → tasks → sub-tasks. Every sub-task: ≤5 files, one AC set, one verify command, size S/M/L, deps.
Phase 1+ is written only after the user gives the ERP brief, sources of truth and design details.

## Phase 0 — Foundation (bootstrap)

### T0.1 Monorepo + web app  (dev A)
- **S0.1.1 Workspace root** — M — deps: none
  Files: `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `tsconfig.base.json`, `.npmrc`
  AC: 1. pnpm workspace over `apps/*`, `packages/*`. 2. turbo tasks `build`, `lint`, `typecheck`, `test` with outputs/caching. 3. root scripts call turbo. 4. Node ≥22, pnpm pinned via `packageManager`.
  Verify: `pnpm install && pnpm turbo run typecheck`
- **S0.1.2 Next.js app shell** — M — deps: S0.1.1, S0.2.1
  Files: `apps/web/*` (package.json, next.config.ts, tsconfig.json, app/layout.tsx, app/page.tsx)
  AC: 1. Next.js App Router, TS strict. 2. imports globals + one component from `@enzi/ui`. 3. `build`, `lint`, `typecheck`, `test` scripts exist. 4. one smoke test renders the home page.
  Verify: `pnpm turbo run build typecheck test --filter=web`

### T0.2 Design system package (dev A, then dev B)
- **S0.2.1 `@enzi/ui` package + tokens** — M — deps: S0.1.1
  Files: `packages/ui/package.json`, `tsconfig.json`, `components.json`, `src/styles/tokens.css`, `src/styles/globals.css`, `src/lib/utils.ts`
  AC: 1. Tailwind v4 + shadcn config. 2. tokens as CSS variables (color, radius, spacing, typography, light + dark). 3. `cn()` helper. 4. exports map for styles and components.
  Verify: `pnpm turbo run typecheck --filter=@enzi/ui`
- **S0.2.2 Base components** — M — deps: S0.2.1
  Files: `packages/ui/src/components/{button,input,card,badge}.tsx`, `src/index.ts`, `vitest.config.ts`
  AC: 1. shadcn Button, Input, Card, Badge using tokens only. 2. exported from index. 3. vitest + RTL set up; each component has a render test.
  Verify: `pnpm turbo run test typecheck --filter=@enzi/ui`

### T0.3 CI/CD (DevOps dev)
- **S0.3.1 Affected-only workflow** — S — deps: S0.1.1 (script names only)
  Files: `.github/workflows/ci.yml`
  AC: 1. triggers: push to main, pull_request. 2. pnpm + Node 22 with cache. 3. `fetch-depth: 0` and `turbo run lint typecheck test build --affected`. 4. turbo local cache persisted via actions/cache. 5. concurrency cancels superseded runs.
  Verify: `pnpm dlx @action-validator/cli .github/workflows/ci.yml` (or YAML parse) and green run on GitHub after push.

### Order
S0.1.1 → S0.2.1 → (S0.2.2 ∥ S0.1.2) ; S0.3.1 in parallel from the start (own file).

## Phase 1 — Platform foundation + Module 1 Procurement ("Buying")

Sources: `sources/discovery-answers.md` (§1–5), `sources/pdf/*` (Console screens p5–7 = Buying), `sources/ginesys/features.md`,
`sources/codecanyon/shortlist.md` + `img/`, `docs/design-system.md`. ADR-013..022.
Done = every Buying screen works on seed data (list, view, create, edit, delete, status actions), changes persist in the browser,
Opus tests + Playwright flows green, demo deployed to Vercel, user approves.

Developers: A = design system (`packages/ui`), B = domain + data (`packages/domain`, `apps/web/src/data`),
C = app shell (`apps/web/app` layout + `apps/web/src/shell`). Each in its own worktree. No file is owned by two developers.

### T1.1 Design system to spec (dev A, worktree `p1-ui`)
- **S1.1.1 Tokens + formatters** — M — deps: none
  Files: `packages/ui/src/styles/tokens.css`, `globals.css`, `src/lib/format.ts`, `src/styles/tokens.test.ts` (update to spec), `src/lib/format.test.ts`
  AC: 1. tokens = `docs/design-tokens.css` (light only, `.dark` and `@custom-variant dark` removed, ADR-022). 2. `@theme inline` exposes colors incl. status tones, swatches, ink-*, `--font-sans/display/mono`, radius scale. 3. base layer: body ivory/ink/Manrope, h1–h3 display font, `[data-numeric]`/`.font-mono` tabular slashed-zero. 4. `format.ts`: `formatINR(1112460)` → `₹11,12,460`, `formatINRCompact` → `₹38.6 L` / `₹1.84 Cr` per spec, `formatQty(1080,'m')` → `1,080 m`, `formatDate`/`formatDateTime` (`13 Apr`, `13 Apr 09:30`), foreign currency `formatMoney(amount, 'USD')`.
  Verify: `pnpm turbo run test typecheck lint --filter=@enzi/ui`
- **S1.1.2 Primitives** — M — deps: S1.1.1
  Files: `components/button.tsx` (variants primary/outline/ghost/link/destructive/dark; sizes sm/default/lg; loading), `status-pill.tsx` (+ `status-tones.ts` tones amber/green/blue/red/neutral/ink; CountBadge), `field.tsx` (Label, Input, Textarea, Select via Radix, FieldError, hint), `card.tsx` (restyle), `skeleton.tsx`
  AC: spec §5 rows Button, StatusPill, CountBadge, Form field, Loading. Unknown variant/tone → default (ADR-009). All exported from index.
  Verify: same as above
- **S1.1.3 Display composites** — M — deps: S1.1.2
  Files: `kpi.tsx` (KpiTile, KpiStrip), `fact-row.tsx`, `list-row.tsx`, `progress.tsx` (ProgressBar + segmented), `misc.tsx` (Swatch, Avatar, EmptyState, ErrorState, PaviiHint, DetailPanel, HistoryTimeline, DoneList)
  AC: spec §5 rows for each; accessible names; no hard-coded colours.
- **S1.1.4 Navigation + overlays** — M — deps: S1.1.2
  Files: `segmented-control.tsx` (Radix Tabs), `filter-chips.tsx` (Radix ToggleGroup), `stepper.tsx` (lifecycle; `aria-current="step"`), `overlays.tsx` (Dialog, AlertDialog confirm, Sheet, DropdownMenu, Tooltip — Radix), `toast.tsx` (sonner wrapper)
- **S1.1.5 DataTable** — M — deps: S1.1.2
  Files: `data-table.tsx` (TanStack Table: column defs, sort, global search, column filters, pagination 25/50/100, row click, numeric right-aligned mono, highlight cell/row, empty/loading states, caption), `data-table.test.tsx`
  AC: renders 1,000 rows paginated without lag; sort toggles; search filters; row click callback; empty state text.

### T1.2 Domain + data layer (dev B, worktree `p1-data`)
- **S1.2.1 `@enzi/domain` package + masters** — M — deps: none
  Files: `packages/domain/{package.json,tsconfig.json,vitest.config.ts,src/index.ts,src/masters.ts}`
  AC: source-only package like `@enzi/ui`; zod 4 schemas + types: Company (ENZI Singapore SGD, ENZI India INR), Location (kind mill|factory|warehouse|store|office, country), Supplier (kind mill|factory|trims|forwarder|packaging, country, currency, paymentTerms text, contacts, status active|on-hold, rating), Material (kind fabric|trim|packaging|garment, code, name, colour, uom m|kg|roll|pcs, conversion m-per-kg / m-per-roll, gsm, composition, hsn), Currency, FxRate (date, from, to, rate), User (id, name, role founder|sourcing|designer|qc|finance|warehouse). `nextNumber(prefix, existing)` → `PO-IN-000213`.
  Verify: `pnpm turbo run test typecheck lint --filter=@enzi/domain`
- **S1.2.2 Repository port + local adapter** — M — deps: S1.2.1
  Files: `packages/domain/src/repository.ts` (port types: `ListQuery {search, filters, sort, page, pageSize}`, `Page<T>`, `Repository<T>`), `apps/web/src/data/local-store.ts` (generic `createLocalRepository({name, schema, seed, version})`: localStorage `enzi:v{version}:{name}`, validates writes with zod, id + timestamps, async API, `resetAll()`), tests
  AC: list search/filter/sort/paginate; create/update/remove persist across reload (jsdom localStorage); invalid write rejects with field errors; corrupted storage falls back to seed; SSR-safe (no `window` at import).
- **S1.2.3 Query layer + session** — M — deps: S1.2.2
  Files: `apps/web/src/data/{providers.tsx,entity-hooks.ts,session.tsx,permissions.ts}` + tests
  AC: QueryClient (staleTime 30 s); `createEntityHooks(key, repo)` → `useList(query)`, `useOne(id)`, `useCreate/useUpdate/useRemove` with invalidation; session store with demo users from seed, persisted; `can(user, action)` with rules from discovery answers (2.8 sourcing raises PO, founder changes price; 2.6 designer+founder approve sample; 6.8 head office adjusts stock).
- **S1.2.4 Master seed data** — S — deps: S1.2.1
  Files: `apps/web/src/data/seed/{companies,locations,suppliers,materials,users,fx}.json`
  AC: realistic ENZI demo data: 2 companies; locations incl. Bhiwandi warehouse, 4 stores (Mumbai Bandra, Delhi Khan Market, Bengaluru Indiranagar, Hyderabad Jubilee Hills), 4 factories (e.g. Kavya Apparels Tiruppur, Lanka Knit Works Colombo), 6 mills across the 8 sourcing countries; ~14 suppliers; ~40 materials (fabrics with ENZI colours Ember/Bone/Charcoal/Sage/Navy/Stone, trims); users Sujith (founder), Aditi Rao (sourcing), Meera Iyer (qc), Farah Khan (finance), Rajesh Patil (warehouse), a designer. Fictional companies only.

### T1.3 App shell (dev C, worktree `p1-shell`) — starts after S1.1.1 is merged
- **S1.3.1 Root layout, fonts, console shell** — M
  Files: `apps/web/app/layout.tsx` (next/font: Manrope, Bricolage Grotesque, IBM Plex Mono → CSS vars), `app/(console)/layout.tsx`, `src/shell/{sidebar.tsx,topbar.tsx,nav.ts}`
  AC: spec §4: ink sidebar 208 px (brand, "Head office", user card with role, groups with uppercase labels, lucide icons, count badge, active state, Settings at bottom, collapsible sub-items for the active module), top bar (search box placeholder "Find a style, an order, a person — or ask Pavii", `/` focuses it; "Online · all saved"). Nav: Today · Needs attention | OPERATIONS: Buying, Stock, Warehouse, Making | SELLING: Selling | COMPANY: Money, Reports | Settings. Sidebar collapses to a sheet < 1024 px.
- **S1.3.2 Page header + placeholders + sign-in** — S
  Files: `src/shell/page-header.tsx` (eyebrow, title, subtitle, actions slot, back link), `app/(console)/[...slug]` placeholder or per-module `page.tsx` "Coming next" pages, `app/sign-in/page.tsx` (visual only, continues to /today), `app/page.tsx` → redirect `/today`
  AC: every nav link resolves; placeholder says which module and that it comes after Buying.
- **S1.3.3 Demo controls** — S — deps: S1.2.3
  Files: user switcher in the sidebar user card (DropdownMenu), "Reset demo data" in Settings page, providers wired in `(console)/layout.tsx`
  AC: switching user changes greeting, nav badge and permissions immediately; reset restores seed after confirm.

### T1.4+ Procurement screens — planned after `sources/ginesys/features.md` lands (see below)

## Phase 2+ — Inventory, Sales & Distribution, Warehouse, Production, Finance
One module per phase, each after the user's approval of the previous one (ADR-014).
