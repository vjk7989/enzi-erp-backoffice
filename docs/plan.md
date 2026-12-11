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
