# Architecture Record Document

Append-only. To change a decision, add a new ADR that supersedes the old one.

## ADR-001 Agent pipeline and model roles — 2026-12-10 — Accepted
Opus orchestrates and plans; Sonnet `lean-developer` agents build; a separate Opus `lean-test-writer` writes edge-case tests for every sub-task from diff + AC only; Haiku `lean-test-runner` runs them in parallel and summarizes. Red stops related work until fixed. Rules frozen in CLAUDE.md.
Why: user's standing rules; each model on the work it is best value for; deterministic process.

## ADR-002 Monorepo: pnpm workspaces + Turborepo — 2026-12-10 — Accepted
`apps/web` (Next.js) and `packages/ui` (design system). Turborepo gives task caching and `--affected` runs.
Why: reusable design-system package; CI checks only what changed. Alternatives: single app (no reuse boundary), Nx (heavier).

## ADR-003 Frontend: Next.js App Router + TypeScript strict, Node 22 — 2026-12-10 — Accepted
Why: user preference; server components fit data-heavy ERP screens; strong agent familiarity.

## ADR-004 Design system: shadcn/ui (Radix + Tailwind v4) in `@enzi/ui` — 2026-12-10 — Accepted
Own tokens as CSS variables in `tokens.css`; components owned in-repo; data tables via TanStack Table when first needed.
Astryx (Meta, astryx.atmeta.com) evaluated: rich ERP-friendly set (Table hooks, AppShell, PowerSearch, TransferList) but in Beta, built on StyleX with exact Core version pins; mixing it with Tailwind needs CSS layer bridging. Rejected for now to avoid two style systems and beta churn. Revisit if the user prefers it.

## ADR-005 CI: one frozen GitHub Actions workflow, affected-only — 2026-12-10 — Accepted
`turbo run lint typecheck test build --affected` with full git history and cached turbo artifacts; concurrency cancels stale runs. Feature work never edits the workflow.
Why: user asked that each change only builds/tests the parts it touches and the pipeline is not rebuilt per change.

## ADR-006 Worktrunk worktrees for parallel developers, local merge then push — 2026-12-10 — Accepted
Each parallel developer works in its own `wt` worktree; orchestrator merges green branches one at a time with `wt merge main` and pushes `main`. CI red on `main` counts as red under R2.
Why: isolated diffs, one clean commit per sub-task. Fallback: `git worktree`.

## ADR-007 Testing: Vitest + React Testing Library — 2026-12-10 — Accepted
Unit/component tests in each package. Playwright e2e is added only when the first end-to-end flow exists (YAGNI).

## ADR-008 Source ingestion tools — 2026-12-10 — Accepted
Firecrawl (keyless CLI or `firecrawl-local`, no key in repo; AGPL tool used externally, not linked into app code) to turn source-of-truth pages into markdown under `sources/`; `agent-reach` for read-only GitHub/YouTube/social; `agent-desktop` for desktop GUI sources.

## ADR-009 Variant props fall back to the default at runtime — 2026-12-10 — Accepted
Button/Badge (and future cva components) map a variant or size outside the variant map to `undefined`, so defaults apply. ERP data (statuses) may reach a variant prop untyped; an unknown value must never render an unstyled element. Found by the Opus edge-case tests in S0.2.2.

## ADR-010 Merge with `wt merge main --no-squash` — 2026-12-10 — Accepted
Supersedes the merge command in ADR-006. Keeps one commit per sub-task on `main` (wt's default squash would collapse a task's sub-tasks into one commit).

## ADR-011 Line endings LF via `.gitattributes` — 2026-12-10 — Accepted
`* text=auto eol=lf`: Windows dev machine, Linux CI; avoids CRLF diffs and shell-script breakage.

## ADR-012 Repository is public — 2026-12-10 — Accepted
User's decision, to run GitHub Actions without a billing block. Consequence: never commit secrets, real customer data or licensed source material; `sources/` content must be checked before commit (R10).

## ADR-013 Client sources stay out of git — 2026-12-10 — Accepted
`sources/` (client PDFs, discovery answers, scraped Ginesys/CodeCanyon pages and images) is gitignored because the repo is public and the material is ENZI-internal or third-party copyrighted. Agents read it from `G:\enzi-erp-backoffice\sources\`. Derived specs we write ourselves (plans, design system) live in `docs/`.

## ADR-014 Product scope and order: six modules, one at a time, approval-gated — 2026-12-10 — Accepted
Order: Procurement → Inventory → Sales & Distribution → Warehouse → Production → Finance & Accounting. Ginesys One module set is the baseline to match; ENZI's discovery answers and the Selvedge/Console designs win where they differ. Each module ends with a demo deploy and the user's approval before the next starts. Frontend-only now; SQL backend comes after the user says so.

## ADR-015 Data access through a repository port with a local adapter — 2026-12-10 — Accepted
Screens never touch storage. `packages/domain` holds zod schemas, types and pure business rules (status transitions, totals, matching). A `Repository` port (async CRUD + list query with filter/sort/page) is implemented now by a browser `local` adapter: JSON seed files in the repo, user changes persisted to localStorage under a versioned key, with a "Reset demo data" action. Later an `http` adapter calls the real `/api/v1` backend with the same signatures, so screens and hooks do not change.
Why: user wants no rewrite when the SQL backend arrives; mirrors the Selvedge rule "every action is an API call". Alternatives: Next route handlers writing JSON files (fails on Vercel's read-only FS), IndexedDB (more code, not needed at demo data sizes; swap is local to the adapter if needed).

## ADR-016 Server state and caching: TanStack Query — 2026-12-10 — Accepted
All reads/writes go through TanStack Query hooks per module (`useXList`, `useX`, `useCreateX`…), with query-key factories, cache invalidation on mutation and optimistic updates where cheap. Gives caching, dedup and background refetch now and with the HTTP adapter later.

## ADR-017 Forms and tables: react-hook-form + zod resolver; TanStack Table — 2026-12-10 — Accepted
Same zod schemas validate forms and repository writes. Data tables use TanStack Table (sorting, filtering, pagination) wrapped once in `@enzi/ui` as `DataTable`. Virtualisation only when a table needs it.

## ADR-018 App structure: route groups + module folders — 2026-12-10 — Accepted
`apps/web/app/(console)/<module>/…` routes are thin; logic lives in `apps/web/src/modules/<module>/` (`hooks/`, `components/`, `screens/`). Shared shell (sidebar, topbar, page header) in `src/shell/`. Modules not yet built show a "Coming next" page so every nav link works.

## ADR-019 Demo deploy on Vercel — 2026-12-10 — Accepted
Vercel CLI is logged in on this machine. Each approved module gets a preview/prod deploy for client demos. Not static export: keeps dynamic routes (`/purchase-orders/[id]`) simple for user-created records. GitHub Pages not used.

## ADR-020 Demo identity: role switcher, no real auth — 2026-12-10 — Accepted
A demo user switcher (Sujith · founder, Aditi · buying and sourcing, Meera · quality, Farah · finance) sets the acting user; permission rules from the discovery answers (e.g. only the founder may change a PO price; sourcing manager raises POs) are enforced in domain rules and the UI. The sign-in screen from the designs is a visual demo only. Real auth (2-step) comes with the backend.

## ADR-021 E2E: Playwright, run locally by the Haiku runner — 2026-12-10 — Accepted
Supersedes the "later" part of ADR-007. Key user flows per module get Playwright tests in `apps/web/e2e/`, run locally. Not added to CI now because CI is frozen (R7); adding it needs the user's OK.

## ADR-022 Design system follows the ENZI Console screens — 2026-12-10 — Accepted
Spec in `docs/design-system.md` (Fable, from the client screens). Light only: dark mode removed (YAGNI; supersedes the light+dark tokens of S0.2.1, whose token test is updated to the new spec — a spec change, not a weakened test). Fonts: Bricolage Grotesque (display), Manrope (UI), IBM Plex Mono (IDs/numbers) via next/font. Orange `#f16029` is fill-only with ink labels (white on orange fails AA). Visual style never comes from CodeCanyon templates; those inform flows and fields only. Open: mono face pick to confirm with the client.

## ADR-023 Navigation labels use ENZI's words — 2026-12-10 — Accepted
Sidebar follows the Console designs: Buying (Procurement), Stock (Inventory), Warehouse, Making (Production), Selling (Sales & Distribution), Money (Finance & Accounting). Page eyebrows carry the module name. Sub-pages of the active module appear as sidebar sub-items.

## ADR-024 TanStack Table pinned to v8 — 2026-12-10 — Accepted
v9 (current npm latest) has a new features-based API; v8 is stable and well known. Supersedes the unpinned mention in ADR-017. Upgrade later as a separate task.

## ADR-025 Test workers capped at 4 per package — 2026-12-10 — Accepted
Vitest defaulted to ~15 jsdom workers on this 16-core / ~3.4 GB-free machine and crashed with a V8 out-of-memory error while several packages tested at once. Every vitest config sets max 4 workers. CI runners are small, so this costs nothing there.

## ADR-026 Local gate runs with turbo --concurrency=1; one heavy job at a time — 2026-12-10 — Accepted
This workstation often has under 2 GB RAM free (other apps). Parallel turbo tasks plus a dev server caused V8 out-of-memory crashes. Local gate command: `pnpm turbo run lint typecheck test build --force --concurrency=1`. Never run a dev server or Playwright while a gate runs. CI is unaffected.

## ADR-027 Forms: controlled inputs + zod safeParse, no react-hook-form — 2026-12-10 — Accepted
Supersedes the form part of ADR-017. The same zod schemas validate forms (per-field errors from `safeParse`) and repository writes. No extra dependency; forms are small enough. Revisit if a form grows large enough to have performance issues.

## ADR-028 Gates run with --force; ignore rules anchored — 2026-12-10 — Accepted
A broad `.gitignore` pattern (`reports/`) hid a feature folder; turbo excludes ignored files from its hash and replayed a stale green result. Rules: ignore patterns for tool output are anchored to the root (`/reports/`); every gate run by the test runner uses `--force`. CSV exports neutralise formula injection (leading `'` on text cells starting with = + - @ tab CR).

## ADR-029 Demo hosted on GitHub Pages; record pages use ?id= URLs — 2026-12-10 — Accepted
Supersedes ADR-019 (Vercel). User's choice. GitHub Pages is static, so the app builds with `output: "export"` when `GITHUB_PAGES=1`, with `basePath`/`assetPrefix` `/enzi-erp-backoffice`, `trailingSlash: true`, unoptimised images. Dynamic `[id]` routes cannot serve records created in the browser, so every record page becomes a static route reading the id from the query string: `/buying/<collection>/view?id=<id>`, `/buying/<collection>/edit?id=<id>`, `/buying/quotes/compare?id=<id>`. All record links go through one helper (`apps/web/src/shell/links.ts`). Publishing pushes the exported `out/` to a `gh-pages` branch from the workstation, so the frozen CI workflow is untouched (R7). When the real backend arrives, the same helper can switch back to path ids.

## ADR-030 Demo sign-in and central RBAC — 2026-12-10 — Accepted
Supersedes the role-switcher-only part of ADR-020. User request: demo users, roles, logins, RBAC.
- One access model in `packages/domain/src/access.ts`: roles (founder, sourcing, designer, qc, finance, warehouse, auditor = read-only), an action catalogue (`<area>.<verb>` keys with descriptions), areas for navigation, and one role → actions matrix. `can(user, action)` and `canSee(user, area)` are the only checks; module code never tests roles directly.
- Demo sign-in: email + password checked in the browser against seed users (status active|inactive); one-click demo accounts listed on the sign-in page with their passwords (intentional: public demo, fictional data). Session in localStorage; console routes redirect to /sign-in when signed out; sign out in the user menu. Inactive users are refused.
- Settings → Users (founder only: add, change role, deactivate) and Settings → Roles and permissions (read-only matrix view).
- Not security: everything runs client-side in a static demo. Real auth (two-step, server-enforced permissions, row-level security) comes with the backend; the action catalogue is designed to become the API permission list.
Addendum 2026-12-10: `supplier.manage`, `material.manage`, `contract.manage` = founder + sourcing (stricter than the pre-RBAC screens, which had no check). Area visibility per role is defined in `access.ts` AREAS.
Addendum 2 (2026-12-10): two more actions — `requisition.override` (founder: submit/withdraw anyone's requisition) and `attention.seeAll` (founder + auditor: see everyone's Today/attention items, auditor read-only). With these, no module code compares role names.

## ADR-031 GitHub Pages build flattens Next segment prefetch files — 2026-12-10 — Accepted
On this Windows workstation, `next build` with `output: "export"` writes segment prefetch payloads nested (`__next.!KGNvbnNvbGUp/<seg>/__PAGE__.txt`) while the client requests flat dot-joined names (`__next.!KGNvbnNvbGUp.<seg>.__PAGE__.txt`); every such prefetch 404s and client navigation can leave the page blank. `trailingSlash` does not change it and the docs are silent. Fix: the Pages build (`pnpm --filter web build:pages`) runs a post-build script that copies each nested segment file to its flat name inside `out/`. The e2e Pages smoke and the publish both use that script. Revisit when Next fixes the path join or when the build moves to Linux CI.
UI links: `@enzi/ui` renders anchors through `LinkProvider` (default `<a>`); apps wire `next/link` so basePath and client navigation apply.
Accepted risk (2026-12-10): flatten overwrites an existing flat file silently and two different nested paths can map to one flat name; Next's segment names and this app's routes never produce either case.

## ADR-032 Inventory on one append-only stock ledger — 2026-12-10 — Accepted
Quantities exist only as movements; balances are computed (by SKU × location × state × owner). Corrections are reversing movements; the ledger repository refuses update/delete. State and owner changes are paired movements so a piece is counted once. States: on-the-way, awaiting-inspection, ready, reserved, held, rejected, rework. Sellable = ready − reserved, minus a 2-unit online buffer per SKU-location for the web channel (discovery 7.4). Owner (ENZI Singapore / ENZI India) changes at Indian customs without movement (1.3, 5.2). Mirrors Selvedge p8 and the client's Console designs; Ginesys overwrites stock positions and has no QC states.
New role `store` (store manager) for store-side receiving/counting (8.10, 6.6). Product master = styles → colours → sizes → SKUs.
Addendum (2026-12-10): a reservation is a paired state change ready→reserved (kind sale-reservation), so sellable = what is still in state ready (minus the online buffer); reserved is never subtracted twice.
Addendum 2 (2026-12-10): ledger quantities are finite, non-zero, at most 3 decimals (pieces are whole; fabric metres may be fractional later); balances round to 3 decimals; helpers refuse qty ≤ 0, same-state and same-owner changes; a movement can be reversed once; sellable() takes an optional owner (Singapore-owned stock is not sellable in India until customs clears).
Addendum 3 (2026-12-10): movement kind bin-move (paired, within one location) and optional lotId on every movement, added before any real data exists because an append-only ledger cannot be back-filled (inventory benchmark P1).

## ADR-033 Buying v2: approvals, templates, work orders, line awards — 2026-12-10 — Accepted
User request after reviewing Buying: match leading ERPs. One approval engine (rules by value/supplier/category/company, up to 3 role levels, submit/approve/reject/return/withdraw, history) used by POs, PO templates and work orders; POs gain `pending-approval`, revisions and an amendment log; re-approval on a founder price/qty change. Work orders are POs of kind `job-work` with components and a material-issue step (SAP/Odoo/Ginesys pattern). PO templates are approved saved line sets (Odoo pattern + ENZI approval). Quotation awards go per line → one draft PO per supplier; quote validity enforced. Printing uses a print-styled page + browser "save as PDF" (no PDF library, YAGNI). Demo approval thresholds are placeholders for ENZI to confirm.

### ADR-033 addendum 1 — Approval engine decisions (2026-12-10)
- Rule value = PO grand total in ₹ incl. tax and charges (`poTotals().totalInr`, whole rupees). `maxValueInr` inclusive. Matching rules: most levels wins; tie → first listed.
- A rule's level roles must hold the document's approve action (`po.approve`; `template.approve`; work orders use `po.approve`); the schema refuses others.
- Levels approve in order; reject needs a note, return needs a comment, withdraw is the submitter's; all three send the PO back to draft. Founder self-approval is allowed (small team).
- Sent PO: any saved edit bumps `revision`; it re-enters `pending-approval` only if a rule applies AND the new total exceeds `approvedTotalInr` (set when it became sent). Cuts never re-approve. Confirmed-or-later: revision only. Amendment log records line rate/qty only.
- `pending-approval` is not committed: excluded from spend, live orders, PO tracking and "last paid".
- Today item for a waiting approval goes to the first active user holding the level's role; the founder sees all.
- Demo thresholds (₹2 lakh founder; ₹10 lakh founder + finance; templates founder; work orders ≥ ₹1 lakh founder) await ENZI's confirmation.

### ADR-032 addendum 4 — Inventory wave 2 decisions (2026-12-11)
- "Ready to sell" views (lookbook, size grid, sellable) count warehouses and stores only; factories hold stock but do not sell. Where-it-is, by-state and accounting count every place.
- Running-low is a temporary constant (15 ready per SKU) until per-SKU min/max arrive in S2.3.1.
- Transfers: dispatch draws the owner's ready stock unbinned first, then bins in code order (one transfer-out per source), and lands as on-the-way at the destination; receiving moves on-the-way → ready; a short receipt must be resolved piece by piece (found → ready, courier claim / write-off → adjustment). Excess receipt is refused ("Count again"). A store user acts only at its own location.
- Bin moves are paired movements under one ref; the store role cannot move held or rejected stock; both bins must belong to the place. New action `stock.move` (founder, warehouse, store).
- Adjustments: head office only (`stock.adjust`); movements are appended first and the ADJ record kept only if the ledger accepts them; places limited to warehouses and stores; SKUs must exist.
- Counts: blind counting from a frozen ready snapshot; approve (`stock.adjust`) posts count-corrections against the frozen expected so later movements stand; reject-and-recount creates a child count of the rejected lines and posts nothing; approve/recount/cancel are serialised so a double click cannot post twice.

### ADR-032 addendum 5 — Inventory wave 3 decisions (2026-12-11)
- Stock levels: integer min/max per SKU × store (`stockLevels.manage`). Below min = ready < min, used by both the levels page and the overview; SKUs without a level fall back to the running-low constant.
- Replenishment: need = max − (ready + on the way); supply = the warehouse's sendable stock for the store's owner (co-in only — Singapore-owned stock is never offered); scarce stock goes to the higher 4-week seller first (tie → level order); a similar item (neighbouring size, then other colour) is hinted from what is left after the list's own allocations. "Create transfers" makes requested transfers, guarded against double clicks. Sales are a seeded stand-in until Selling exists.
- Buying → Stock: garment materials link to a style and colour; a garment receipt line carries a size split that must equal the good pieces received; posting writes per-SKU receipt movements (awaiting inspection, owner = PO company) first and refuses unknown SKUs; damaged pieces never enter stock. One `releaseStock` function drives QC from both the receipt and `/stock/inspection` (`stock.release`), whole pieces only; the receipt line's QC state is derived from the ledger.
- Customs owner change (co-sg → co-in): ready stock only (QC first), whole pieces, drawn unbinned then bins; `stock.adjust`.
- Carrier claim: short = shipped − received − damaged; claim none → claimed → settled | written off (`invoice.match`); attention item to finance, due receipt + 3 days.
- Stock reports and as-of dates use the local calendar day; transfer register "sent" counts dispatched transfers only; stock-out items go to the store manager, else warehouse, else founder.

### ADR-034 — Sales & Distribution ("Selling") model (2026-12-11)
Status: accepted. Context: Phase 3, ENZI discovery §6.7, §7, §8, §9, §11, §13; benchmark `docs/benchmark/sales-distribution.md`.
Decisions:
1. Orders and fulfilment: a web order exists only after payment (a "(demo)" action stands in for the website and gateway; no COD). Stock is
   reserved at Bhiwandi (co-in only) at payment; online sellable = ready − 2; unreservable lines wait for stock. One shipment per dispatch,
   one tax invoice per shipment; picking is one confirm step (WMS picking belongs to the Warehouse module). Routes under `/selling`.
2. Ledger (extends ADR-032): kinds `sale` and `sale-return`; release = paired reserved→ready; pieces leave at dispatch or the till sale;
   returns come back as awaiting-inspection at the receiving place; ledger first, records only if the ledger accepts.
3. GST (demo, adviser confirms): one registration per state (MH 27, DL 07, KA 29, TG 36); place of supply → CGST+SGST or IGST; MRP is
   tax-inclusive, odd paisa to SGST; apparel 5% up to ₹2,500 per piece before tax else 18%, other HSN 18%; numbering per GSTIN × FY ×
   series ≤ 16 chars; invoices immutable, credit notes correct them.
4. Pricing: same price everywhere plus one optional member price per style; no discount field; promotions wait for 7.9; shipping ₹0 until 7.5.
5. Returns and refunds: store credit only, no fee; a credit note for every refund; points earned reversed and spent restored pro rata;
   exchange = new order paid from that credit after the return arrives; 15-day window placeholder; pre-dispatch cancel and RTO also
   refund to credit until the client says otherwise.
6. Loyalty and store credit: append-only ledgers; FIFO 12-month point expiry; placeholder earn/value rules and tiers (launch N = 500);
   points and credit are tenders (taxable value unchanged) until 13.6 is decided.
7. Till: one open session per store, no sale without one; close with expected vs counted per payment method, a difference needs a reason;
   open → closed (sent to head office) → reviewed by finance; no offline mode, no discount.
8. New role `support` (Customer service, 9.11) and Selling actions/areas in the RBAC matrix.
9. External systems (payments, card machine, OTP, WhatsApp/email, courier events) are simulated and labelled "(demo)"; nothing is sent.
10. Replenishment ranks stores by real store sales (28 days ending today, fallback to the latest sale); seeded history is net-zero
    opening/sale pairs; `sales-4w.json` is deleted.
11. Process: empty seed files are pre-registered so parallel developers never share a file (deliberate YAGNI exception).

#### ADR-034 addendum 1 — Selling waves 2–4 decisions (2026-12-11)
- Orders and shipments: shipped-seed order numbers need not be in date order; "delivered" is stamped at the click; late-shipment attention is per order, SLA 2 days from payment (local date); RTO attention is critical.
- Invoices: walk-in recipient is "Counter sale, <city>, <state>"; each store has its own till series (BD, KM, IN, JH); a refund's credit note goes against ONE invoice that still has all returned pieces to credit — returns spanning two invoices are refused with a message (no multi-note field). One shared pre-check (`creditNoteProblem`) serves till and web returns.
- Returns: web returns claim only pieces from delivered shipments; the 15-day window runs from the earliest delivery among the returned SKUs; an RTO can be received once (the RTO list skips shipments that already have a return); receive/inspect follow one location rule (`mayWorkAt`): store users only at their own store, warehouse and founder at Bhiwandi. Exchange may use the whole remaining credit, may repeat while credit remains, and is refused at zero credit.
- Store credit: the store-credit share of a refunded sale is refunded as credit; Infinity/NaN credit refused.
- Reports: net = invoices − credit notes, a credit note counts in its original invoice's channel; "not shipped" = nothing shipped yet (partly shipped excluded, same as the orders chip); returns rate (web + RTO, 30 days) may exceed 100% because returns of earlier shipments count; store-sales net may be negative; overview tiles count only what the user's linked list shows (e.g. a store user's till differences).
- Seeds: the net-zero sales-history seed (~281 KB) is accepted.

#### ADR-034 addendum 2 — Selling approved (2026-12-11)
The user approved Module 3 Selling ("Approve, continue") after the republish (gh-pages 74a688c). Phase 4 Warehouse starts per ADR-014.

### ADR-035 — Warehouse model (2026-12-11)
Status: accepted. Context: Phase 4, discovery §5.5, §5.8, §6.2–6.4, §8.1, §9.3, §9.4, §9.8–9.9; `docs/benchmark/warehouse.md` P1 + P2-1/3/5/6/7.
Decisions:
1. Placement: Warehouse is a workflow layer. New screens under `/warehouse` (area `warehouse` = founder, qc, warehouse, auditor
   read-only); handheld layouts under `/m` (route group, no sidebar, gated by action so store users can receive and count). Existing
   `/stock` and `/selling` routes and records stay; nothing moves.
2. Ledger (extends ADR-032/034): no new kind or state. Unbinned pieces at a place with bins are its receiving area; putaway = paired
   `bin-move` from no bin into a bin. Reserved pieces never move between bins (order and transfer picks find them by refType/refId).
   Transfer pick = paired ready→reserved per bin under refType `transfer`; dispatch takes from it; cancel releases it. Online picking
   writes nothing (reserved at payment). Manifest close ships through the existing `sale` path, all-or-nothing.
3. Storage (demo default, 6.3 / open question): chaotic with style-colour grouping — same style-colour with room, then first empty bin
   by code; optional per-bin `maxPieces` and `oneStyleColour`; ready → storage zones, held/rejected/rework → returns zone; one fixed
   function, no rule engine.
4. Picking: twice-weekly transfer batches (Tue/Fri placeholder) → one combined pick list in bin-path order, sorted into cartons per
   store at the output (carton code `<transfer>-C<n>`). Short pick needs a reason, lands on the lower 4-week seller first (9.2) and
   raises a bin-count task; it never adjusts stock (6.8). Online orders: combined pick list from shipments in `pick`, no batch record.
5. Scanning and labels (demo default for 6.4): keyboard-wedge scan field only; codes = SKU code, bin code, carton code, shipment
   number. Labels are print-styled pages with large text codes; symbology waits for 6.4 (no barcode or PDF library, ADR-033).
6. Own staff (demo default for 6.2); 3PL mode deferred (P3-6).
7. Inbound: gate-entry Arrival per PO with the 5.5 documents checklist; missing documents warn and raise attention to sourcing, never
   block receiving; a receipt links its arrival.
8. Tasks: "My tasks" derived from existing documents per role and place; no task engine or assignment.
9. Not built: pack station / multi-box, separate returns queue, wave picking, routing, pick-face replenishment, yard, device/printer
   APIs (reasons in plan Phase 4 "Out of scope").
10. Process: empty `seed/warehouse/putaway-movements.json` pre-registered in `ledger/data.ts` (same YAGNI exception as ADR-034 #11).

#### ADR-035 addendum 1 — Warehouse build decisions (2026-12-12)
- Access: `sourcing` joins the Warehouse area (read access; it holds `receipt.post`, records arrivals and owns "documents missing" items). Actions stay per action.
- Ledger: putaway, picks and counts handle lots (rows per bin × lot); quantities are whole pieces in every planner; `planBinMove` refuses reserved/on-the-way and never throws. QC release of held stock that sits in a bin first moves it back to no bin, then releases — released ready stock re-enters the putaway queue so it lands in a storage zone (ADR-035 #3).
- Concurrency: every multi-record warehouse action (batch confirm/dispatch/cartons, online start/confirm picking, manifest close, handheld count save) runs check-then-write inside one serialised queue and re-reads state there; any refusal writes nothing. Buying number generation takes the number at save time behind a synchronous click guard.
- Cartons: whole pieces; duplicate or badly formed codes and SKUs not on the transfer are refused at save.
- Handheld: blind counts save only bins visited this session (re-read at save); loose pieces only on whole-place counts; scanning an item at the bin step switches item. A user with an own place works only there (store users never see Bhiwandi put-away).
- Manifest close records the same "shipped" customer message as a normal ship, after all writes succeed.
- Lists fall back to their default group for unknown URL filters (arrivals, receipts, invoices, purchase orders).
- Seeds: putaway seed bins most Bhiwandi stock (bins A-01-01, A-01-02, A-02-01 untouched); four requested transfers TR-000005..008; arrival numbers 6-digit like every other series. Count-based tests read the seed at runtime or build their own data.
