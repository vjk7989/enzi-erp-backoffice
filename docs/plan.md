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

### Procurement (Buying) — scope
Baseline = Ginesys §1 [core] items (`sources/ginesys/features.md`); plus ENZI needs (discovery §2, §5; Selvedge p5):
sample-approval gate, supplier contracts with 60-day expiry reminder, multi-company buying (ENZI Singapore pays suppliers, 1.9),
multi-currency + FX rate (1.8), fabric unit conversion m/kg/roll (2.4), short/late/wrong delivery handling (2.10, Console p5–7),
founder-only price change (2.8), supplier performance. Flows/fields from Perfex Purchase screenshots (`sources/codecanyon/img/perfex-*`).
Out of this module (later modules): QC inspections (Making/Quality), shipments & landed cost (Stock/Shipping), payment runs (Money), GST/TDS postings (Money).

Document chain: Requisition → Quote request (RFQ, compare, award) → [Sample approval gate] → Purchase order → Receipt (GRN) →
Supplier invoice (3-way match) → Returns & notes (debit note, credit-note request, goods return). Contracts and Suppliers are masters.

Statuses (single source in `packages/domain`):
- Requisition: draft → submitted → approved | rejected | withdrawn → converted
- Quote request: draft → sent → quotes-in → awarded | cancelled
- Sample: requested → received → designer-approved → approved | rejected (new round = new sample)
- PO: draft → sent → confirmed → in-production → shipped → partly-received → received → closed; cancelled from draft/sent/confirmed; "cancel the remainder" closes a partly-received PO
- Receipt: draft → posted (posting adds received qty to PO lines; PO status follows)
- Supplier invoice: draft → matched | difference → approved → paid; on-hold
- Return/note: raised → acknowledged → settled
- Contract: active → expiring (≤60 days) → expired; renewed

Shared rules: every write adds an activity entry (who, when, sentence); only founder edits price on a non-draft PO; sourcing or founder
raises PO; designer AND founder approve a sample; a PO line for a material flagged `needsSample` cannot be confirmed without an approved
sample; receipt above ordered × (1 + tolerance%) is refused; late = due date passed and not fully received.

Ownership (no shared files): each entity = `packages/domain/src/procurement/<entity>.ts` (exported via subpath `@enzi/domain/procurement/<entity>`),
`apps/web/src/modules/buying/<entity>/` (data.ts repo+hooks, components, screens), seed `apps/web/src/data/seed/buying/<entity>.json`,
routes `apps/web/app/(console)/buying/<route>/`.

### T1.4 Shared buying plumbing (dev B) — deps: T1.2
- **S1.4.1 Activity log + attention model** — S. Files: `packages/domain/src/activity.ts`, `apps/web/src/data/activity.ts`. AC: `Activity {id, recordType, recordId, at, by, text}`; `logActivity()`; `useActivity(recordType, recordId)` newest first. `AttentionItem {id, kind, title, detail, recordHref, ownerId, dueAt, severity}` type used by Today.
- **S1.4.2 Domain subpath exports** — S. Files: `packages/domain/package.json`. AC: `"./procurement/*": "./src/procurement/*.ts"`, `"./activity"` etc.

### T1.5 Purchase orders (dev A) — deps: T1.1, T1.4
- **S1.5.1 PO domain + seed + hooks** — M. `purchase-order.ts`: schema, line totals, charges, currency/fx → INR value, transitions `canTransition(po, to, user)`, `receivedQty`, `isLate(po, today)`, price-edit permission, sample gate check fn. Seed ~30 POs across all statuses, 2 companies, INR/USD/EUR, incl. PO-IN-000212 (Core jersey · Ember, 1,200 m, 1,080 received, short 120 m) from the design.
- **S1.5.2 PO list** — M. `/buying/purchase-orders`: FilterChips by status group (Open · Late · Awaiting receipt · Draft · Closed · All), filters supplier/company/currency, search, DataTable (number mono, supplier, for, value ₹, due, status pill, received %), row → detail, "New purchase order" primary. URL keeps filters.
- **S1.5.3 PO detail + actions** — L. `/buying/purchase-orders/[id]` per Console p7: back link, number + status pill, title sentence, Stepper lifecycle, decision card when short/late/over (Ask for a credit note → creates a credit-note request draft via T1.13 API or stub action; Accept the short delivery; Record a delivery → receipt form), lines table Ordered/Received/Invoiced/Difference with highlight, Delivery/Inspection/Invoice cards, DetailPanel (Supplier link, Bought by, Delivered to, Value, For, Owner), HistoryTimeline. Actions menu by status: Send, Mark confirmed, In production, Shipped, Change this order, Cancel the remainder, Close, Duplicate, Delete draft (confirm dialog). Toast on every action.
- **S1.5.4 PO create/edit form** — L. `/buying/purchase-orders/new` and `/[id]/edit`: react-hook-form + zod; buying company, supplier (pre-fills currency, terms), deliver to, currency + FX (from fx seed, editable), lines (material picker, qty with uom, unit conversion hint m↔kg↔roll from material, rate, tax %, tolerance %, due date; add/remove/duplicate line), charges (freight, insurance, duty, other), notes; totals panel (currency and ₹). Price fields read-only for non-founder on non-draft. Save draft / Save and send. Prefill from `?fromQuote=` and `?fromRequisition=`.

### T1.6 Receipts (GRN) (dev A) — deps: T1.5
- **S1.6.1 Receipt domain + seed + posting** — M. Posting updates PO lines' received qty and PO status in one operation (with activity entries); tolerance refusal; qc state per line (awaiting-inspection default).
- **S1.6.2 Receipt screens** — M. List, detail, new from PO (`?po=`; prefilled remaining qty per line; receiving location; date; notes), post action.

### T1.7 Suppliers + materials (dev B) — deps: T1.2
- **S1.7.1 Suppliers list + detail** — M. List (kind chips mill/factory/trims/forwarder, country, status, search). Detail: profile, contacts, terms, currency, open POs, contracts, performance tiles (on-time %, short %, spend this year) computed from POs/receipts.
- **S1.7.2 Supplier form + on-hold** — M. Create/edit/delete (blocked if referenced), put on hold / release (held supplier cannot get new PO).
- **S1.7.3 Materials** — M. `/buying/materials` list + form: kind, code, colour + swatch, uom, conversions, gsm, composition, needsSample flag, preferred supplier. Add to Buying nav.

### T1.8 Contracts (dev B) — deps: T1.7
- **S1.8.1 Contract domain + seed + screens** — M. List with Expiring/Active/Expired chips (expiring = end ≤ 60 days), detail, form, renew (creates next period), attention items for expiring.

### T1.9 Requisitions (dev C) — deps: T1.2, T1.3
- **S1.9.1 Domain + seed + list/detail/form** — M. Lines by material or free text; submit, approve/reject (reject needs a reason), withdraw.
- **S1.9.2 Convert** — S. "Ask suppliers for quotes" → new RFQ prefilled; "Raise a purchase order" → PO form `?fromRequisition=`; status converted.

### T1.10 Quote requests (dev C) — deps: T1.9, S1.5.1
- **S1.10.1 RFQ domain + seed + list/detail/form** — M. Suppliers invited, lines, due date; record a supplier's quote (rates per line, lead time, valid until, note).
- **S1.10.2 Compare and award** — M. Side-by-side table (supplier columns, unit price/total, lead time; cheapest per line marked), comparison note, award → PO draft `?fromQuote=`.

### T1.11 Samples (dev C) — deps: T1.2
- **S1.11.1 Sample domain + seed + screens** — M. List (awaiting designer / awaiting founder / approved / rejected), detail with two approval slots, approve/reject per role (permissions), new round, photos placeholder tiles.

### T1.12 Supplier invoices (dev A) — deps: T1.6
- **S1.12.1 Domain + seed + 3-way match** — M. Match PO rate × received qty vs invoiced qty/rate per line → matched | difference (amount).
- **S1.12.2 Screens** — M. List (Matched · Difference to resolve · On hold · Approved · Paid), detail with match table (highlight differences), actions approve/hold/mark paid/ask credit note; new from PO.

### T1.13 Returns and notes (dev A) — deps: T1.12
- **S1.13.1 Domain + seed + screens** — M. Types debit note / credit-note request / goods return; from PO, receipt or invoice prefilled (e.g. short 120 m × ₹312 + GST); raised → acknowledged → settled.

### T1.14 Buying reports (dev B) — deps: T1.5–T1.8
- **S1.14.1 Reports** — M. `/buying/reports`: PO status, late POs, receipts register, invoice register, supplier performance, spend by supplier/material kind. Date-range + company filter, CSV export.

### T1.15 Today, Needs attention, Overview, search (dev C) — deps: T1.5–T1.13
- **S1.15.1 Attention engine** — M. Computes AttentionItems from all buying entities (short delivery, late PO, quotes in to award, samples awaiting the current user, invoice difference, contract expiring, requisition awaiting approval) with owner and deadline.
- **S1.15.2 Today** — M. Per Console p5 for the current user: greeting, segmented progress, one open TaskCard with real actions, "Up next" ListRows, Done today, Coming up this week.
- **S1.15.3 Needs attention + Buying overview** — M. Attention list with owner/deadline filters; `/buying` overview: KPI tiles, pipeline KpiStrip, late POs table, supplier performance snippet.
- **S1.15.4 Global search** — S. Top-bar search across POs, suppliers, materials, requisitions; `/` focuses; Enter opens a result list.

### T1.16 Verify + ship (orchestrator) — deps: all
- **S1.16.1 Playwright flows** (test writer): raise PO → send → confirm → receive short → credit note; requisition → RFQ → award → PO; sample two-step approval; supplier CRUD; reset demo data.
- **S1.16.2 Vercel preview deploy** and report to the user for approval.

## Phase 2+ — Inventory, Sales & Distribution, Warehouse, Production, Finance
One module per phase, each after the user's approval of the previous one (ADR-014).
