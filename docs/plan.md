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

## Phase 2 — Module 2 Inventory ("Stock")

Sources: `sources/ginesys/inventory/features.md` (baseline), `sources/discovery-answers.md` §5.2, §6, §7.4, §8.8, §8.10, §9.1–9.3, §11.1–11.2,
Selvedge p4, p8 (stock ledger), p14 (Stock tabs), p15 (stores/zones), Console p3 (Stock lookbook), p4, p13 (transfer "Resolve the difference").
Done = every Stock screen works on seed data with the ledger as the only source of quantities, RBAC applied, Opus tests + e2e green,
demo republished to GitHub Pages, user approves.

Principles (ADR-032): one append-only stock ledger; quantities are never stored on SKUs/locations, always summed from movements;
a correction is a new reversing movement; each piece has one place, one owner (company), one state; owner changes without moving.
States: on-the-way · awaiting-inspection · ready · reserved · held · rejected · rework. Sellable = ready − reserved; online channel keeps a
2-unit buffer per SKU per location (7.4). Same price everywhere (6.7).

### Wave 1 (parallel)
- **S2.1.1 Styles and sizes (dev A)** — `packages/domain/src/product/style.ts`; seed ~24 styles from ENZI categories (men's/women's/others,
  intro p12) × 2–4 colours (Ember/Bone/Charcoal/Sage/Navy/Stone…) × XS–XXL; SKU id `sku-<style>-<colour>-<size>`, code
  `ENZ-SS27-<STYLE>-<CLR>-<SIZE>`; fields: name, category (tops/bottoms/layers/accessories), season, MRP ₹ (same everywhere), cost ₹, HSN,
  status active|discontinued, min/max per size default. Screens `/stock/styles` list (search, category chips), detail (colour×size grid
  of SKUs), form. Permission `style.manage`.
- **S2.1.2 Locations, zones, bins + roles (dev B)** — extend Location: zones (floor, backroom, returns, take-back) and bins (rack-bin codes
  for the warehouse, 6.3). Screens `/stock/locations` list/detail/form. Access: new role `store` (store manager; demo user Priya Nair,
  Mumbai · Bandra), new actions `style.manage`, `location.manage`, `transfer.request`, `transfer.dispatch`, `transfer.receive`,
  `transfer.resolve`, `stock.adjust` (exists: head office 6.8), `stock.count`, `stock.release` (qc), `stockLevels.manage`;
  areas: stock visible to founder, sourcing, qc, finance, warehouse, store, auditor. Roles page + tests updated.
- **S2.1.3 Stock ledger (dev C)** — `packages/domain/src/stock/ledger.ts`: Movement {id, at, skuId, locationId, binId?, state, ownerId
  (company), qty ±, kind (receipt, transfer-out, transfer-in, state-change, owner-change, adjustment, count-correction, reversal, opening),
  reason, refType, refId, by}; pure fns: balances(movements, filters) by sku×location×state×owner, sellable(), lowOrOut(min), reverse(),
  stateChange() as a paired movement, ownerChange() at customs; append-only repository wrapper (create only; update/remove throw).
  Seed opening movements giving realistic balances over Bhiwandi warehouse + 4 stores + on-the-way + awaiting inspection, consistent with
  the Console p3 figures (Pace Tee Ember: XS 12, S 22, M 20, L 16, XL 13, XXL out; Hyderabad out; 240 arriving Friday).

### Wave 2 (parallel, after wave 1)
- **S2.2.1 Stock views (dev C)** — `/stock` with SegmentedControl: Lookbook (Console p3: cards with SizeGrid, place chips, category filter,
  side panel "Ready to sell, by place", "Not ready to sell yet" pills, actions Send to a store / Reorder / Trace), By style and size
  (Selvedge p14 grid, running-low amber + "Out"), Where it is (SKU × location × state table, filters), By state, What can be sold
  (sellable incl. online buffer), Accounting view (qty × cost, by location and owner). SKU page `/stock/sku/view?id=`: balances + movement
  history newest first.
- **S2.2.2 Transfers (dev A)** — `/stock/transfers` list/view/new: Requested → Picked → Dispatched (stock moves to on-the-way at
  destination) → Received / Received short → Resolve the difference sheet (Console p13: Found / Claim from the courier / Write off with
  reason; must account for every missing piece) → Closed. Store staff receive and report differences (8.10); warehouse dispatches
  (9.3). Every step writes ledger movements. Attention item: received short → owner + deadline.
- **S2.2.3 Adjustments and counts (dev B)** — `/stock/adjustments` (head office only, reason picklist: damaged, found, theft/loss,
  sample, data correction; note; posts movements) and `/stock/counts` (plan: weekly section count per store / quarterly full count (6.6);
  count sheet by bin/section; variance vs ledger at freeze; approve → count-correction movements). Attention: "Stock difference at
  count" with owner + deadline (11.2).
### Wave 3
- **S2.3.1 Stock levels + replenishment (dev A)** — min/max per SKU per store (9.1); suggestions when below min: quantity to max, from the
  warehouse's sellable stock; scarce stock goes to the best-selling store first (9.2, seed 4-week sales per store-SKU as a stand-in until
  Selling exists); "Create transfers" turns suggestions into requested transfers. Similar-item suggestion when the warehouse is out (9.12).
- **S2.3.2 Buying → Stock integration (dev B)** — posting a Buying receipt of garments writes receipt movements (awaiting-inspection,
  owner = buying company); QC release (`stock.release`): pass → ready, hold → held, reject → rejected (simple action until the Making
  module adds inspections); owner change at Indian customs action (Singapore → India) on stock (5.2, 1.3).
- **S2.3.3 Stock home, reports, search (dev C)** — Today/attention: stock-outs, received-short transfers, count differences; Stock reports
  (on hand, movements register, stock-outs, valuation, transfer register) with CSV; search includes styles/SKUs/transfers.
### Verify + ship
- **S2.4.1 E2E** (test writer): per-role Stock flows; transfer received short → resolve; count → variance → approve; QC release.
- **S2.4.2 Republish to GitHub Pages** and report for approval.

## Phase 1b — Buying v2 (user request: match and beat other ERPs before Inventory continues)

Sources: `docs/procurement-gap-audit.md` (Ginesys, 91 features), `docs/benchmark/procurement.md` (Odoo, SAP/Ariba, NetSuite,
Dynamics 365, Zoho; designs for work orders, PO templates, approvals, price comparison, multiple quotations). ADR-033.
Done = every item below works on seed data with RBAC, Opus tests + e2e green, republished, user approves.

### Wave B1 (parallel, disjoint files)
- **SB1.1 Approval engine + PO approvals (dev A)** — `packages/domain/src/procurement/approvals.ts`: rules {document (po|template|work-order),
  minValueInr, maxValueInr?, supplierIds?, categories?, companyIds?, levels: role[] (1–3)}; evaluate(doc) → required levels; actions submit,
  approve, reject (reason), return (comment), withdraw; history; delegation not now. PO gets `pending-approval` between draft and sent;
  Send = submit when a rule applies; a founder price/qty change on a sent PO sets `revision+1` and re-submits when the new value needs it;
  PO amendment log (version, who, what changed). Settings → Approval rules page (founder: `approvals.manage`), seeded demo rules
  (PO ≥ ₹2,00,000 → founder; ≥ ₹10,00,000 → founder then finance) clearly labelled "demo thresholds — ENZI to confirm".
  ApprovalPanel component on the PO page (levels, who acted, buttons by permission `po.approve` per level role). Today/attention:
  "Waiting for your approval".
- **SB1.2 PO templates + supplier price lists (dev B)** — `templates/` module: template {name, supplier?, company, currency, lines
  (material, qty, unit, rate?), notes, status draft→pending-approval→approved→archived; editing approved → draft}; list (status chips,
  search), detail, form; approval via the SB1.1 engine contract (`document: "template"`; until merged, submit marks approved for founder
  only — keep behind one helper); "Start a PO from this template" → PO form prefill (extend `purchase-orders/prefill.ts`). Price lists:
  supplier × material × rate × currency × valid from/to; PO form fills the rate from the active price list and shows "Agreed rate" chip;
  rate above the agreed rate shows an amber note.
- **SB1.3 Quotations v2 + registers (dev C)** — quote request: response deadline, enforce `validUntil` (expired quotes cannot win), reject
  reason per losing quote, award PER LINE (each line to any supplier that quoted it) → one draft PO per awarded supplier with the
  "why this supplier" note; compare grid adds lead time, terms, validity rows and a "last paid / % vs last paid" chip from past POs.
  Reports: PO tracking register (ordered / received / cancelled / pending per line) and returns register (open notes, amounts).
### Wave B2 (after B1 merges)
- **SB2.1 Work orders (dev A)** — PO `kind: "job-work"` with components (materials ENZI supplies, qty per garment × order qty) and
  issue-materials step (warehouse; writes a stock movement when Stock is merged — until then a recorded issue); statuses draft →
  pending-approval → released → materials-issued → in-progress → part-received → received → closed / cancelled; goes through approvals;
  list filter "Work orders".
- **SB2.2 Printable PO and work order (dev B)** — print view (`/buying/purchase-orders/print?id=`): company letterhead block, supplier
  address, PO number/date/revision, lines with tax and discount, charges, totals in currency and ₹, terms, approval stamp, signature lines;
  print CSS; "Print or save as PDF" button (browser print). Same for work orders.
- **SB2.3 PO cancellation, line discount, attachments (dev C)** — cancel with reason and cancelled qty per line (pending qty released);
  line `discountPct` in totals; attachments (name, size, type; images ≤ 300 KB kept as data URL in the browser demo) on PO, receipt,
  invoice.
### Verify + ship
- **SB3.1 E2E (test writer)**: approvals per threshold and role, template → approve → PO, per-line award → two POs, work order
  issue → receive, print view, cancellation.
- **SB3.2 Republish to GitHub Pages**, report to the user, then continue Phase 2 waves 2–3.

## Phase 3 — Module 3 Sales & Distribution ("Selling")

Sources: `docs/benchmark/sales-distribution.md` (§1–§5, P1 list), `sources/discovery-answers.md` §6.7, §7, §8, §9.4–9.12, §11.1–11.2,
§11.7, §11.9, §13; Ginesys baseline `sources/ginesys/features.md` §3 (B2B items N/A for ENZI); ADR-029, ADR-030, ADR-032 + addenda 1–5, ADR-034.
Done = every Selling screen works on seed data with the stock ledger as the only source of quantities, GST invoices and credit notes
numbered per registration, RBAC applied (incl. new `support` role), replenishment ranks stores by real store sales, Opus tests + e2e
green, demo republished to GitHub Pages, user approves.

Principles (ADR-034):
- Web orders exist only after payment succeeds (7.3); website, payment gateway, card machine, OTP and WhatsApp/email are simulated by
  actions labelled "(demo)" — nothing is sent or charged. No COD (7.6).
- Stock moves only through the ledger: payment → ready→reserved at Bhiwandi (online sellable = ready − 2, 7.4); cancel/change size →
  reserved→ready; ship → `sale` out of reserved; till sale → `sale` out of ready at the store; returns and RTO → `sale-return` into
  awaiting-inspection at the receiving place; inspection → ready / rework / rejected. Ledger first, record kept only if the ledger
  accepts; every multi-step action guarded against double clicks.
- Same price everywhere (6.7): style MRP, or the style's member price for a member, in every store and online. No discount field (8.3).
  Shipping ₹0 until 7.5 is decided.
- GST (demo-level, adviser confirms 7.10/8.6): MRP tax-inclusive; HSN 61xx/62xx 5% when per-piece value before tax ≤ ₹2,500, else 18%;
  other HSN 18%. Place of supply = delivery state (web) or store state (till); same state as the registration → CGST + SGST, else IGST.
  Numbers consecutive per GSTIN × financial year (Apr–Mar) × series, ≤ 16 chars (`MH-W-2627-000001`, `MH-BD-2627-00001`,
  `MH-CN-2627-00001`). Invoices are never edited or deleted.
- Refunds are store credit only, no fee (9.5, 9.6); a credit note against the original invoice for every refund; points earned reversed,
  points spent restored pro rata (13.7); exchange = new order paid from that credit, only after the return is received (9.7).
- Loyalty placeholders "ENZI to decide" (13.3, 13.4): 1 point per ₹100 paid by cash/card/UPI, 1 point = ₹1, FIFO expiry after 12 months
  (13.5); tiers Member and Founding member (first 500 members, 2× earn, 13.8).
- Routes `/selling/<collection>` with `?id=` record pages via `links.ts`; logic `apps/web/src/modules/selling/<entity>/`; domain
  `packages/domain/src/sales/<entity>.ts` (`@enzi/domain/sales/*`); seeds `apps/web/src/data/seed/selling/`.
- Picking stays one confirm step; picklist batches, scanning and short picks belong to the Warehouse module.

Shared-file owners per wave (no one else edits them in that wave):
| Wave | nav.ts, access.ts, links.ts, masters.ts, users.json | activity.ts, attention/engine.ts, use-attention.ts | domain package.json, stock/ledger.ts, stock/ledger/data.ts | search.ts |
|---|---|---|---|---|
| 1 | A | — | B | — |
| 2 | A (only if a gap appears) | — | — (seeds go into files pre-registered in S3.1.2) | — |
| 3 | A (only if a gap appears) | — | — | — |
| 4 | A | A | B (ledger/data.ts, stock/levels.ts) | C |
Pre-registered empty seed files: S3.1.2 registers `seed/selling/{order,pos,return}-movements.json` in `ledger/data.ts`; S3.2.6 registers
`seed/selling/{tax-invoices-web,tax-invoices-pos,credit-notes}.json`. Route files under `apps/web/app/(console)/selling/**` are thin wrappers.

Standard web verify suffix (below "+ std"): `pnpm --filter web lint && pnpm turbo run typecheck --concurrency=1`.

### Wave 1 — foundations (parallel)
- **S3.1.1 Selling access, `support` role, nav and links (A)** — M. Files: access.ts, masters.ts (USER_ROLES), seed users.json, nav.ts, links.ts.
  AC: 1. Role `support` "Customer service" (9.11), demo user Neha Kulkarni `neha@enzi.example` / `support-demo`. 2. Area selling = founder,
  finance, warehouse, store, support, auditor; support also sees today, attention, stock (read), settings. 3. Actions: `order.create`
  founder+support; `order.change` founder+support; `order.fulfil` founder+warehouse; `shipment.update` founder+warehouse+support;
  `customer.manage` founder+support+store; `loyalty.manage` founder; `salesReturn.manage` founder+support; `salesReturn.inspect`
  founder+warehouse+store; `pos.sell` founder+store; `till.review` founder+finance; auditor none. 4. Selling nav children: Overview,
  Orders, Shipments, Customer returns, Till, Till sessions, Customers and members, Membership rules, Tax invoices, Reports. 5. Link kinds
  orders, shipments, customer-returns, customers, sales, till-sessions, tax-invoices, credit-notes under /selling; `taxInvoicePrintHref`.
  6. Roles page lists 9 roles.
  Verify: `cd packages/domain && npx vitest run src/access && cd ../../apps/web && npx vitest run src/shell src/data src/modules/settings` + std
- **S3.1.2 Ledger sale kinds + web order domain (B)** — L. Files: stock/ledger.ts, sales/order.ts (new), domain package.json (`./sales/*`),
  stock/ledger/data.ts (+ empty selling movement seeds).
  AC: 1. Kinds `sale` (out of ready or reserved) and `sale-return` (in, awaiting-inspection); `saleOut`, `saleReturnIn` refuse qty ≤ 0; the
  guard refuses a sale below zero. 2. Order {number `ENZ-100245`, channel web, customerId, ship-to {name, line, city, stateCode, 6-digit
  pin}, lines {skuId, qty, unitPrice, reservedQty, shippedQty, cancelledQty, returnedQty}, payment {upi|card|netbanking|wallet, gatewayRef
  `DEMO-PAY-…`, paidAt, amount, storeCredit, points}, shipping ₹0}. 3. `reserve` at loc-bhiwandi, owner co-in only, at most ready − 2 per
  SKU, unbinned first then bins, refType sales-order; the rest waits; `reserveWaiting()` retries. 4. `cancelLines`/`changeSize` only before
  dispatch (7.8), change size = release + reserve in one batch, refused when the new size is not sellable online. 5. Derived status paid →
  reserved | waiting → picked → packed → partly-shipped → shipped → delivered; cancelled. 6. Seed ledger still validates.
  Verify: `cd packages/domain && npx vitest run src/sales src/stock && cd ../../apps/web && npx vitest run src/modules/stock/ledger && pnpm turbo run typecheck --concurrency=1`
- **S3.1.3 Pricing, GST and invoice numbering (C)** — M. Files: sales/pricing.ts, sales/gst.ts, sales/invoice.ts (new), product/style.ts
  (optional `memberPrice` < mrp), seed selling/gst-registrations.json.
  AC: 1. `priceFor(style, {member})`. 2. GST split of tax-inclusive price: ₹2,499 apparel → 5%, taxable ₹2,380.00, tax ₹119.00; ₹2,799
  → 18%, taxable ₹2,372.03, tax ₹426.97; HSN 4202 → 18%; CGST/SGST halves, odd paisa to SGST; IGST when place of supply ≠ registration
  state. 3. Demo registrations (valid-format fictional GSTINs): MH 27 (Bhiwandi, Bandra, head office), DL 07 (Khan Market), KA 29
  (Indiranagar), TG 36 (Jubilee Hills); `registrationFor(locationId)`. 4. `financialYear('2026-12-11')` = `2627`; `nextNumber`
  consecutive per GSTIN×FY×series, ≤ 16 chars, never reused. 5. TaxInvoice + CreditNote schemas with Rule 46/53 fields.
  Verify: `cd packages/domain && npx vitest run src/sales src/product && pnpm turbo run typecheck --concurrency=1`
- **S3.1.4 Customers, points and store credit domain (D)** — M. Files: sales/customer.ts, sales/loyalty.ts, sales/store-credit.ts (new).
  AC: 1. Customer: +91 10-digit phone normalised + unique, optional name/email, addresses with stateCode + PIN, member {joinedAt, via,
  otpVerifiedAt, tier, consent {whatsapp, email}, preferredChannel}; `findOrCreateByPhone` makes a guest; enrol needs the demo OTP.
  2. First N (500) members → Founding member. 3. Points ledger append-only (earn, redeem, reverse, restore), FIFO 12-month expiry,
  `expiringWithin(30)`, redeem > balance refused, return reverses earned + restores spent pro rata. 4. Store credit append-only (issue,
  spend, reverse), never negative. 5. `LOYALTY_RULES` placeholders "ENZI to decide".
  Verify: `cd packages/domain && npx vitest run src/sales && pnpm turbo run typecheck --concurrency=1`
- **S3.1.5 Customer messages domain (D, after S3.1.4)** — S. File: sales/message.ts.
  AC: events order-confirmed, shipped, out-for-delivery, delivered, return-received, refund-issued, points-expiring; channel = preferred
  channel; guest → WhatsApp (transactional); email only with an email and, for points-expiring, consent; status "demo – not sent".
  Verify: `cd packages/domain && npx vitest run src/sales`

### Wave 2 — data and first screens
- **S3.2.1 Customers data + seed + messages outbox (A)** — M. ~40 fictional customers (28 members, 6 Founding, 12 guests; Mumbai, Pune,
  Delhi, Gurugram, Bengaluru, Hyderabad, Chennai, Kolkata, Jaipur), some points expiring within 30 days, 3 with store credit; seed test.
- **S3.2.2 Customers and members screens + membership rules + messages panel (A)** — M. List chips Members · Guests · Points expiring
  soon · All; view with ledgers, consent, tier, messages; enrol with "Code sent (demo): 246810"; "Send expiry reminders (demo)";
  rules page editable by `loyalty.manage`, banner "placeholder values — ENZI to decide".
- **S3.2.3 Orders data + seed + list (B)** — M. ~24 paid web orders (reserved, waiting incl. Pace Tee Ember XXL, cancelled) with
  reservation movements; chips Open · Not yet shipped · Waiting for stock · Cancelled · All; `?customer=` filter; search.
- **S3.2.4 Order view + demo paid web order + cancel / change size / reserve waiting (B)** — L. "Record a paid web order (demo)" with
  member price, points/credit, method → "Payment succeeded (demo)" → order + reservation + message; stepper; `order.change` /
  `order.fulfil` gated; pre-dispatch cancel refunds as store credit (client to confirm).
- **S3.2.5 Till sale + till session domain (C)** — L. Sale with tenders cash|card|store-credit|points, no discount field, `sale` out of
  ready at the store (no buffer), points on cash+card only; one open session per store; close with expected vs counted per method,
  difference reason; open → closed → reviewed.
- **S3.2.6 Tax invoices data + register + print (C)** — M. `issueTaxInvoice` / `issueCreditNote` serialised numbering, no update/delete;
  register chips Web · per store · Credit notes; print view with Rule 46 fields, "Reverse charge: No", "demo – adviser confirms".
- **S3.2.7 Member price on styles (A)** — S. Form field "Member price (same in every store and online)"; seed Pace Tee ₹2,299, Shift
  Hoodie ₹3,999, Form Legging ₹2,699, Flex Jogger ₹2,999.

### Wave 3 — fulfilment, till, returns domain
- **S3.3.1 Customer returns domain (A)** — L. Web/RTO/store types; requested → approved | declined → in-transit → received → inspected →
  refunded; reasons per line; 15-day window placeholder; `sale-return` into awaiting-inspection; inspect per piece; refund = store credit +
  credit note + points reverse/restore + messages; exchange after refund.
- **S3.3.2 Customer reviews (A)** — S. Record a review (1–5, source, text, optional order); ≤ 2 = negative, owner support, due next day.
- **S3.3.3 Shipment domain (B)** — M. Partial shipment from reserved lines; pick list from reservation bins; pick → packed (invoice per
  shipment) → shipped (carrier, tracking; `sale` out of reserved) → out-for-delivery → delivered | undelivered (attempt 1–3) → RTO.
- **S3.3.4 Fulfilment panel + shipments screens + shipped seed (B)** — L. Pick/pack/invoice/ship on the order; shipment events; ~16
  shipped-state orders incl. Pune (CGST+SGST) and Delhi (IGST).
- **S3.3.5 Till screen + receipts + till sales seed (C)** — L. Own store only; SKU code entry + style→size picker with ready qty and
  stock elsewhere (8.8); customer by phone, enrol, member price, redeem; tenders; invoice + receipt; ~30 seeded till sales.
- **S3.3.6 Till sessions and end of day (C)** — M. Open with float; close with Expected / Counted / Difference per method; finance review;
  chips Open · Waiting for review · Difference · Reviewed; seed Khan Market short ₹200.

### Wave 4 — returns, attention, real sales, numbers
- **S3.4.1 Customer returns screens: web + RTO (A)** — L.
- **S3.4.2 Selling attention items (A)** — M. `shipment-late` (2 days, owner warehouse), `delivery-failed`, `review-negative` (owner
  support), `till-difference` (owner finance); clear when the cause clears.
- **S3.4.3 Real store sales replace the replenishment stand-in (B)** — M. `storeSales4w(movements, today)` (28 days, fallback to the
  latest sale); net-zero history seed; delete `sales-4w.json`.
- **S3.4.4 Selling overview + reports (B)** — M. KPIs by channel, not yet shipped, returns rate, till differences; daily sales summary,
  invoice register by GSTIN, credit-note register, orders not shipped, returns by reason, till sessions; CSV.
- **S3.4.5 Returns at the till (C)** — M. Same store only (8.5); inspect at the counter; store credit, credit note, points; exchange.
- **S3.4.6 Search covers Selling (C)** — S.
Wave 2–4 verify: `cd packages/domain && npx vitest run src/sales` (domain sub-tasks) and `cd apps/web && npx vitest run src/modules/selling/<area> src/data` + std; S3.4.3 adds `src/modules/stock`.

### Verify + ship
- **S3.5.1 E2E (test writer)** — web order → change size → partial shipment → invoices (IGST Delhi, CGST+SGST Pune) → ship → failed ×3 →
  RTO → credit; web return → refund + points → exchange; till open → enrol → sale with points + card → counter return → close with
  difference → finance review → attention; replenishment order changes after a store sale; roles (support cannot sell, store own till,
  auditor read-only). Verify: `cd apps/web && pnpm e2e`.
- **S3.5.2 Republish GitHub Pages + user approval.**

### Open client questions (Selling)
Shipping charge (7.5); promotions (7.9); points earn/value/tiers (13.3, 13.4); points as tender vs discount for tax (13.6); launch-offer N
and benefits (13.8); birthday offer and early access (13.1); GST rates, DL/KA/TG registrations, layouts, e-invoice/e-way bill (7.10,
8.6); refund route for pre-dispatch cancellation and RTO (9.6 vs 7.8/9.9); return window and non-returnables; support role name and
powers (9.11); late-shipment SLA (11.2); web ships only from Bhiwandi (6.1, 6.2); courier (9.4); barcodes (6.4); card machine (8.2);
payment provider shortlist (7.2); store credit/points expiry and channels; expected online volume (11.6).

## Phase 4 — Module 4 Warehouse

Sources: `docs/benchmark/warehouse.md` (§2, §5 P1-1..P1-4, P2-1, P2-3, P2-5, P2-6, P2-7), `sources/discovery-answers.md` §5.5, §5.8,
§6.2–6.4, §8.1, §9.3, §9.4, §9.8–9.9; ADR-014, ADR-032 + addenda, ADR-033 (print pages), ADR-034 + addenda 1–2, ADR-035.
Done = every Warehouse screen and handheld flow works on seed data with the stock ledger as the only source of quantities and no new
movement kind or state; RBAC applied; existing `/stock` and `/selling` routes still work; Opus tests + e2e green; demo republished to
GitHub Pages; user approves.

Principles (ADR-035):
- Warehouse is a workflow layer over Stock and Selling. New screens under `/warehouse/...`, handheld under `/m/...` (route group
  `(handheld)`: signed in, no sidebar). Transfers, moves, counts, locations, inspection stay at `/stock/...`; shipments and customer
  returns stay at `/selling/...`; Warehouse pages link to them.
- Ledger: existing kinds only. Putaway = paired `bin-move` from "no bin" (receiving area) into a bin. Transfer pick = paired
  `state-change` ready→reserved per bin under refType `transfer`; dispatch takes from that reservation; cancel after pick releases it.
  Online picking writes nothing (reserved at payment). Manifest close = existing `shipShipment` (`sale`). Reserved pieces never move
  between bins. Ledger first; every multi-step action guarded against double clicks.
- Storage: chaotic with grouping — suggest (1) a bin already holding the same style-colour with room, then (2) the first empty bin by
  code; respects bin `maxPieces` and `oneStyleColour`; ready → storage zones, held/rejected/rework → returns zone. One fixed function.
- Scanning: keyboard-wedge `ScanField` (commit on Enter). Codes: SKU `ENZ-SS27-…`, bin `A-01-03`, carton `TR-000004-C1`, shipment
  number. No camera or device API. Labels: print-styled pages with large text codes; symbology waits for 6.4 (no barcode/PDF library).
- External systems (courier handover, AWB) simulated and labelled "(demo)"; couriers Delhivery, Blue Dart, DTDC (demo).
- No new RBAC actions: `stock.move` (putaway), `transfer.dispatch`/`transfer.receive` (pick, pack, receive), `order.fulfil` (online
  pick, manifest), `receipt.post` (arrivals), `stock.count`, `location.manage` (bin rules). Area `warehouse` gains `auditor` (read).
  Store users reach `/m/receive` and `/m/count` by action, not by area.
- Logic in `packages/domain/src/warehouse/<x>.ts` (`@enzi/domain/warehouse/*`), screens in `apps/web/src/modules/warehouse/<x>/` and
  `apps/web/src/modules/handheld/`, seeds in `apps/web/src/data/seed/warehouse/`.

Shared-file owners per wave (nobody else edits them in that wave):
| Wave | access.ts, nav.ts, links.ts | stock/ledger.ts, bin-move.ts, masters.ts, domain package.json, stock/ledger/data.ts | ui index.ts | stock/transfer.ts, modules/stock/transfers/** | stock/locations/** | attention/engine.ts, use-attention.ts | search.ts |
|---|---|---|---|---|---|---|---|
| 1 | A | B | A | C | — | — | — |
| 2 | A (only if a gap) | — (seed file pre-registered in S4.1.3) | — | C | B | — | — |
| 3 | — | — | — | — | — | — | — |
| 4 | A (only if a gap) | — | — | — | — | A | C |
Pre-registered empty seed: S4.1.3 registers `seed/warehouse/putaway-movements.json` (`[]`) in `ledger/data.ts`; S4.2.1 fills it.
Route files under `app/(console)/warehouse/**` and `app/(handheld)/m/**` are thin wrappers (not counted in the 5-file limit).
"+ std" = `pnpm --filter web lint && pnpm turbo run typecheck --concurrency=1`. Seed changes break count-based tests: grep tests first;
any `*.edge.test.*` that needs a change goes to the test writer.

### Wave 1 — foundations
- **S4.1.1 Warehouse access, nav, links (A)** — M. access.ts, nav.ts, links.ts. AC: 1. area `warehouse` = founder, qc, warehouse,
  auditor; no new actions. 2. Nav children: Overview, My tasks, Arrivals, Put away, Transfer picks, Online picks, Manifests, Labels,
  Reports. 3. Link kinds `arrivals`, `transfer-batches`, `manifests` under `/warehouse`; existing kinds unchanged. 4. Roles page shows it.
  Verify: `cd packages/domain && npx vitest run src/access && cd ../../apps/web && npx vitest run src/shell src/modules/settings` + std
- **S4.1.2 ScanField + handheld shell (A)** — M. packages/ui scan-field.tsx + index.ts, src/shell/handheld-shell.tsx,
  app/(handheld)/m/{layout,page}.tsx. AC: 1. ScanField autofocus, Enter commits trimmed value and clears, empty ignored, `tone` error
  banner. 2. `/m` layout: AppProviders + RequireSignIn, big targets, top bar with user + "Back to console", no sidebar. 3. `/m` home lists
  Receive transfer, Put away, Pick, Count, each only when the user holds its action (store sees Receive + Count).
  Verify: `cd packages/ui && npx vitest run src/components/scan-field && cd ../../apps/web && npx vitest run src/shell` + std
- **S4.1.3 Ledger: putaway from no bin + bin rules (B)** — L. stock/ledger.ts, stock/bin-move.ts, masters.ts, domain package.json
  (`./warehouse/*`), stock/ledger/data.ts (+ empty seed). AC: 1. `binMove` accepts `fromBin` undefined; still refuses same bin, qty ≤ 0.
  2. `planBinMove` refuses `reserved` and `on-the-way`. 3. BinSchema optional `maxPieces` (int > 0), `oneStyleColour`; old data parses.
  4. Seed ledger validates. Verify: `cd packages/domain && npx vitest run src/stock src/masters && cd ../../apps/web && npx vitest run
  src/modules/stock/ledger src/data && pnpm turbo run typecheck --concurrency=1`
- **S4.1.4 Putaway domain (B, after S4.1.3)** — M. warehouse/putaway.ts. AC: 1. `putawayQueue` = no-bin pieces in ready/held/rejected/
  rework per SKU × state × owner. 2. `suggestBins` splits: same style-colour with room first, then first empty bin by code; ready →
  storage zones, others → returns zone; never over `maxPieces` or into a foreign `oneStyleColour` bin. 3. Nothing fits → "No bin has
  room". 4. `planPutaway` = planBinMove + rule checks on a typed bin; wrong zone / over capacity refused in one sentence.
  Verify: `cd packages/domain && npx vitest run src/warehouse && pnpm turbo run typecheck --concurrency=1`
- **S4.1.5 Scan, pick path, pick shorts (C)** — M. warehouse/scan.ts, warehouse/pick.ts, modules/warehouse/pick-shorts/data.ts.
  AC: 1. `classify(code)` → sku | bin | carton (`TR-\d{6}-C\d+`) | shipment | unknown, case-insensitive, trimmed. 2. `applyScan` +1 on
  the row; "Wrong item"; "Already complete" without changing counts. 3. `pickPath` by zone, rack, bin; no bin last. 4. `transferPickRows`
  takes binned ready stock in path order, receiving area last. 5. PickShort record {at, by, locationId, binId?, skuId, qty, reason,
  refType transfer-batch|shipment, refId} with repo + hooks.
  Verify: `cd packages/domain && npx vitest run src/warehouse && cd ../../apps/web && npx vitest run src/modules/warehouse` + std
- **S4.1.6 Transfer pick reserves, cartons, dispatch from reservation (C, after S4.1.5)** — L. stock/transfer.ts,
  modules/stock/transfers/data.ts, transfer-detail.tsx. AC: 1. `pickTransfer(rows {skuId, binId?, qty})` writes paired ready→reserved
  under refType `transfer`; short needs a reason per line; double pick refused. 2. `cartons?: {code, lines}[]`, codes `<number>-C<n>`;
  once any carton exists, cartons must hold every picked piece to dispatch. 3. `dispatchTransfer` takes this transfer's reserved pieces
  bin by bin → transfer-out (reserved) + transfer-in on-the-way. 4. Cancel after pick releases. 5. Desktop Pick uses `transferPickRows`;
  seeded transfers still load. Verify: `cd packages/domain && npx vitest run src/stock && cd ../../apps/web && npx vitest run
  src/modules/stock/transfers` + std
- **S4.1.7 Arrival + manifest domain (A)** — M. warehouse/arrival.ts, warehouse/manifest.ts. AC: 1. Arrival {ARR-0001, poId, arrivedAt,
  vehicleNo, carrier, lrAwbNo, billOfEntryNo?, cartons, documents (5.5: commercial invoice, packing list, BL/AWB, certificate of origin,
  bill of entry, insurance, inspection certificate) yes/no, note}; status derived arrived → received when a posted receipt links it;
  `missingDocuments()`. 2. Manifest {MAN-0001, courier from `DEMO_COURIERS`, shipmentIds, open|closed}; add by shipment number: packed
  only, never on two open manifests, duplicate scan no-op; remove while open; closing empty refused.
  Verify: `cd packages/domain && npx vitest run src/warehouse && pnpm turbo run typecheck --concurrency=1`

### Wave 2 — desktop screens
- **S4.2.1 Put away screen + binned seed (B)** — L. modules/warehouse/putaway/{data.ts, putaway.tsx}, seed putaway-movements.json +
  seed test. AC: 1. Bhiwandi queue with suggested bin(s); accept or type/scan another; confirm ledger first; `stock.move` only. 2. Seed
  bins most Bhiwandi ready stock by style-colour into A/B (held/rejected into R), leaving ~100–150 recent pieces unbinned; reserved stay.
  3. Seed ledger validates; stock views and order reservations pass. Verify: `cd apps/web && npx vitest run
  src/modules/warehouse/putaway src/modules/stock src/data` + std
- **S4.2.2 Bin storage rules on locations (B)** — S. location-form.tsx, location-detail.tsx. AC: max pieces + one style-colour per bin
  (`location.manage`); detail shows pieces vs max and flags breaches. Verify: `cd apps/web && npx vitest run src/modules/stock/locations` + std
- **S4.2.3 Transfer batches domain + data + requested seed (C)** — M. warehouse/transfer-batch.ts, modules/warehouse/transfer-batches/
  data.ts, seed/warehouse/transfers-requested.json, stock/transfers/data.ts. AC: 1. Batch {TB-0001, transferIds (requested, one
  warehouse), dispatchDay Tue|Fri}; a transfer in at most one open batch. 2. `combinedPickRows` by bin path. 3. `allocatePicked`: short
  pieces fall on the lower 4-week seller first (9.2), tie → request order. 4. Seed 4 more requested transfers (one per store).
  Verify: `cd packages/domain && npx vitest run src/warehouse && cd ../../apps/web && npx vitest run src/modules/warehouse
  src/modules/stock/transfers` + std
- **S4.2.4 Transfer batch screens (C)** — L. batch-list, batch-form, batch-detail, cartons. AC: 1. New batch preselects requested
  transfers ("Next dispatch: Tue/Fri (demo)"). 2. Path-ordered pick list, picked qty per row, Short + reason → PickShort; confirm
  reserves for every transfer in one guarded step (confirm function in data.ts for `/m/pick`). 3. Cartons per store, split qty, all
  pieces packed; "Print carton labels". 4. Dispatch all via existing dispatch. Verify: `cd apps/web && npx vitest run
  src/modules/warehouse/transfer-batches` + std
- **S4.2.5 Online picks (A)** — L. modules/warehouse/order-picks/{data.ts, order-picks.tsx}. AC: 1. Reserved orders not fully shipped;
  "Start picking" creates one shipment per selected order (existing createShipment). 2. Combined pick list of shipments in `pick` by bin
  path; confirm → `confirmPicked` each; Short → PickShort, shipment stays in `pick`. 3. Pack per row via existing packShipment.
  4. `order.fulfil` only; confirm function in data.ts for `/m/pick`. Verify: `cd apps/web && npx vitest run
  src/modules/warehouse/order-picks src/modules/selling/shipments` + std
- **S4.2.6 Arrivals screens (A)** — M. arrivals/{data.ts, arrivals-list, arrival-form, arrival-detail}. AC: gate entry against an open
  PO with the documents checklist; chips Waiting to receive · Documents missing · Received · All; "Receive goods" →
  `/buying/receipts/new?po=&arrival=`; `receipt.post` only; seed 3 arrivals, one with documents missing.
  Verify: `cd apps/web && npx vitest run src/modules/warehouse/arrivals` + std
- **S4.2.7 Receipt links its arrival (A, after S4.2.6)** — S. procurement/receipt.ts (`arrivalId?`), receipt-form, receipt-detail.
  AC: form keeps `?arrival=`; detail shows the arrival and missing documents; old receipts parse. Verify: `cd packages/domain && npx
  vitest run src/procurement && cd ../../apps/web && npx vitest run src/modules/buying/receipts` + std
- **S4.2.8 Manifests (B)** — M. manifests/{data.ts, manifest-list, manifest-detail}. AC: create per courier (demo); scan/type shipment
  numbers; "Close and hand over (demo)" ships every shipment in one ledger batch (carrier = courier, tracking `DEMO-AWB-…`, today);
  all-or-nothing, error names the failing shipment. Verify: `cd apps/web && npx vitest run src/modules/warehouse/manifests
  src/modules/selling/shipments` + std
- **S4.2.9 Labels (B)** — M. labels/{labels-page, label-sheet}. AC: SKU labels (style → sizes, copies), bin labels (zone or all),
  carton labels (transfer); `/warehouse/labels/print?…` print-styled sheet with code, name, size, colour, "Print or save as PDF"; note
  "barcode type to be chosen (6.4)". Verify: `cd apps/web && npx vitest run src/modules/warehouse/labels` + std

### Wave 3 — handheld + tasks
- **S4.3.1 /m/receive (C)** — M. Dispatched transfer to my place (store: own store); carton scan adds its lines, piece scan +1,
  running difference list; finish → existing `receiveTransfer` (short → existing resolve).
- **S4.3.2 /m/putaway (B)** — M. Scan SKU → suggested bin → scan bin → qty → `planPutaway`; wrong bin red banner.
- **S4.3.3 /m/pick (A)** — M. Open transfer batch or "Online orders"; next row by path; scan bin then SKU; Short + reason; finish via
  S4.2.4 / S4.2.5 confirm functions.
- **S4.3.4 /m/count (C)** — M. Open counts at my place (`canCountAt`); scan bin then pieces; existing count functions; blind.
- **S4.3.5 My tasks (B)** — M. tasks/{build.ts, tasks-page.tsx}: derived from documents (arrivals to receive, awaiting inspection (qc),
  put away, transfers to pick/pack/dispatch, online orders to pick/pack, packed not on a manifest, open manifests, customer returns to
  inspect, counts due, transfers to receive (store)), filtered by the user's actions and place.
- **S4.3.6 /m home shows my tasks (A, after S4.3.5)** — S.
Wave 3 verify: `cd apps/web && npx vitest run src/modules/handheld src/modules/warehouse/tasks` + std.

### Wave 4 — attention, numbers, search
- **S4.4.1 Warehouse attention items (A)** — M. attention/warehouse-items.ts, engine.ts, use-attention.ts: `pick-short` (warehouse, due
  next day, "Count bin X", clears when a count of that bin is approved after the short), `putaway-waiting` (no-bin pieces at Bhiwandi
  > 1 day, warehouse), `arrival-documents-missing` (sourcing, due arrival + 2 days).
- **S4.4.2 Warehouse overview (B)** — M. `/warehouse` tiles → filtered lists: to put away, transfers to pick (next dispatch day), online
  orders to pick, packed not on a manifest, open manifests by courier, bins over capacity, arrivals waiting.
- **S4.4.3 Warehouse reports (C)** — M. Bin occupancy + rule breaches; picks register with shorts; manifests by courier; arrivals
  register with document status; putaway backlog by age; CSV.
- **S4.4.4 Search covers Warehouse (C)** — S. Arrivals, transfer batches, manifests, bins (bin code → contents).
Wave 4 verify: `cd apps/web && npx vitest run src/modules/warehouse src/modules/search` + std.

### Wave 5 — census gaps (docs/benchmark/census/README.md §A), before approval
- **S4.6.1 Handheld goods receipt against an arrival or PO (dev A, M)** — `/m/receive-goods`: `receipt.post` only; lists arrivals waiting
  (and open receivable POs without an arrival); open one → expected lines from `receiptLinesFromPo` (remaining qty); ScanField +1 per SKU,
  "Damaged" toggle counts the next scans as damaged, manual +/-; running expected vs counted, short highlighted; "Finish" creates and posts
  the receipt through the same path as the desktop (arrivalId kept, short/damaged on the lines, claim raised as today); guarded; /m home link.
  Verify: `cd apps/web && npx vitest run src/modules/handheld src/modules/buying/receipts app`.
- **S4.6.2 Count plans (dev B, M)** — Stock › Counts gets "Count plans": place, scope (whole place / zones), frequency (weekly on a weekday /
  quarterly), counter role or user; `stock.count.plan` = founder + store manager for own store. Due counts are created (planned, due date set)
  when the counts page loads and a plan's next date is today or past — idempotent per plan × due date. Seed: weekly section count per store,
  quarterly full count at Bhiwandi. Verify: `cd packages/domain && npx vitest run src/stock` + `cd apps/web && npx vitest run src/modules/stock/counts`.
- **S4.6.3 Packing slip (dev C, S)** — print page `/selling/shipments/packing-slip?id=` for a packed (or later) shipment: order number, customer,
  ship-to, lines (style · colour · size, qty), pieces, no prices; "Print packing slip" on order picks "To pack" after packing and on shipment
  detail; print CSS like the PO print. Verify: `cd apps/web && npx vitest run src/modules/selling/shipments src/modules/warehouse/order-picks app`.

### Verify + ship
- **S4.5.1 E2E (test writer)** — arrival with a missing document → receipt → QC release → put away (suggestion, full-bin refusal);
  batch of 3 transfers → short pick → cartons → carton labels → dispatch; store `/m/receive` scans a carton and pieces → short →
  resolve; online picks → pack → manifest → close → shipped; `/m/count` → approve; attention; roles (store sees only receive + count,
  auditor read-only, qc sees inspection tasks). Verify: `cd apps/web && pnpm e2e`.
- **S4.5.2 Republish GitHub Pages + user approval.**

### Out of scope (why)
- Pack station / multi-box: orders are 1–3 pieces, courier undecided (9.4); pick → pack (invoice) → manifest covers the flow.
- Separate returns queue (P2-4): Selling already inspects web/RTO returns at Bhiwandi; transfer differences have the resolve sheet;
  inspected pieces land unbinned and join the one putaway queue.
- Wave picking, routing/splitting, pick-face replenishment, FIFO by lot, yard/dock, productivity (P3 / N/A).
- 3PL integration (P3-6) until 6.2 is decided; real barcode symbology and printer/device APIs until 6.4.
- Store backroom putaway (stores have zones, no bins); ASN beyond the gate checklist.

### Open client questions (Warehouse)
1. Own staff or 3PL at Bhiwandi (6.2)? Demo: own staff on ENZI screens.
2. Barcodes (6.4): who prints garment tags, Code 128 vs QR, piece-level serials? Demo: SKU tags, bin and carton labels.
3. Chaotic storage with style-colour grouping, or a fixed pick face per style? Demo: chaotic.
4. Dispatch days for store transfers (9.3 twice a week)? Demo: Tue/Fri.
5. Who may set bin rules? Demo: founder only.
6. Should a short pick trigger an automatic adjustment? Demo: raises a bin count task only (adjustments are head office, 6.8).
7. Which handheld devices (8.1); do stores use them to receive and count?
8. Courier and manifest cut-off time (9.4)?
9. Gate entry: which missing documents block receiving vs only warn? Demo: warn only.

## Phase 4b — Wave G: gap closure for approved modules (ADR-036; census README §B)
Starts after Warehouse wave 5 merges and the user approves Warehouse. Every branch is cut from main after that merge.
Done = every gap works on seed data; no new movement kind; 8.3 holds (no manual discount anywhere); edge tests + e2e green; republished; user approves.
"+ std" = `pnpm --filter web lint && pnpm turbo run typecheck --concurrency=1`. Route files under app/ are thin and don't count toward 5 files.

**Principles.** Promotions lower the line `unitPrice` (GST-inclusive) and keep `listPrice` + `promotionId`; GST and credit notes already use `unitPrice`.
Customer messages stay in `selling/messages`; supplier/staff messages go to a new demo outbox `apps/web/src/data/outbox.ts` ("demo – not sent", share link).
Reversal uses `reverse()` + `validateMovementBatch`; opening stock for a new store = a transfer request from Bhiwandi.
Shared-file owners in wave G: A — access.ts, nav.ts, settings/page.tsx (G.1 only), masters.ts, purchase-order.ts, contract.ts, return-note.ts, po-print.tsx, po-detail.tsx, local-store.ts;
B — sales/promotion.ts, customer.ts, product/style.ts, pos-sale.ts, till.ts, message.ts, till/*, messages/data.ts, attention/today.tsx;
C — order.ts, orders/*, customers/*, stock/styles/style-form.tsx, stock/locations/*, stock/reports/*, sales/similar.ts, sales/case.ts.

### Wave G1 (parallel)
- **S-G.1 Access + nav (A, S)** — access.ts: `promotion.manage` [founder], `case.manage` [founder, support], `audit.view` [founder, auditor]; nav Selling › Promotions, Customer cases; Settings "Audit trail" card. AC: matrix; nav by selling area; roles page lists them. Verify: `cd packages/domain && npx vitest run src/access && cd ../../apps/web && npx vitest run src/shell src/modules/settings "app/(console)/settings"` + std.
- **S-G.2 Supplier address, contacts, bank, tax IDs (A, M)** — SupplierSchema: address, gstin (GSTIN_FORMAT), pan, bank {accountName, accountNo, ifsc}; contacts list (first = main); PO print shows address + GSTIN; seed Indian suppliers. AC: many contacts; wrong GSTIN/PAN/IFSC field errors, foreign needs none; PO print. Verify: `cd packages/domain && npx vitest run src/masters && cd ../../apps/web && npx vitest run src/modules/buying/suppliers src/modules/buying/purchase-orders src/data/seed` + std.
- **S-G.6 Promotions, birthday, early access domain (B, L)** [ADR-037] — new `sales/promotion.ts` (kinds code | buy-x-get-y | price-drop | member; `applyPromotions`), Member `birthday "MM-DD"`, Style `launchOn` + `onSaleFor` (members from launchOn − 2 days). AC: each kind's net price; one promotion per line, lowest price wins; BxGy frees the cheapest, spread by price, totals exact; expired/future/wrong code/non-member → none; birthday only in the birthday month. Verify: `cd packages/domain && npx vitest run src/sales src/product` + typecheck.
- **S-G.16 Opening stock (C, M)** [ADR-040] — `stock/opening.ts` (`openingProposal` from a reference store's 4-week sales × city demand %, each size ≥ 1); `stock/locations/opening-stock.tsx` + route; "Plan opening stock" on a store with no movements (`location.manage`). AC: editable proposal; one transfer request from Bhiwandi, refused if nothing > 0 or the store has movements; double click → one. Verify: `cd packages/domain && npx vitest run src/stock/opening && cd ../../apps/web && npx vitest run src/modules/stock/locations src/modules/stock/transfers` + std.
- **S-G.17a Reverse a movement (C, M)** — movement register "Reverse…" (`stock.adjust`, reason required); only adjustment, opening, bin-move (pair reversed in one batch). AC: reversed rows show "Reversed"; second reversal and negative stock refused; auditor/warehouse see no button. Verify: `cd apps/web && npx vitest run src/modules/stock/reports src/modules/stock/ledger` + std.

### Wave G2
- **S-G.3 Send PO/RFQ + RFQ print (A, L; after G.2)** [ADR-039] — `data/outbox.ts`; `buying/send-dialog.tsx` (contacts with email/phone, preview with share link); "Send to supplier" on committed POs; RFQ "Send" opens the dialog per invited supplier + "Print RFQ" (`quotes/rfq-print.tsx`, no prices). AC: one row per contact × channel; same send same day writes nothing new; "Sent (demo)" shown. Verify: `cd apps/web && npx vitest run src/data/outbox src/modules/buying/purchase-orders src/modules/buying/quotes app` + std.
- **S-G.4a Late delivery domain (A, M)** [ADR-041] — PO `late {reason enum, note?, at, by}` + `recordLateReason` (late POs only); contract `latePenaltyPctPerWeek`, `latePenaltyCapPct`, `latePenalty()`; `penaltyLine()` for a debit note (tax 0, demo). AC: late line value × pct × whole weeks, capped; 0 when on time/no terms; reason on a non-late PO refused; history logged. Verify: `cd packages/domain && npx vitest run src/procurement` + std.
- **S-G.7 Promotions screens + seed (B, M; after G.1, G.6)** — `selling/promotions/{data,list,form}` + seed: ENZI10 code, buy 2 get 1 tees, a price drop starting in a week, member 15% birthday. AC: scheduled/live/ended; per-kind validation; only `promotion.manage` edits. Verify: `cd apps/web && npx vitest run src/modules/selling/promotions src/data` + std.
- **S-G.14 UPI/QR tender (B, M)** [ADR-038] — `upi` in TENDER_METHODS and till Amounts (default 0 for old sessions); tender dialog UPI field with demo QR + ref; close shows UPI as expected, not counted. AC: split cash + UPI; expected includes UPI, cash difference ignores it; seeded sessions load. Verify: `cd packages/domain && npx vitest run src/sales/till src/sales/pos-sale && cd ../../apps/web && npx vitest run src/modules/selling/till src/modules/selling/reports src/modules/attention` + std.
- **S-G.17b Stock ageing (C, M; after G.17a)** — `ageingRows` FIFO by arrival at the place, buckets 0–30/31–60/61–90/90+; report option, place filter, CSV. AC: buckets sum to on-hand; outbound takes oldest first; empty with no stock. Verify: `cd apps/web && npx vitest run src/modules/stock/reports` + std.
- **S-G.15 Customer service cases (C, L; after G.1)** [ADR-042] — `sales/case.ts` (CS- numbers, kinds delivery/product/refund/other, owner, due, open/closed, notes, close needs resolution); `selling/cases/*` + seed (2 open, 1 overdue). AC: default support owner, due +2 days; Mine/Overdue filters; only `case.manage` changes. Verify: `cd packages/domain && npx vitest run src/sales/case && cd ../../apps/web && npx vitest run src/modules/selling/cases src/data` + std.

### Wave G3
- **S-G.4b Late delivery screens (A, M; after G.3, G.4a)** — PO "Record late reason"; "Raise penalty debit note" (once per PO); contract penalty fields; late-po attention shows the reason. Verify: `cd apps/web && npx vitest run src/modules/buying/purchase-orders src/modules/buying/contracts src/modules/buying/returns src/modules/attention` + std.
- **S-G.5 Unit conversion on receipts + PO print (A, S; after G.2)** — receipt "Counted in" unit converted with `convertQty`; PO print "≈ N rolls/kg". AC: 4 rolls × 50 m posts 200 m; non-convertible offers only the PO unit; tolerance after conversion. Verify: `cd apps/web && npx vitest run src/modules/buying/receipts src/modules/buying/purchase-orders` + std.
- **S-G.8 Promotions + early access at the till (B, L; after G.6, G.7, G.14)** — sale input code + promotions; receipt shows MRP, offer, net; non-member refused an early-access style; no manual discount. AC: GST on net; till return credits net. Verify: `cd packages/domain && npx vitest run src/sales && cd ../../apps/web && npx vitest run src/modules/selling/till src/modules/selling/tax-invoices` + std.
- **S-G.13 E-receipt (B, S; after G.8)** — `receipt` message event after a till sale with a consenting customer, preferred channel, link to the sale. AC: one row; guest/no consent → none; reopening writes nothing. Verify: `cd packages/domain && npx vitest run src/sales/message && cd ../../apps/web && npx vitest run src/modules/selling/till src/modules/selling/messages` + std.
- **S-G.9 Promotions on web orders (C, M; after G.6, G.7)** — order line `listPrice`/`promotionId`, order `promoCode`; code field + offer summary. AC: net price on lines and GST invoice; return credits net; wrong/expired code → message. Verify: `cd packages/domain && npx vitest run src/sales/order && cd ../../apps/web && npx vitest run src/modules/selling/orders src/modules/selling/customer-returns` + std.
- **S-G.10 Birthday + early access screens (C, M; after G.6, G.9)** — enrol/customer detail birthday + "Birthday offer active"; style launch date; order form refuses non-members before launch (names the date). Verify: `cd apps/web && npx vitest run src/modules/selling/customers src/modules/stock/styles src/modules/selling/orders` + std.
- **S-G.11 Similar item when sold out (C, M; after G.10)** — `sales/similar.ts` `similarInStock` (same category, gender, size; sellable > 0; nearest MRP; max 3; never the same SKU); suggestions under a sold-out order line. AC: ranking; empty shows nothing; reserved stock not offered. Verify: `cd packages/domain && npx vitest run src/sales/similar && cd ../../apps/web && npx vitest run src/modules/selling/orders` + std.

### Wave G4
- **S-G.12 Similar item at the till (B, S; after G.11, G.8)** — scanned SKU with 0 sellable shows up to 3 options. Verify: `cd apps/web && npx vitest run src/modules/selling/till` + std.
- **S-G.18 Five morning numbers on Today (B, M)** — yesterday's sales by channel, stock-outs, orders not shipped, late POs, 30-day returns rate; each links to its report; founder + auditor (`attention.seeAll`); 0 and "—" with no data. Verify: `cd apps/web && npx vitest run src/modules/attention` + std.
- **S-G.19 Scheduled reports (demo) (A, M; after G.3)** — `/reports` page (replaces the placeholder): daily sales 08:00 founder; weekly stock health Mon founder + sourcing; weekly supplier performance Mon sourcing; monthly P&L pack "Phase 6"; "Run now (demo)" writes outbox rows with headline numbers and links. Verify: `cd apps/web && npx vitest run src/modules/reports "app/(console)/[...slug]" src/data/outbox` + std.
- **S-G.20 Audit trail with before/after (A, L; after G.1; merge last, gated alone)** [ADR-043] — local-store insert/update/remove append `{at, by, store, recordId, action, changes[{field, before, after}]}` to `enzi:v1:audit` (last 2,000; seeding writes nothing); `/settings/audit` (guard `audit.view`) with filters by record type, user, date. Verify: `cd apps/web && npx vitest run src/data src/modules/settings` + std.

### Verify + ship
- **S-G.21 E2E (test writer)** — supplier edit → PO print address → send → outbox; late reason → penalty debit note; opening stock request; reverse an adjustment; till sale with ENZI10 + UPI → e-receipt → return credits net; buy 2 get 1 web order; early-access refusal; a case; Today numbers; audit row after a price change. Verify: `cd apps/web && pnpm e2e`.
- **S-G.22 Republish Pages + user approval.**

### Demo defaults (open client questions)
One promotion per line, lowest price wins; a code applies to the basket; BxGy frees the cheapest; price drop off MRP; birthday 15% in the birthday month; early access 2 days; opening stock reference store + city % (default 100), each size ≥ 1;
late reasons: supplier capacity, material delay, quality rework, transport, other; penalty % per whole late week capped (seed 0.5 %/week, cap 5 %), tax 0 until the adviser confirms (5.7);
UPI static demo QR, ref DEMO-UPI-n; e-receipt automatic after a till sale with a customer; similar item same category/gender/size nearest MRP max 3; cases support-owned, due 2 days;
morning numbers founder + auditor; scheduled reports fixed; audit top-level fields, local, 2,000 rows; ageing at the current place. Unit conversion mostly exists (`convertQty`, PO form hints) — G.5 adds receipt entry and the PO-print line.

### Out of scope (YAGNI)
Real WhatsApp/email/UPI gateways; editable schedules; promotion stacking; a case attention kind; nested audit diffs; supplier portal; supplier reminders; landed cost, TDS, GST on penalties (Phase 6).

## Phase 5 — Production and Quality ("Making")
Planned 2026-12-13 (lean-planner) from docs/benchmark/census/production.md P1 gaps; user decisions ADR-036 addendum 1 (no cutting). ADR-044..051.
Done = every P1 flow works on seed data; cutting is not tracked; nothing from a factory enters stock without a passed final inspection (4.6); edge tests + e2e green; Pages republished; user approves.
"+ std" = `pnpm --filter web lint && pnpm turbo run typecheck --concurrency=1`. "+ dstd" = `pnpm --filter @enzi/domain lint && pnpm turbo run typecheck --concurrency=1`. Thin route files under `app/` and the developer's own `*.test.*` files do not count toward the 5-file limit. Developers never edit `*.edge.test.*`.

### Principles
- **Build on Buying.** The work order stays a job-work PO (ADR-033): money, approvals, components, material issue, receipts, late reason, penalty (ADR-041). The new **production order** is a companion record for one job-work PO line: size ratio, fabric supplier, T&A dates, stage reports, close-out.
- **Development lives in Making; samples stay in Buying.** Tech pack versioned per style. Sample gets `stage` + `techPackVersion`; style reached via the sample's garment material (`Material.styleCode/colourCode`).
- **Materials join the stock ledger** (closes the "fabric/trim not in ledger" follow-up). skuId = material id (`mat-…`); garment views build SKU lists from styles, so material rows never show there.
- **ENZI staff key factory reports (4.5).** No shop floor, no cutting detail, no capacity planning.
- **One gate:** a job-work garment receipt (desktop + handheld via `receipts/data.ts` `postNow`) needs a passed final inspection.
- **Audit is automatic** (ADR-043) for every new `createLocalRepository` store.

### Domain model (`packages/domain/src/production/`, exported `@enzi/domain/production/*`)
- **TechPack** (one record per version, `TP-`): styleId, version, status draft → in-review → approved → superseded, constructionNotes, changeNote, poms `[{code,name,tolerance ±cm, values{size→cm}}]`, bom `[{materialId, qtyPerGarment, uom}]`, cmtRate + currency, targetCost?, attachments, history. One draft per style; approved is frozen; approving supersedes the previous. Designer edits/submits, founder approves or returns with a comment. `gradePom`, `measurementOk`.
- **Cost sheet** computed: BOM qty × rate (preferred supplier's agreed rate, else newest price-list entry, else flagged), CMT → INR at latest FX; totals, gap to target and Style.cost, % of MRP.
- **Sample** + `stage?: proto|fit|size-set|pp|top`, `techPackVersion?`. Bulk gate = approved `pp` sample at the pinned version.
- **ProductionOrder** (`PRD-`): poId, poLineId, styleId, colourCode, techPackId+version, fabricBy enzi|factory|mixed, sizeRatio, plan {cut,stitch,finish,pack,final,exFactory}, reports (append-only `{stage,on,in,good,rejected,done?,note,by,at}`), stage late reasons, status planned → in-production → closed, closeOut?. Rules: good+rejected ≤ in; stage in ≤ previous stage good; cut in ≤ PO line qty × (1+tolerance); late = past due and not done; first report moves PO to in-production.
- **Inspection** (`INS-`): kind mill|incoming|inline|final|warehouse, locationId, productionOrderId?/poId?, plannedOn, lotSize, round, previousId?, status planned → passed|failed, outcome rework|send-back, defects `[{class, description, qty, photo?}]`, measurements, evidence, by/at. ISO 2859-1 GII normal single; any critical fails; major and minor each vs AQL 4.0 Ac; out-of-tolerance measurement = 1 major. Re-inspection qc only (3.8).
- **Ledger** + kind `consumption`. Issue = transfer-out/in pair (refType `work-order`) into the factory's location (`Supplier.locationId`), `ready`, owner = PO company. Fabric/trim receipts post `ready`. Close-out posts `consumption`; leftover stays at the factory.
- **Scorecard per factory:** orders, on-time ex-factory % (reuse `supplierPerformance`), first-pass final %, defect rate (defects ÷ sampled), rework rate, stage rejection % (rejected ÷ cut in), average days late.

### Sub-tasks (sonnet developers; test writer Opus; runner Haiku)
**S5.1 Making access, nav, links, attention kinds, domain export (A, S).** Deps none. Files: packages/domain/src/access.ts, activity.ts, apps/web/src/shell/nav.ts, shell/links.ts, packages/domain/package.json.
AC: 1. ADR-044 actions in the matrix; designer/qc descriptions mention tech packs/inspections; auditor joins `making` read-only. 2. Making nav: Production `/making`, Tech packs `/making/tech-packs`, Inspections `/making/inspections`, Factory scorecard `/making/factories` (placeholder until built). 3. `recordHref("tech-packs"|"production-orders"|"inspections", id)` → `/making/<kind>/view?id=`. 4. ATTENTION_KINDS + `techpack-awaiting`, `production-late`, `inspection-due`, `reinspection-needed`. 5. `@enzi/domain/production/*` resolves.
Verify: `cd packages/domain && npx vitest run src/access src/activity && cd ../../apps/web && npx vitest run src/shell src/data/domain-subpaths "app/(console)/[...slug]" src/modules/settings` + std + dstd

**S5.2 Tech pack domain (A, L).** Deps S5.1. File: new production/tech-pack.ts.
AC: 1. Schema per model; version unique per style. 2. `submit` (techpack.edit), `approve` (founder; supersedes previous approved), `returnToDraft` (comment required); history line each. 3. `newVersion` copies latest approved (v+1, draft); refused while a draft/in-review exists. 4. `gradePom` fills sizes XS…XXL from base + increment; `measurementOk` |measured − spec| ≤ tolerance inclusive; unknown size fails. 5. Editing approved/superseded refused; BOM qty > 0; tolerance ≥ 0.
Verify: `cd packages/domain && npx vitest run src/production/tech-pack` + dstd

**S5.3 Cost sheet domain (A, M).** Deps S5.2. File: new production/costing.ts (reads price-list.ts, purchase-order.ts latestRateToInr).
AC: 1. Per BOM line qty × rate: preferred supplier's agreed rate on the date, else newest entry, else "no rate" (excluded, flagged). 2. CMT → INR at latest FX; missing FX flagged. 3. Totals: materials, CMT, per garment, gap to target and Style.cost, % of MRP; paise rounding. 4. Empty BOM → CMT only.
Verify: `cd packages/domain && npx vitest run src/production/costing` + dstd

**S5.4 Materials in the ledger (B, M).** Deps none. Files: stock/ledger.ts, masters.ts, stock/receipt-stock.ts, procurement/work-order.ts, procurement/purchase-order.ts (comment).
AC: 1. Kind `consumption` + `consumptionOut()` (negative, ready, refType production-order). 2. `SupplierSchema.locationId?`. 3. `receiptMovements` posts fabric/trim/packaging as `ready`, skuId = materialId, owner = PO company; garments unchanged; damaged never posts. 4. `issueMovements(po, lines, fromLocationId, factoryLocationId, by, at)` → transfer-out/in pairs refType work-order refId po.id; refuses missing factory location, same place, qty ≤ 0. 5. `validateMovementBatch` refuses issue > ready stock.
Verify: `cd packages/domain && npx vitest run src/stock src/masters src/procurement/work-order` + dstd. Gotcha: list changed receipt-movement count tests for the test writer; don't edit them.

**S5.5 Sample stage and tech-pack version (A, S).** Deps S5.1. Files: procurement/sample.ts, buying/samples/form.tsx, detail.tsx, list.tsx, seed/buying/samples.json.
AC: 1. `stage`, `techPackVersion` optional; old records load. 2. New round keeps both. 3. `bulkSampleApproved(samples, garmentMaterialId, version)` true only for approved `pp` at that version. 4. Form/detail/list show stage. 5. Seed: approved PP v1 for mat-gar-pace-tee and mat-gar-drift-jogger; one `fit` waiting on the designer.
Verify: `cd packages/domain && npx vitest run src/procurement/sample && cd ../../apps/web && npx vitest run src/modules/buying/samples src/data` + std + dstd

**S5.6 Production order domain (C, L).** Deps S5.1 (takes plain `{id,version,status}` + `bulkSampleApproved: boolean`). File: new production/order.ts.
AC: 1. `createProductionOrder` refuses with plain messages: non-job-work PO; draft/pending/cancelled/received/closed PO; line material not a style-linked garment; tech pack not approved; no bulk sample; second order for the same line. 2. `piecesFromRatio(parts,total)` largest remainder, exact sum, zero parts allowed; size outside style sizes refused. 3. `defaultPlan(exFactory)` ADR-048 offsets; `planProblems` refuses unreal/out-of-order dates. 4. `addStageReport` enforces stage rules; refused after stage done or order closed; returns `movePoToInProduction` hint on first report. 5. fabricBy enzi/mixed needs ≥1 PO component; factory none. 6. `lateStages(today)`, `recordStageLateReason` (late only, LATE_REASONS), `wipByStage`.
Verify: `cd packages/domain && npx vitest run src/production/order` + dstd

**S5.7 Inspection domain with AQL (B, L).** Deps S5.2. File: new production/inspection.ts.
AC: 1. `aqlPlan(lotSize)` → code letter, n, AQL 4.0 Ac/Re; pinned: 150 → 20, 2/3; 500 → 50, 5/6; 1,000 → 80, 7/8; 2,000 → 125, 10/11; lot < n → 100 %; lot ≤ 0 refused. 2. `recordResult`: any critical fails; major > Ac fails; minor > Ac fails; out-of-tolerance = major. 3. Refused without ≥1 evidence, a major/critical without photo, or without `inspection.record`. 4. `newReinspection` only after failed + rework; round+1 recorded only by `inspection.reinspect` (founder refused). 5. `finalPassedQty(prdId, inspections)` = Σ lot sizes of passed finals, latest round per chain.
Verify: `cd packages/domain && npx vitest run src/production/inspection` + dstd

**S5.8 Tech pack screens (A, L).** Deps S5.2, S5.5. Files: new making/tech-packs/{data.ts,list.tsx,detail.tsx,form.tsx}, seed/making/tech-packs.json, routes.
AC: 1. List grouped by style with status chips; detail tabs Spec/POM, BOM, Versions/history. 2. POM grid "Auto-grade"; BOM materials from Buying. 3. Submit/approve/return/new version only for the right action; approved read-only. 4. Detail lists the style's samples linked to /buying/samples. 5. Seed tp-pace-tee-v1 approved, -v2 draft, tp-flex-jogger-v1 approved, tp-shift-hoodie-v1 in-review.
Verify: `cd apps/web && npx vitest run src/modules/making/tech-packs src/data` + std

**S5.9 Cost sheet tab and style link (A, M).** Deps S5.3, S5.8. Files: new making/tech-packs/cost-sheet.tsx, tech-packs/detail.tsx, stock/styles/style-detail.tsx.
AC: 1. Tab: BOM lines with rate source, CMT, total, gap to target/style cost, % MRP. 2. Missing rate → warning row, excluded. 3. Style detail links to latest tech pack or "No tech pack yet".
Verify: `cd apps/web && npx vitest run src/modules/making/tech-packs src/modules/stock/styles` + std

**S5.10 Issue materials through the ledger (C, M).** Deps S5.4. Files: buying/purchase-orders/data.ts (`issueToFactory`, serial queue), po-detail.tsx (From = places with ready stock), seed/suppliers.json (locationId kavya, lanka, saigon, padma), new seed/stock/material-movements.json, stock/ledger/data.ts.
AC: 1. Ledger first, then PO; ledger refusal writes nothing; double click writes once. 2. Supplier without locationId refused with a message. 3. Seed fabric/trim opening at Bhiwandi + transfer-in at loc-kavya matching issues on PO-IN-000223/224/225. 4. Stock overview, ready-to-sell, replenishment, ageing unchanged by material rows (test).
Verify: `cd apps/web && npx vitest run src/modules/buying/purchase-orders src/modules/stock/ledger src/modules/stock/overview src/modules/stock/reports src/data` + std

**S5.11 Production orders: data, list, create (C, L).** Deps S5.6, S5.8, S5.5. Files: new making/production-orders/{data.ts,list.tsx,form.tsx}, seed/making/production-orders.json, seed/buying/purchase-orders.json (one received+closed Lanka job-work PO), routes.
AC: 1. /making shows WIP by stage per order; filters factory, late. 2. "Plan production" from a job-work PO line: size-ratio editor, fabricBy, T&A prefilled from ex-factory, pinned approved version, every refusal message. 3. `production.manage` only. 4. Seed prd-000001 (PO-IN-000224, cut done, stitch late), -2 (223, all done), -3 (225, all done), -4 (Lanka, closed); PO-IN-000222 unplanned.
Verify: `cd apps/web && npx vitest run src/modules/making/production-orders src/data src/modules/buying/purchase-orders` + std

**S5.12 Production order detail: stages, T&A, late (C, L).** Deps S5.11. Files: new production-orders/detail.tsx, stage-report-dialog.tsx, production-orders/data.ts, seed/buying/contracts.json (Kavya CMT 0.5 %/week cap 5 %).
AC: 1. Stage table in/good/rejected/done/due with late flags. 2. Dialog enforces domain rules; first report moves PO to in-production (PO history). 3. "Record late reason" on a late stage; "Notify sourcing lead (demo)" one outbox row per day to the PO owner. 4. Late ex-factory links to the PO's late reason + penalty debit note. 5. Materials panel: required, issued, to issue; stock at the factory.
Verify: `cd apps/web && npx vitest run src/modules/making/production-orders src/data/outbox src/modules/buying/contracts` + std

**S5.13 Inspection screens (B, L).** Deps S5.7, S5.11. Files: new making/inspections/{data.ts,list.tsx,form.tsx,detail.tsx}, seed/making/inspections.json, routes.
AC: 1. Plan: kind, place, order or PO, date, lot size; from a production order default inline + final at the factory. 2. Record form shows AQL n and Ac/Re live; defects by class with photo; measurements from pinned POMs; result computed. 3. Fail asks for outcome; rework → "Plan re-inspection"; only qc records round 2. 4. List groups: Planned (today/overdue first), Failed awaiting re-inspection, Passed. 5. Seed: prd-2 final passed (800); prd-3 final r1 failed rework, r2 passed (600); prd-1 inline failed rework, re-inspection planned; prd-4 final passed; one mill inspection planned at loc-shree.
Verify: `cd apps/web && npx vitest run src/modules/making/inspections src/data` + std

**S5.14 Final inspection gate on receipts (B, M).** Deps S5.13. Files: new production/gate.ts, buying/receipts/data.ts, receipts/receipt-form.tsx.
AC: 1. Job-work garment line with no production order or no passed final refused before the ledger write ("Final inspection has not passed for PRD-…"). 2. Qty > passed − received refused. 3. Goods POs unaffected; handheld gets the same refusal (same postNow). 4. Form shows the reason before Post. 5. Existing receipt tests green without edits (seed covers 223/225); tests posting on 222 listed for the test writer.
Verify: `cd packages/domain && npx vitest run src/production/gate && cd ../../apps/web && npx vitest run src/modules/buying/receipts src/modules/handheld/receive-goods src/modules/warehouse/arrivals` + std + dstd

**S5.15 Close-out (C, M).** Deps S5.10, S5.12, S5.13. Files: new production/close-out.ts, new production-orders/close-out.tsx, production-orders/data.ts, detail.tsx, new making/inspections/for-order.tsx.
AC: 1. Row per material: planned (BOM × received good), issued (ledger), consumed (entered), leftover, variance %; factory-supplied shows "factory". 2. "Close out" needs passed final + received > 0; writes consumption movements, closes once; consumed > on hand at factory refused. 3. Detail shows the order's inspections.
Verify: `cd packages/domain && npx vitest run src/production/close-out && cd ../../apps/web && npx vitest run src/modules/making src/modules/stock/ledger` + std + dstd

**S5.16 Factory scorecard + weekly report hook (B, M).** Deps S5.13, S5.11. Files: new production/scorecard.ts, new making/factories/scorecard.tsx + route, reports/scheduled-reports.tsx.
AC: 1. Per factory: ADR-051 metrics; no data → "—". 2. Worst first-pass first; links to orders. 3. "Weekly supplier performance — Run now" adds first-pass % and defect rate per factory.
Verify: `cd packages/domain && npx vitest run src/production/scorecard && cd ../../apps/web && npx vitest run src/modules/making/factories src/modules/reports` + std + dstd

**S5.17 Making attention items (A, M).** Deps S5.8, S5.12, S5.13. Files: new attention/making-items.ts, attention/engine.ts, attention/use-attention.ts.
AC: 1. techpack-awaiting → founder. 2. production-late → sourcing lead; warning, critical once ex-factory passed; shows late reason. 3. inspection-due (planned ≤ today) → active qc. 4. reinspection-needed → qc, critical. 5. Founder/auditor see all; seed produces one of each.
Verify: `cd apps/web && npx vitest run src/modules/attention` + std

**S5.18 Search covers Making (B, S).** Deps S5.8, S5.11, S5.13. Files: search/search.ts, search/global-search.tsx.
AC: 1. Style code/name finds tech packs; PRD-… production orders; INS-… inspections. 2. Respects canSee(making). 3. Empty query → nothing.
Verify: `cd apps/web && npx vitest run src/modules/search` + std

**S5.21 Colour-specific BOM lines (A, M).** Deps S5.2, S5.3 (merged); before S5.8. Source: ENZI-ERP-V1 DEC-189 (ADR-052). Files: production/tech-pack.ts, production/costing.ts (+ own tests).
AC: 1. BomLine gets optional `colourCode`; a line without it applies to every colour. 2. For one material, lines are either all uncoloured or all coloured (no mix); duplicate (material, colour) refused. 3. `bomFor(techPack, colourCode)` returns the lines that apply to a colour. 4. `costSheet` takes an optional `colourCode` and costs only that colour's lines; without it, uncoloured lines only and a flag when coloured lines exist. 5. Old stored tech packs load unchanged.
Verify: `cd packages/domain && npx vitest run src/production` + dstd

**S5.19 E2E Making (test writer).** Deps all. Flows: designer edits Pace Tee v2 → founder approves; cost sheet total; fit → PP at v2 approved; plan production on PO-IN-000222 (1:2:2:1, mixed); issue fabric Bhiwandi → Kavya; stage reports, late reason + notify; qc final fails → rework → founder can't re-inspect, qc passes; receipt refused before pass, accepted after; close-out consumption; scorecard, attention, search, audit row. Verify: `cd apps/web && pnpm e2e`

**S5.20 Republish Pages + user approval (orchestrator).** Deps S5.19.

### Waves (3 developers)
| Wave | Dev A | Dev B | Dev C |
|---|---|---|---|
| 1 | S5.1 → S5.2 | S5.4 | S5.6 (after S5.1 merges) |
| 2 | S5.5, S5.3 | S5.7 (after S5.2) | S5.10 (after S5.4) |
| 3 | S5.8 | (S5.7 tail) | S5.11 (after S5.8) |
| 4 | S5.9 | S5.13 (after S5.11) | S5.12 |
| 5 | S5.17 | S5.14, S5.16 | S5.15 |
| 6 | — | S5.18 | — |
Shared-file owners: **A** access.ts, activity.ts, nav.ts, links.ts, domain package.json, sample.ts, buying/samples/*, seed samples.json, making/tech-packs/*, style-detail.tsx, attention engine/use-attention. **B** stock/ledger.ts, masters.ts, receipt-stock.ts, work-order.ts, making/inspections/* (not for-order.tsx), production/gate.ts, scorecard.ts, receipts/data.ts, receipt-form.tsx, scheduled-reports.tsx, search. **C** purchase-orders/data.ts, po-detail.tsx, seed suppliers/purchase-orders/contracts/material-movements, stock/ledger/data.ts, making/production-orders/*, inspections/for-order.tsx, production/order.ts, close-out.ts.
Merge order: S5.1 first; rebase + re-gate after every seed-changing merge (S5.5, S5.10, S5.11, S5.12, S5.13); S5.14 after the S5.13 seed is on main.
Spec changes for the test writer: S5.1 access matrix (auditor in making); S5.4 fabric receipts write movements; S5.14 gates job-work receipts (e2e work-orders, stock-levels-receipts, warehouse-inbound; unit receipts/garment-receipts*, warehouse/arrivals/arrival-form.edge).

### Demo defaults (open client questions)
1 Sourcing lead = PO owner, else first active sourcing user, else founder. 2 Critical 0; major/minor AQL 4.0 GII normal single. 3 ≥1 photo per inspection, photo per major/critical, measurements when POMs exist. 4 No concession (3.9). 5 BOM qty as typed, no waste %. 6 Leftover stays at factory. 7 Bulk gate = approved PP at pinned version. 8 Designer submits, founder approves tech packs. 9 Stages cut/stitch/finish/pack; T&A −21/−10/−7/−3, final −2 from ex-factory. 10 Penalty per ADR-041; Kavya 0.5 %/week cap 5 %. 11 Gate at goods receipt until shipping exists. 12 qc only re-inspects. 13 POM in cm ± tolerance. 14 Cost sheet in INR.

### Out of scope (YAGNI)
Cut plans/markers/lays/bundles (ADR-036 add. 1); routing, work centres, OEE, shop floor, SAH, piece-rate (external factories, 4.5); factory subcontracting (4.4); ECO diff/BOM compare; fit comments with photos (P2); raise purchase from WO requirement (P2); factory load / what-if; split/merge orders; consumption adjustment on receipt, CMT per style (P2); leftover return and waste %/yield (4.2/4.3 undecided); separate WIP reports; quality alerts/CAPA/heat maps; QMS/compliance audits; landed cost, standard vs actual, WIP valuation (Phase 6); roll-to-garment trace, factory portal, line plan, design library, AI helpers, multi-level BOM, sample-making issue (P3); ledger writes from mill/incoming/warehouse inspections (stock inspection release stays the path); receipt size split from the ratio.

## Phase 6 — Finance ("Money")
Planned 2026-12-14 (lean-planner) from docs/benchmark/census/finance-topup.md §4 P1, finance.md, discovery answers 1.x/5.x/7.x/8.7/9.6/11.7/11.9/13.x, ENZI-ERP-V1 E1 (ADR-052 add. 1: pure logic ported, rewritten to our types). ADR-053..061.
Done = every P1 flow works on seed data in two live books (SG, IN) and one draft book; every money event from Buying, Stock, Making and Selling turns into a balanced, immutable journal; closed periods refuse postings; a payment run goes from maker to approver to a bank list CSV (nobody pays from the app); edge tests and e2e are green; Pages is republished; the user approves.
"+ std" = `pnpm --filter web lint && pnpm turbo run typecheck --concurrency=1`. "+ dstd" = `pnpm --filter @enzi/domain lint && pnpm turbo run typecheck --concurrency=1`. Thin route files under `app/(console)/money/` and a developer's own `*.test.*` files do not count toward the 5-file limit. Developers never edit `*.edge.test.*`. Model: sonnet developers, Opus test writer, Haiku runner. No new dependencies.

### Principles
- **The ledger comes from the source documents.** Approved modules keep their write paths. A posting runner turns source events (receipts, approved invoices, acknowledged debit notes, POS and web tax invoices, web payments, credit notes, store-credit issues, points, till closes, sale, return and consumption movements, customs owner changes) into journals. Each journal has one source key (`<type>:<id>[:step]`), so a second run posts nothing. Actions that start in Money (payment paid, landed cost, deposit, settlement, manual journal) post at once through the same `postJournals`.
- **Money is held in integer minor units.** Journal lines store paise or cents as safe integers in the book's currency. Elsewhere the repo uses rupees with `round2` (`procurement/purchase-order.ts:180`); we convert only where a value enters the ledger. AP and GRNI lines also keep the foreign amount.
- **Posted means frozen.** A correction is a reversal journal. The link to the original lives on the new journal, so a posted journal is never updated. The journals store refuses update and remove.
- **Each charge goes to the payer's book.** Singapore holds payables to factories and international freight. India holds duty, stores, the web shop and liabilities (answers 1.9, 5.2, 5.3).
- **Placeholders stay visible.** The transfer markup and recoverable import IGST are book settings marked `placeholder` until an adviser confirmation is recorded (BR-E1-10). Journals that use a placeholder carry a flag, and the period cannot close while the setting is still a placeholder.
- **Audit is automatic** (ADR-043) for every new `createLocalRepository` store.

### Domain model (`packages/domain/src/finance/`, exported `@enzi/domain/finance/*`)
- **Book**: companyId, currency, fiscalStartMonth (4), status active | draft, settings `[{key: transferMarkupPct | importIgstRecoverable, value, status placeholder|confirmed, confirmedBy?, confirmedOn?, note?}]`. The starter chart `STARTER_CHART` is the same in every book (codes below).
- **Period**: `<co>-<FY>-<nn>`, start, end, status open | closed, closedBy/At, reopen history with reason.
- **Journal** (`JE-<SG|IN>-<FY>-000001`): companyId, date, periodId, source `{type,id,key}` or `manual`, memo, lines `[{account, debit, credit, fx?:{currency, amount}, memo?}]`, placeholder?, reversalOf?, by, at. A manual draft is a separate editable record until it is posted.
- **LandedCost** (`LC-`): receiptId, charges `[{kind freight|insurance|duty|other|import-igst, amount, currency, payerCompanyId}]`, line weights (kg), status draft → posted.
- **PaymentRun** (`PMT-<SG|IN>-0001`): companyId, currency, payDate, items `[{supplierId, invoiceIds, creditNoteIds, amount, ref}]`, status draft → approved → file-generated → paid | cancelled; maker, approver, generatedAt/By, paidOn.
- **Settlement** (`STL-`): rows `{ref (DEMO-PAY-… or till session id), gross, fee, feeGst, net, payoutOn}`, matched or unmatched per row. **Deposit** (`DEP-`): store, sessions, amount, on.
- **Supplier.bank** + `swift?` (IFSC or SWIFT required), `changedBy/At`, `verifiedBy/At`.

**Starter chart** (both books): 1100 Bank · 1110 Cash in transit · 1120 Till cash · 1130 Card/UPI clearing · 1140 Gateway clearing · 1250 IC receivable · 1300 Inventory finished goods · 1310 Inventory raw materials · 1320 Goods in transit (SG) · 1400 GST input · 1410 Import IGST recoverable · 2000 Trade payables · 2100 GRNI · 2150 Accrued freight · 2160 Customs duty payable · 2200 CGST output · 2210 SGST output · 2220 IGST output · 2300 Customer advances · 2400 Store credit liability · 2410 Points liability · 2500 IC payable · 3000 Share capital · 3100 Retained earnings · 4000 Sales store · 4010 Sales online · 4050 Sales returns · 4100 IC sales · 4200 Penalty and claims income · 4900 Exchange gain · 5000 COGS · 5010 IC cost of sales · 5100 Purchase price variance · 6000 Loyalty points expense · 6100 Gateway fees · 6200 Cash over/short · 6900 Exchange loss.

**Posting rules** (date = event date; book = owner or PO company; converted with `rateOn(from, bookCcy, date)`)
| Event (source) | Dr | Cr |
|---|---|---|
| Receipt line posted (goods / job-work) | 1310 (material), 1300 (garment, IN), 1320 (garment, SG): qty × PO net rate | 2100 GRNI (fx kept) |
| Supplier invoice approved | 2100 at its booked value for the matched qty; 1400 tax; 5100 billed-vs-PO rate difference; 4900/6900 rate drift on GRNI | 2000 AP at the invoice-date rate (fx kept) |
| Debit note acknowledged | 2000 | goods-return: inventory account; penalty lines: 4200; other: 5100; tax: 1400 |
| Payment run paid (per supplier) | 2000 at booked value (net of applied notes) | 1100 at the payment-date rate; difference to 4900/6900 |
| Landed cost posted | freight/insurance (SG PO): 1320 in SG; duty: 1300 in IN; import IGST: 1410 (placeholder flag) | 2150 (freight/insurance); 2160 (duty, IGST) |
| POS tax invoice + tenders | 1120 cash − change; 1130 card+UPI; 2400 store-credit tender; 2410 points tender | 4000 taxable; 2200/2210/2220 |
| Web order paid | 1140 (or 2400 when paid by credit) | 2300 |
| Web tax invoice (shipment) | 2300 | 4010; GST output |
| Credit note (refund) | 4050 taxable; GST output | 2400 credit issued for the refund; 2410 restored points × value |
| Store credit issued with no credit note (pre-dispatch cancel/RTO) | 2300 | 2400 |
| Points earn / reverse | 6000 / 2410 | 2410 / 6000 (× `LOYALTY_RULES.pointValue`) |
| Till session closed | 1110 counted cash − float; 6200 short | 1120 expected cash − float; 6200 over (card/UPI differences against 1130) |
| Bank deposit | 1100 | 1110 |
| Settlement row matched | 1100 net; 6100 fee; 1400 fee GST | 1140 (web) or 1130 (till session): gross |
| Sale movement (refType pos-sale / sales-order) | 5000 qty × average cost | 1300 |
| Sale-return movement (customer-return) | 1300 | 5000 |
| Consumption at close-out | 1300 (IN) or 1320 (SG) | 1310 at the material's average cost |
| Customs owner change co-sg → co-in | SG: 1250 transfer price; 5010 SG average cost | SG: 4100; 1320 |
| ″ | IN: 1300 transfer price (SGD → INR) | IN: 2500 |

### ADR candidates
- **ADR-053 Money module shape.** Books per company (SG, IN live; third country is a draft book). Journals come from source documents through an idempotent runner. Routes sit under `/money`. New actions: `money.post`, `period.close`, `period.reopen` (founder), `payment.prepare`, `payment.approve`, `bank.verify`, `adviser.confirm`. The auditor reads only.
- **ADR-054 Integer minor units.** Journal amounts are safe-integer paise/cents in the book's currency, and the foreign amount is kept on AP/GRNI lines. Ported fx.ts rounds half away from zero and spreads remainders by largest remainder. The rate is the latest one on or before the date, direct or inverse; there are no cross rates.
- **ADR-055 Posting rules and starter chart.** As in the tables above; changes go through a new ADR.
- **ADR-056 Immutability and retention.** No edit or delete. Correct by reversal (dated in an open period). The store is append-only. Export is CSV per company × FY (8 years, answer 11.7). Demo reset is the only clear.
- **ADR-057 Periods.** Monthly per book, FY April to March in both books (SG to confirm). Close blockers (from V1 `closeBlockers`): an earlier period is open; the period has not ended; unposted events; draft journals; posting exceptions; or placeholder journals while the setting is unconfirmed. Reopen is founder only, with a reason, and only while no later period is closed. A post into a closed period is refused; a late source event becomes an exception.
- **ADR-058 Payables.** AP sits in the PO company's book. Due dates come from the invoice due date. Acknowledged debit notes are open credits, netted in runs. Maker ≠ approver. The bank list CSV is generated once and never executed. An invoice becomes paid only through a run; the Buying "Mark paid" action is removed. FX is realised at the payment-date rate (answers 1.8–1.10). A changed bank detail needs a second person to verify it before it can be paid.
- **ADR-059 Landed cost and valuation.** Costs are spread per receipt: freight by typed line weight; insurance, duty and other by value. Import IGST is kept out of cost (placeholder). Cost is a moving average per company × SKU. Seed stock with no cost-in falls back to `Style.cost`, flagged "standard". Standard vs actual is shown per style. Posted COGS is never restated (true-up is P2).
- **ADR-060 Intercompany.** The customs owner change (co-sg → co-in) is the title-transfer trigger (answer 1.3). Transfer price = SG average cost × (1 + placeholder 10 %) in SGD, converted at SGD-INR. Journals are flagged until the adviser confirms (answer 1.5, 1.7).
- **ADR-061 Store money and liabilities.** Web payments are customer advances until the tax invoice. A till close posts cash in transit and differences to over/short; the float stays in the till. A deposit is a Money action. The gateway settlement file is a provider-neutral demo CSV matched by gateway ref or till session; unmatched rows become exceptions. Store credit and points are GL liabilities (expense approach, ₹1/point) reconciled to the subledgers. Expiry breakage is P2.

### Sub-tasks
**S6.1 Money access, nav, links, attention kinds, domain export (A, S).** Deps none. Files: packages/domain/src/access.ts, activity.ts, apps/web/src/shell/nav.ts, shell/links.ts, packages/domain/package.json.
AC: 1. The ADR-053 actions are in the matrix with these roles: money.post, period.close, payment.prepare, bank.verify, adviser.confirm → finance, founder; period.reopen → founder; payment.approve → founder, finance. The finance description mentions books, periods and payment runs. 2. Money nav: Overview `/money`, Journals, Periods, Books, Payables, Payment runs, Landed cost, Intercompany, Store money, Reports (all `/money/<x>`). Missing pages fall back to the `[...slug]` placeholder. 3. `recordHref("journals"|"payment-runs"|"landed-costs", id)` → `/money/<kind>/view?id=`. 4. ATTENTION_KINDS gains `payment-approval`, `payment-overdue`, `posting-exception`, `bank-unverified`. 5. `@enzi/domain/finance/*` resolves.
Verify: `cd packages/domain && npx vitest run src/access src/activity && cd ../../apps/web && npx vitest run src/shell src/data/domain-subpaths "app/(console)/[...slug]" src/modules/settings` + std + dstd

**S6.2 Money units and FX (B, M).** Deps none. Port: V1 `packages/finance/src/fx.ts` (`minorUnits` l.55, `convertUnits` l.83, `allocateUnits` l.94, `fxDifference` l.133) and its `test/fx.test.ts` cases, rewritten from BigInt to number. Files: new finance/money.ts, apps/web/src/data/seed/fx.json.
AC: 1. `toMinor`/`fromMinor`/`formatMinor` for INR, SGD, USD, EUR, CNY (2 decimals); an unknown currency and a non-finite or non-safe value are refused. 2. `convertUnits` rounds half away from zero; `allocateUnits(parts, total)` uses largest remainder, the sum is exact, zero weights are allowed, and all-zero weights are refused. 3. `fxDifference(foreign, bookedRate, payRate)` gives the signed book-currency difference. 4. `rateOn(rates, from, to, date)`: same currency → 1; otherwise the latest direct rate on or before the date, else the inverse, else undefined. 5. The seed adds 2026-11-01 rows for every pair plus EUR-SGD, so every PO currency × book pair resolves from 2026-11-01. The latest-rate results stay the same.
Verify: `cd packages/domain && npx vitest run src/finance/money src/procurement/purchase-order && cd ../../apps/web && npx vitest run src/data src/modules/buying` + std + dstd

**S6.3 Books, chart, fiscal calendar, period rules (C, L).** Deps none. Port: V1 `calendar.ts` `fiscalYearPeriods` l.30 + `test/calendar.test.ts`; `periods.ts` `closeBlockers` l.254 + `test/periods.test.ts` (rules only); `statutory.ts` (idea). Files: new finance/books.ts, finance/calendar.ts, finance/periods.ts.
AC: 1. `BookSchema` and `STARTER_CHART` (codes, names, type asset|liability|equity|income|expense, normal side); `account(code)` refuses unknown codes. A draft book gives `bookProblem` → "not set up". 2. `confirmSetting(book, key, value, user, note, on)` needs `adviser.confirm`, a note and a real date; it sets confirmed. 3. `fiscalYearPeriods(startMonth, fy)` gives 12 periods with correct month ends (leap February); `periodOf(periods, date)`. 4. `closeBlockers(period, all, {today, pending, drafts, exceptions, placeholders})` lists in plain words: earlier open period, period not ended, each count > 0. 5. `reopenProblem` refuses when a later period is closed or the reason is empty. `postingRefusal(periods, companyId, date)` names the closed period, and a date with no period is refused.
Verify: `cd packages/domain && npx vitest run src/finance/books src/finance/calendar src/finance/periods` + dstd

**S6.4 Journal core (A, L).** Deps S6.2, S6.3. Port: V1 `journals.ts` balance rules, `parseMoney`/`formatMoney` l.93/l.100, `trialBalance` + `test/journals.test.ts`. File: new finance/journal.ts.
AC: 1. `validateJournal` refuses: fewer than 2 lines, a line with both or neither side, non-positive or non-integer amounts, an unknown or wrong-type account, debits ≠ credits, a draft book. 2. `nextJournalNumber(co, fy, existing)` → `JE-IN-2627-000001`, per company × FY. 3. `reverseJournal(j, date, by, reason)` swaps sides and sets `reversalOf`. It is refused for a reversal or for an already reversed journal (`isReversed` computed from others), and a reason is required. 4. `trialBalance(journals, {companyId, from, to})` gives opening, movement and closing per account; total Dr = total Cr; an empty range gives an empty array. 5. `sourceKey` is unique per journal; `findBySource`.
Verify: `cd packages/domain && npx vitest run src/finance/journal` + dstd

**S6.5 Landed cost allocation (B, M).** Deps S6.2. Source: V1 `docs/design/fn8-fn9-landed-cost-costing.md` (rules only; no V1 code). File: new finance/landed-cost.ts.
AC: 1. `LandedCostSchema` per model; the charge kinds and the payer company are required. 2. `allocate(receiptLines(value, weightKg, skus qty), charges)`: freight by weight; insurance, duty and other by value; each in minor units with an exact sum (allocateUnits); then per SKU by quantity. 3. Import IGST is never added to cost; it is returned separately. 4. Freight with every weight 0 or missing is refused ("Enter the weight of each line"); a charge ≤ 0 is refused. 5. A posted landed cost cannot be edited; one landed cost per receipt.
Verify: `cd packages/domain && npx vitest run src/finance/landed-cost` + dstd

**S6.6 Stock valuation and COGS (B, L).** Deps S6.5. Source: V1 `docs/design/fn6b-match-grni.md`, `fn10-cost-revaluation.md` (ideas). File: new finance/valuation.ts.
AC: 1. `averageCosts(costEvents, {companyId, asOf})` gives a moving average per SKU. Cost events: receipt (qty × PO net rate in book ccy), landed cost (adds value, no qty), close-out capitalisation (spread over the PO line's received SKUs by qty), IC transfer-in (transfer price). 2. A SKU with no cost-in uses `Style.cost` with the flag `standard`; a material with no cost-in gives undefined and is flagged. 3. `cogs(sku, qty, companyId, date)` uses the average on that date; a later cost event never changes an earlier result. 4. `stockValue(movements, averages, companyId)` = qty on hand × average, ignoring states other than ready/reserved/awaiting-inspection/rework. 5. `standardVsActual(styles, averages)` gives style, standard, actual, variance %; no actual → "—".
Verify: `cd packages/domain && npx vitest run src/finance/valuation` + dstd

**S6.7 Posting rules: buying (A, L).** Deps S6.4, S6.5. File: new finance/post-buying.ts.
AC: 1. `postReceipt`, `postSupplierInvoice`, `postDebitNote`, `postPayment`, `postLandedCost` each return `{draft}` or `{refusal}` exactly as in the posting table, with source keys. 2. Invoice: GRNI is cleared at its booked value per PO line in proportion to qty; the price difference goes to 5100; rate drift goes to 4900/6900; the draft balances to the minor unit. 3. Payment: the AP line is at the booked value, the bank line at the payment-date rate, and the difference goes to 4900 (gain) or 6900 (loss). An INR invoice in the IN book has no FX line. 4. Each landed-cost charge posts in its payer's book (SG and IN drafts from one record). The IGST line carries `placeholder` while the setting is a placeholder. 5. A missing rate is refused with "Add the USD→SGD rate for 2026-11-25"; a zero-value receipt gives no draft.
Verify: `cd packages/domain && npx vitest run src/finance/post-buying` + dstd

**S6.8 Posting rules: selling (C, L).** Deps S6.4. File: new finance/post-selling.ts.
AC: 1. `postPosInvoice(invoice, sale)`: tenders map to 1120/1130/2400/2410, cash net of change; taxable and GST come from the invoice totals. When tenders ≠ invoice total it is refused. 2. `postWebPayment`, `postWebInvoice`, `postCreditNote(note, creditIssued, pointsRestored)`, `postCreditIssueWithoutNote` follow the table; a credit note's remainder mismatch is refused. 3. `postPoints(entry)` handles earn and reverse only (redeem comes through tenders, restore through credit notes); the value is `LOYALTY_RULES.pointValue`. 4. `postTillClose(session)` covers expected vs counted per method minus the float; a zero difference gives no 6200 line. `postDeposit`. 5. `postSettlementRow(row, clearingAccount)`: net + fee + feeGst must equal gross, otherwise it is refused.
Verify: `cd packages/domain && npx vitest run src/finance/post-selling` + dstd

**S6.9 Posting rules: stock and intercompany (B, L).** Deps S6.4, S6.6. Source: V1 `docs/design/fn11-sc19-title-transfer.md`; `statutory.ts` (placeholder idea). Files: new finance/post-stock.ts, finance/intercompany.ts.
AC: 1. `postCogs(movements by refId)` covers only `sale` rows with refType pos-sale or sales-order, plus `sale-return` rows with refType customer-return. Seeded history rows with no refType give nothing. 2. `postCapitalisation(consumption movements)`: Dr 1300 or 1320 by owner, Cr 1310 at the material average; no average → refused. 3. `transferPrice(avgCost, book)` = cost × (1 + transferMarkupPct). `postCustomsTransfer(ownerChangePair)` gives an SG draft and an IN draft (SGD → INR at the date's rate), both flagged `placeholder` while the setting is unconfirmed. 4. Only owner changes co-sg → co-in post; other owner pairs are refused. 5. All drafts balance; a missing rate or cost is refused with a plain message.
Verify: `cd packages/domain && npx vitest run src/finance/post-stock src/finance/intercompany` + dstd

**S6.10 Payables and payment-run domain (C, L).** Deps S6.2, S6.15 (bank fields, passed as plain values). Port: V1 `payment-runs.ts` `unselectableReason` l.100, `payeeProblem` l.144, `itemReference` l.218 + `test/payment-runs.test.ts`. Files: new finance/payables.ts, finance/payment-run.ts.
AC: 1. `paymentsDue(invoices, runs, today)` lists approved invoices not in a live run, overdue first. `openCredits(notes, runs)` lists acknowledged debit notes not yet applied. 2. `apAgeing(asOf)` buckets not due / 1–30 / 31–60 / 61–90 / 90+ by due date, per supplier, with credits shown negative. 3. `makeRun` refuses: no `payment.prepare`, an invoice on hold or in another run, a currency or company mismatch, an inactive supplier, a bank missing or unverified (payeeProblem), a supplier net ≤ 0. Credits are netted per supplier. 4. `approveRun` needs `payment.approve` and approver ≠ maker. `generateBankList` returns the CSV (payee, account name, account no, IFSC/SWIFT, amount, currency, ref `PMT-SG-0001-1`) once and refuses a second time. 5. `markPaid(run, payDate)` is only allowed after the file exists; `cancelRun` only from draft or approved.
Verify: `cd packages/domain && npx vitest run src/finance/payables src/finance/payment-run` + dstd

**S6.11 Money data layer, books screens, seeds (A, M).** Deps S6.1, S6.3, S6.4. Files: new apps/web/src/modules/money/data.ts, money/books/list.tsx, books/detail.tsx, seed/money/books.json, seed/money/periods.json.
AC: 1. Repos: books, periods, journals (the wrapper throws on update/remove), manual drafts. 2. `postJournals(drafts)` runs in a serial queue: it validates, checks `postingRefusal` and `bookProblem`, numbers the journals, writes all or nothing, and a double click writes once. 3. Books list (SG, IN, Third country "not set up"); detail shows currency, fiscal year, chart and settings with placeholder/confirmed chips (read-only). 4. Seed periods FY 2026-27 for both books: Apr–Oct 2026 closed, Nov 2026–Mar 2027 open. 5. Auditor read-only; Money hidden from roles outside the area.
Verify: `cd apps/web && npx vitest run src/modules/money src/data` + std

**S6.12 Journals screens and trial balance (A, L).** Deps S6.11. Files: new money/journals/list.tsx, detail.tsx, manual-form.tsx, reverse-dialog.tsx, trial-balance.tsx.
AC: 1. List filters: company, period, source type; "Reversed" chip; amounts formatted from minor units. 2. Detail shows lines, a source link (recordHref when known), and a reversal link either way. 3. Manual journal: draft save/edit/delete, live Dr/Cr totals; Post is refused until balanced or when the period is closed (`money.post`). 4. The reverse dialog needs a reason and an open-period date (default today); the original stays unchanged. 5. Trial balance per company × period or FY to date; the totals row matches.
Verify: `cd apps/web && npx vitest run src/modules/money/journals` + std

**S6.13 Posting runner, exceptions, Money overview (B, L).** Deps S6.7, S6.8, S6.9, S6.11. Files: new money/posting.ts, money/overview.tsx, money/exceptions.tsx.
AC: 1. `pendingPostings()` reads (read-only) receipts, invoices, debit notes, POS sales + tax invoices, orders, web tax invoices, credit notes, credit entries, points, till sessions and the stock ledger, and returns drafts and refusals for sources with no journal. 2. "Post new events" (`money.post`) posts in date order per company, so numbering is stable; a second run posts 0. 3. Refusals (closed period, missing rate or cost, mismatch) are listed as exceptions with the reason and a source link; they are not stored. 4. The overview per book shows pending count, last posted time, payments due this week, overdue, runs awaiting approval, open periods. 5. On seed data the first run posts with 0 exceptions except the seeded unmatched settlement row; trial balance Dr = Cr per book.
Verify: `cd apps/web && npx vitest run src/modules/money` + std

**S6.14 Periods screen (C, M).** Deps S6.3, S6.11, S6.13. Files: new money/periods/page.tsx, periods/close-dialog.tsx.
AC: 1. Periods per book × FY with status. 2. Close (`period.close`) shows `closeBlockers` with links and is disabled while any remain. 3. Reopen (founder) needs a reason and is refused when a later period is closed. 4. After close, a manual post or reversal dated in the period is refused with the period's name.
Verify: `cd apps/web && npx vitest run src/modules/money/periods` + std

**S6.15 Supplier bank verification (A, M).** Deps S6.1. Files: packages/domain/src/masters.ts, apps/web/src/modules/buying/suppliers/data.ts, supplier-form.tsx, supplier-detail.tsx, seed/suppliers.json.
AC: 1. Bank needs IFSC or SWIFT (both formats checked); `swift`, `changedBy/At`, `verifiedBy/At` are optional, and old records load. 2. Saving a changed bank clears verification and stamps the changer. 3. "Verify bank details" needs `bank.verify` and a user ≠ the changer. 4. The detail shows Verified by X on date or an amber "Not verified". 5. Seed: foreign factories get SWIFT and every bank is verified, except one supplier changed by finance and left unverified.
Verify: `cd packages/domain && npx vitest run src/masters && cd ../../apps/web && npx vitest run src/modules/buying/suppliers` + std + dstd

**S6.16 Payables screen: due, ageing, credits, GRNI (C, M).** Deps S6.10, S6.11. Files: new money/payables/page.tsx, payables/ageing.tsx, payables/grni.tsx, money/payment-runs/data.ts, seed/money/payment-runs.json.
AC: 1. Tabs: Payments due (company, currency, overdue flag), AP ageing (buckets per supplier, totals), Open credits, GRNI (received not invoiced per PO line, value in book ccy). 2. Payment-runs repo; the seeded paid runs cover all 4 seeded paid invoices (2 SG, 2 IN). 3. Invoices in a live run are not shown as due.
Verify: `cd apps/web && npx vitest run src/modules/money/payables src/modules/money/payment-runs` + std

**S6.17 Payment runs screens (C, L).** Deps S6.10, S6.15, S6.16, S6.7. Files: new money/payment-runs/list.tsx, detail.tsx, make-dialog.tsx, apps/web/src/modules/buying/invoices/invoice-detail.tsx.
AC: 1. Make run: company, currency, pay date; pick due items; credits netted; every refusal message shown. 2. Approve only for a different user with `payment.approve`; the maker sees "Waiting for someone else to approve". 3. "Download bank list (CSV)" works once, then shows "Generated by X at T". 4. "Mark paid" posts payment journals per supplier (realised FX), sets invoices to paid and applied notes to settled, all or nothing; a missing rate or closed period writes nothing. 5. The Buying invoice detail no longer has "Mark paid"; it links to the run when paid.
Verify: `cd apps/web && npx vitest run src/modules/money/payment-runs src/modules/buying/invoices` + std

**S6.18 Landed cost and stock value screens (B, L).** Deps S6.5, S6.6, S6.7, S6.11. Files: new money/landed-costs/data.ts, landed-costs/list.tsx, landed-costs/form.tsx, landed-costs/stock-value.tsx, seed/money/landed-costs.json.
AC: 1. Create from a receipt: charges with payer (freight/insurance → SG for SG POs, duty → IN), line weights, live allocation per line and SKU. 2. Post (`money.post`) writes the drafts for both books in one queue; then read-only. 3. Stock value per book: SKU, qty, average, value, standard/actual flag; the GL inventory balance vs the subledger with the difference shown. 4. Standard vs actual per style. 5. Seed: one posted landed cost for the received SG USD PO, one draft for the SG EUR PO.
Verify: `cd apps/web && npx vitest run src/modules/money/landed-costs` + std

**S6.19 Intercompany screen, adviser confirmation, customs seed (B, M).** Deps S6.9, S6.13. Files: new money/intercompany/page.tsx, intercompany/confirm-dialog.tsx, seed/stock/customs-movements.json, apps/web/src/modules/stock/ledger/data.ts.
AC: 1. List of customs transfers: date, SKUs, qty, SG cost, transfer price, SG and IN journal links, "Placeholder – adviser to confirm" badge. 2. The confirm dialog (`adviser.confirm`) records value, note (e.g. "Sathguru"), date; later IC journals carry no flag. 3. Period close blocker clears once confirmed. 4. Seed: one co-sg → co-in owner change for goods received on the SG USD PO, after its landed cost date.
Verify: `cd apps/web && npx vitest run src/modules/money/intercompany src/modules/stock/ledger src/modules/stock/overview` + std

**S6.20 Store money: day close, deposits, gateway settlement (C, L).** Deps S6.8, S6.11. Files: new finance/settlement.ts, money/store-money/data.ts, store-money/day-close.tsx, store-money/settlements.tsx, seed/money/settlements.json.
AC: 1. Day close per store × day: sessions with expected, counted and difference (reason), posted state, cash in transit. "Record bank deposit" (`money.post`) posts once per selection. 2. `parseSettlementCsv` refuses bad headers or rows with a plain message; `matchRows` matches by `DEMO-PAY-…` order ref or till session id; a gross mismatch or unknown ref → unmatched. 3. Import posts matched rows; unmatched rows stay as exceptions owned by finance. 4. "Load demo settlement file" builds rows for seeded web orders (fee 2 %, GST 18 % on the fee). 5. Seed: one settlement with one unmatched row.
Verify: `cd packages/domain && npx vitest run src/finance/settlement && cd ../../apps/web && npx vitest run src/modules/money/store-money` + std + dstd

**S6.21 Statements: P&L pack, balance sheet, scheduled report (A, L).** Deps S6.4, S6.11, S6.13. Files: new finance/statements.ts, money/reports/page.tsx, reports/pnl.tsx, reports/balance-sheet.tsx, apps/web/src/modules/reports/scheduled-reports.tsx.
AC: 1. `profitAndLoss(tb)`: revenue (4000+4010+4100−4050), COGS (5000+5010), gross margin %, PPV, expenses, FX net, other income, result. 2. P&L pack per book: this month, last month, FY to date, each with period and "posted up to" time (BR-E1-19). 3. Balance sheet: assets = liabilities + equity + current-year result; any difference shown. 4. Scheduled "Monthly P&L pack" can run now: one outbox row to founder and finance with revenue, margin and result, linking `/money/reports?report=pnl`. 5. Empty period → zeros, no NaN.
Verify: `cd packages/domain && npx vitest run src/finance/statements && cd ../../apps/web && npx vitest run src/modules/money/reports src/modules/reports` + std + dstd

**S6.22 Liabilities and retention export (A, M).** Deps S6.12, S6.21. Port: V1 `batches.ts` `summariseLines` l.100 + `test/batches.test.ts`. Files: new finance/liabilities.ts, finance/export.ts, money/reports/liabilities.tsx, money/reports/page.tsx, money/journals/list.tsx.
AC: 1. Store credit: GL 2400 vs Σ `creditBalance`; points: GL 2410 vs Σ balance × pointValue; difference shown. 2. Points expiring within 30/60/90 days and later (`expiringWithin`). 3. Export per book × FY: line CSV (number, date, account, Dr, Cr, fx, source key, reversalOf, placeholder) and a monthly summary CSV per account (summariseLines) labelled "for the accounting package". 4. Journals list shows "Kept 8 years (until <FY end + 8>); posted entries cannot be edited or deleted".
Verify: `cd packages/domain && npx vitest run src/finance/liabilities src/finance/export && cd ../../apps/web && npx vitest run src/modules/money/reports src/modules/money/journals` + std + dstd

**S6.23 Money attention items and search (B, M).** Deps S6.13, S6.15, S6.16, S6.17. Files: new attention/money-items.ts, attention/engine.ts, attention/use-attention.ts, search/search.ts, search/global-search.tsx.
AC: 1. payment-approval → founder (not to the maker). 2. payment-overdue → finance; critical past 30 days. 3. posting-exception (one per refusal) → finance. 4. bank-unverified → active finance users other than the changer, else founder. 5. The seed gives one of each. Search finds JE-, PMT- and LC- numbers and respects canSee(money); an empty query gives nothing.
Verify: `cd apps/web && npx vitest run src/modules/attention src/modules/search` + std

**S6.24 E2E Money (test writer).** Deps all. Flows: post new events (0 on rerun); trial balance balances; manual journal → reverse; close Nov blocked by blockers → clear → close → back-dated post refused; founder reopens; landed cost on the SG receipt → stock value; customs transfer → IC journals flagged → adviser confirm; finance makes run with a debit-note credit → finance cannot approve → founder approves → CSV once → mark paid with FX gain/loss; unverified bank refused; till close → deposit; demo settlement import with an unmatched row → attention; credit note → store-credit liability matches the subledger; P&L pack run now → outbox; auditor read-only; audit row. Verify: `cd apps/web && pnpm e2e`

**S6.25 Republish Pages + user approval (orchestrator).** Deps S6.24.

### Waves (3 developers)
| Wave | Dev A | Dev B | Dev C |
|---|---|---|---|
| 1 | S6.1 → S6.15 | S6.2 → S6.5 | S6.3 |
| 2 | S6.4 (after 6.2, 6.3) | S6.6 | S6.10 (after 6.2, 6.15) |
| 3 | S6.7, S6.11 | S6.9 (after 6.4) | S6.8 (after 6.4) |
| 4 | S6.12 | S6.13 (after 6.7–6.9, 6.11) | S6.16, S6.17 |
| 5 | S6.21 | S6.18, S6.19 | S6.14 (after 6.13), S6.20 |
| 6 | S6.22 | S6.23 | — |
Points: A 19 (1+2+3+3+2+3+3+2) · B 20 (2+2+3+3+3+3+2+2) · C 19 (3+3+3+3+2+3+2).
Soft-rule cross-dev deps (each starts only after its dep is green on main): S6.10 needs S6.15 bank fields (A); S6.13 needs S6.7/S6.8 rules (A, C); S6.17 needs S6.7 `postPayment` (A); S6.18 needs S6.7 `postLandedCost` (A); S6.14 needs S6.13 `pendingPostings` (B).
Shared-file owners: **A** access.ts, activity.ts, nav.ts, links.ts, domain package.json, masters.ts, buying/suppliers/*, seed suppliers.json, finance/journal.ts, post-buying.ts, statements.ts, liabilities.ts, export.ts, money/data.ts, money/books/*, money/journals/*, money/reports/*, seed money/books.json + periods.json, reports/scheduled-reports.tsx. **B** finance/money.ts, landed-cost.ts, valuation.ts, post-stock.ts, intercompany.ts, seed fx.json, money/posting.ts, overview.tsx, exceptions.tsx, money/landed-costs/*, money/intercompany/*, seed money/landed-costs.json, seed stock/customs-movements.json, stock/ledger/data.ts, attention engine/use-attention/money-items, search. **C** finance/books.ts, calendar.ts, periods.ts, post-selling.ts, payables.ts, payment-run.ts, settlement.ts, money/periods/*, money/payables/*, money/payment-runs/*, buying/invoices/invoice-detail.tsx, money/store-money/*, seed money/payment-runs.json + settlements.json.
No money module shares `money/data.ts` edits: each screen sub-task owns its own repo file; only A edits `money/data.ts`.
Merge order: S6.1 first. After every seed-changing merge (S6.2, S6.11, S6.15, S6.16, S6.18, S6.19, S6.20), rebase and re-gate. S6.19 goes after the S6.18 seed is on main (the customs date follows the landed cost).
Spec changes for the test writer: S6.1 access matrix (new actions, finance description); S6.2 fx seed rows (tests that count fx rows); S6.15 IFSC optional with SWIFT, bank edits clear verification (masters*.edge, suppliers*.edge); S6.17 Buying "Mark paid" removed (invoices.test.tsx:122, invoices.edge.test.tsx:133, buying invoice e2e); S6.19 customs owner change moves SG stock to IN (stock overview/levels tests on that PO's SKUs); S6.21 monthly-pnl now runs (scheduled-reports tests expecting "Comes with Finance (Phase 6)").

### Demo defaults (open client questions)
| # | Question | Default until answered |
|---|---|---|
| 1 | Accounting package (1.6) | CSV export only (lines + monthly summary per account); no sync |
| 2 | Third country (1.1) | Draft book "Third country – not set up"; refuses postings |
| 3 | SG fiscal year | April–March like India |
| 4 | Chart of accounts | Fixed starter chart, same codes in both books; not editable |
| 5 | Import IGST recoverable (5.7) | Placeholder "yes", kept out of cost, flagged |
| 6 | Transfer price (1.5, C-3) | Cost-plus 10 % placeholder; finance or founder records the adviser confirmation (note + date) |
| 7 | Who pays domestic Indian suppliers (1.9 says SG pays suppliers) | The PO company pays: SG for SG POs, IN for INR POs |
| 8 | FX source / unrealised FX (1.8) | Manual rate table; payment-date rate; realised only, no revaluation |
| 9 | Payment terms, advances (2.7, 4.8) | Invoice due date only; no advance schedule |
| 10 | Bank file (1.10) | Plain CSV; generated once |
| 11 | Payment run approver | Finance prepares, founder approves; maker ≠ approver |
| 12 | Gateway (7.2) | Demo settlement CSV, fee 2 % + 18 % GST on the fee |
| 13 | Points value (13.3) | ₹1 per point (`LOYALTY_RULES.pointValue`), expense approach |
| 14 | Insurance spread | By value, like duty |
| 15 | Goods-return / penalty debit notes | Goods return credits inventory at note value; penalty to other income, GST 0 (ADR-041); other to PPV |
| 16 | Closed periods | Apr–Oct 2026 closed; Nov 2026 onward open |
| 17 | Till float | Stays in the till; only sales cash goes to cash in transit |
| 18 | Retention (11.7) | Posted entries immutable; export per FY; demo reset is the only clear |


### Decision update (2026-12-14, ADR-058 addendum 1): Singapore pays all suppliers
Demo default 7 is replaced: SG pays every supplier. Supplier AP and payment runs live only in the SG book. For IN purchase orders the receipt/GRNI stay in IN; on invoice approval IN posts GRNI/GST/PPV vs 2500 IC payable and SG posts 1250 IC receivable vs 2000 AP (INR foreign amount kept); debit notes mirror it. Affects S6.7 (postSupplierInvoice / postDebitNote / postPayment produce SG + IN drafts for IN POs), S6.10 (payables and runs company = SG only; currency per supplier), S6.16/S6.17 (screens show SG only; the company filter shows SG), S6.19 (Intercompany screen also lists 1250/2500 balances from supplier invoices).

### Out of scope (YAGNI)
Bank statement import and reconciliation; bank API or payment execution; unrealised FX revaluation; journal batches with approval and push to Tally/Zoho/Xero; IC reconciliation, elimination and consolidated P&L; commitments vs budget; shrinkage, scrap and count-difference journals; dimensions (store, channel, season) and per-store P&L; manual-journal approvals; e-invoice IRN, e-way bill, GST returns, TDS/TCS, Singapore GST/InvoiceNow; expense claims and the payroll journal (Phase 7); voyage landed-cost true-up and COGS restatement; points expiry breakage and deferred revenue; PO advance/payment schedules; payment-run void and reissue; fixed assets, budgets, cash flow, report designer, bill OCR, opening balance import; COD (prepaid only, answer 7.6); a live FX feed.

### Notes for the orchestrator
- The repo's money convention is decimal rupees with `round2` (`packages/domain/src/procurement/purchase-order.ts:180`). Finance adds integer minor units at the ledger boundary (ADR-054).
- Seed facts behind the plan: POs are 25 co-in INR and 11 co-sg (USD/EUR); invoices include 4 paid (2 co-in, 2 co-sg); FX starts 2026-12-01 while events start 2026-11-24, hence the Nov rows in S6.2. The seeds have no owner-change or consumption movements, hence the S6.19 customs seed; consumption appears through e2e close-out. Sales-history sale rows have no refType and must be excluded from COGS.
- The supplier bank schema is IFSC-only today (`masters.ts:94`), so foreign factories cannot have bank details yet. S6.15 fixes this.
- V1 ports (clone at C:\Users\vijay\AppData\Local\Temp\claude\s\629899816019\scratchpad\enzi-erp-v1\packages\finance): src/fx.ts, src/calendar.ts, src/periods.ts, src/journals.ts, src/payment-runs.ts, src/batches.ts, with tests in test/*.test.ts. They are rewritten from BigInt/DB to pure number functions.

## Phase 6c — Stock master top-up (user request 2026-12-15, ADR-062)
Source: a competitor slide (inventory & warehouse) the user said "should be present". Gap check on main, 2026-12-15:
already built = ageing buckets 0-30/31-60/61-90/90+ (S-G.17b), item sets (style × colour × size grid), bin/rack WMS across
places (Phase 4), full or bin-level counts (Phase 4), on-hand and ageing reports. Everything below is missing or partial.
Runs after Finance is published and approved, before Phase 7 HR. Before it starts: research Ginesys, Odoo, Zoho Inventory,
Increff and ENZI-ERP-V1 item masters (memory rule) and adjust AC. No new dependency: CSV not .xlsx (Excel opens and saves CSV),
barcodes drawn as SVG by our own encoder.

| Id | Sub-task | AC (short) | Verify |
|---|---|---|---|
| S6C.1 | Product hierarchy | Division → Section → Department masters; a Style (the article) belongs to one Department; SKU = item. Master screen to add/rename/retire levels; style form picks a department; lists and reports filter and group by any level; seed maps every seeded style. | domain + web vitest `src/modules/stock` |
| S6C.2 | Standard + user-defined fields | Style carries ≥40 standard fields (listed in the brief: brand, fabric, GSM, fit, neck, sleeve, wash care, MRP, cost, HSN, origin, …), grouped in the form. Founder defines extra fields (text, number, date, pick-list; required or not) per level; values stored per style or per SKU; shown in form, list columns and filters. | same |
| S6C.3 | Bulk import and edit (CSV) | Download template (current fields incl. user-defined); upload CSV to create or update styles/SKUs; dry run lists every bad line with the reason; apply is all-or-nothing in the serial queue; export the filtered list in the same format so edit = export, change, re-import. | same |
| S6C.4 | Saved lists and copy | Save a filtered item list by name (per user); copy an existing style as a new one; copy lines from a prior transaction (PO, transfer, sales order) into a new one. | same |
| S6C.5 | Batch, serial and expiry — **superseded by E4 fabric rolls (ADR-135, `docs/bmad/epics/e4-fabric-rolls.md`): only fabric rolls, dye lots and shades are built; serials, expiry, FEFO and the expiry report are N/R** | Each style has tracking: none / batch / serial, and expiry on or off. Lot master (lot no, made on, expires on). Receipts capture lot or serials (count must equal qty); issues suggest first-expiry-first-out and refuse expired lots; serial history screen; expiry report (expired, ≤30, ≤60, ≤90 days). | same + warehouse |
| S6C.6 | GS1 barcodes — **built by E6 (`docs/bmad/epics/e6-barcodes-labels-images.md`) except GS1-128 carton labels, which are cut (ADR-192)** | GS1 company prefix setting; each SKU gets a GTIN-13 with correct check digit (bulk assign for those without); labels draw an EAN-13 barcode as SVG; scan fields accept the GTIN as well as the SKU code; GS1-128 lot/expiry on carton labels for batch items. | same |
| S6C.7 | Bulk HSN and GST update | Pick styles by filter; set HSN and GST slab with an effective date; preview of changed rows; applied in one serial step with an audit line per style; sales use the rate effective on the sale date. | domain sales + stock |
| S6C.8 | Bundles and combos | A bundle SKU lists child SKUs and quantities in one screen; bundle price split across children by MRP (exact paise); selling or scanning the bundle draws stock per child; GST per child; return QC per child; bundle stock = min over children. | stock + selling |
| S6C.9 | Inventory turns | Turns = COGS ÷ average inventory value per period, by store, department and style, using Finance valuation; days-on-hand; added to the stock reports page with CSV. | stock reports |
| S6C.10 | Item images — **built by E6 as one picture per style colour (ADR-193); lists show the first colour that has one** | One image per style and per colour (uploaded, resized in the browser, size-capped, kept in local storage; seed uses files under public/); shown in item lists, the till, labels preview and pick lists. | stock + selling |
| S6C.11 | E2E and publish | Playwright flow: import CSV → hierarchy filter → receive a batch with expiry → sell a bundle → turns report; republish Pages; user approval. | e2e |

## Phase 6d — Production top-up (user request 2026-12-15, ADR-063)
Source: the competitor production slide the user shared after the inventory one. Gap check on main, 2026-12-15: landed cost
allocation and posting are built (S6.5, S6.18); job-work POs with supplied materials, issue to the factory, receipts with final
inspection, close-out with variance and factory scorecards are built (Phase 5). Flat BOM, fixed four stages, single CMT rate,
manual issue only, cost sheet without markup-to-MRP are partial; the rest is missing. Runs after Phase 6c, before Phase 7 HR.
Research first (Ginesys, Odoo MRP, ERPNext manufacturing, ENZI-ERP-V1) and adjust AC. No new dependency.

| Id | Sub-task | AC (short) | Verify |
|---|---|---|---|
| S6D.1 | Multi-level BOM | A BOM line can be a material or a semi-finished item (collar, cuff, printed panel) with its own BOM, any depth; cycles refused; "explode" gives total raw materials per garment and per order; colour lines still apply. Make-to-order (order linked to a sales/wholesale order) or make-to-stock flag on the production order. | domain production + web making |
| S6D.2 | Process routes and alternates | Route master: ordered stages (any names, not just cut/stitch/finish/pack), each in-house or job work, with standard minutes or rate; a style has a default route and alternates; the order picks one; semi-finished items are tracked as their own stage outputs (made, issued to the next stage, balance). | same |
| S6D.3 | Jobber master and rate cards | Jobber = supplier flagged for job work, with process skills; rate card per jobber × process (× style or category) with effective dates; job order per stage pre-fills the rate. | same + buying |
| S6D.4 | Job orders end to end | Issue material or semi-finished goods to a jobber against a job order; receive back with good, rejected, shortage and excess; shortage charged or written off with a reason, excess returned or kept; jobber bill = received good qty × rate − debits, flowing to Buying invoices and Money posting. | same + money |
| S6D.5 | Issuance by consumption factor | Direct and indirect materials (thread, labels, packing) with consumption factors; issue manually or auto on stage completion (backflush) from the BOM explosion; auto issue shown before it posts; shortfall of stock refuses with the list. | same |
| S6D.6 | WIP valuation | WIP value per order and stage = materials issued (at valuation cost) + labour/job work booked − completed transfers; split material vs labour; Money posts WIP (new account in the frozen chart needs an ADR addendum) and clears it to finished goods on receipt. | domain finance + making |
| S6D.7 | Cost sheet to MRP and sample runs | Cost sheet adds overheads and landed cost per garment, target margin or markup gives a suggested MRP rounded to a price point, with GST shown; a sample run (small qty order) records actual cost and compares it with the planned sheet before bulk. | same |
| S6D.8 | Stuck WIP clearance | List WIP older than N days at a stage; clear by completing, scrapping (write-off journal) or returning materials to stock, each with a reason and approver. | same |
| S6D.9 | Item conversion | Convert qty of item A into item B (e.g. plain tee → printed tee, re-labelling) without a BOM: one screen, cost carried over plus extra cost, one stock movement pair, posted in Money. | stock + money |
| S6D.10 | E2E and publish | Playwright: two-level BOM → route with a job-work stage → issue to jobber → receive with shortage → jobber bill → WIP report → cost sheet MRP; republish; user approval. | e2e |
