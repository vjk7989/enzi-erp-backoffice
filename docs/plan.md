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
