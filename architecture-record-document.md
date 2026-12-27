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

### ADR-036 — Module census drives gap closure before each new phase (2026-12-12)
**Context.** The user asked for a deep check of every module and sub-module the leading ERPs ship (docs, sites, YouTube) and a re-check of finished phases before going on.
Seven Sonnet researchers produced `docs/benchmark/census/*.md` (672 union rows, each matched against ENZI code); `docs/benchmark/census/README.md` holds the gap plan.
**Decision.**
1. P1 gaps in the module awaiting approval are closed before asking for approval (Warehouse wave 5: handheld receipt against arrival/PO, count plans, packing slip).
2. P1 gaps in approved modules that rest on ENZI's discovery answers become one gap-closure wave (G) before Phase 5; open answers get demo defaults recorded in that wave's plan (e.g. promotions types, 7.9).
3. Gaps owned by later modules stay with those phases (landed cost, valuation, payments → Phase 6; tech packs, BOM, AQL inspections, WIP, consumption → Phase 5).
4. HR and payroll (answers section 10) has no phase yet; adding it is the user's decision.
5. A census is refreshed before each new phase starts; YouTube top-up when the rate limit allows.
**Consequences.** More work before Phase 5, but every approved module matches what ENZI's answers ask for and what peers ship.

#### ADR-036 addendum 1 — user decisions on census gaps (2026-12-12)
- HR and payroll becomes **Phase 7**, after Finance (payroll posts into the Finance ledger).
- Production does **not** track cutting (markers, lays, bundle tickets): the factory's job. ENZI tracks size ratio, fabric issued and stage quantities.
- Promotions (answer 7.9) for the demo: **discount codes, buy X get Y, scheduled price drops, member-only offers** (incl. the birthday offer). No manual discount at the till stays (8.3).

The user approved Module 4 Warehouse ("Approve, continue") after the republish (gh-pages 093bbd0, 2026-12-12). Wave G gap closure (ADR-036) starts next.

### ADR-037 — Promotions model (2026-12-12)
Four kinds (ADR-036 addendum 1): code, buy-x-get-y, price-drop, member (incl. birthday month). A promotion lowers the line `unitPrice` (GST-inclusive); lines keep `listPrice` and `promotionId`. One promotion per line — lowest unit price wins, ties go to the first listed. Buy X get Y frees the cheapest qualifying pieces per promotion and spreads the discount by price; per-unit prices are whole paise, so `discount` = list total − Σ unitPrice × qty and can differ from the freed value by a few paise (accepted for the demo). GST and credit notes use the net `unitPrice`. Member `birthday` "MM-DD"; style `launchOn` with members 2 days early (`onSaleFor`). No manual discount at the till (8.3).

### ADR-038 — UPI tender at the till (2026-12-13)
`upi` joins the tender methods and till Amounts (stored sessions default to 0). A UPI tender carries a demo ref `DEMO-UPI-<sale number>`; no gateway. UPI is expected, not counted, at close: a missing counted UPI equals expected. Change comes only from cash. UPI earns points like card.

### ADR-039 — Demo outbox for supplier and staff messages (2026-12-13)
Messages to suppliers (PO/RFQ) and staff (scheduled reports) go to one local outbox (`enzi:v1:outbox`, status "demo – not sent"); customer messages stay in the Selling messages store. One row per contact × channel; the same document to the same contact and channel on the same local day writes nothing new (check and write in one serial queue). Links in messages are absolute via `absoluteLink()` using `NEXT_PUBLIC_BASE_PATH` from next.config (the Pages basePath), with a trailing slash. Nothing is really sent until a mail/WhatsApp provider is chosen.

### ADR-040 — Opening stock and movement reversal (2026-12-13)
A new store's opening stock is one transfer request from Bhiwandi sized from a reference store's 4-week sales × city demand % (each size ≥ 1); it is refused once the store has movements or an open opening transfer. The `opening` movement kind stays for initial balances. From the UI only adjustments, opening balances and bin-move pairs can be reversed (with a reason, `stock.adjust`); document movements are corrected through their documents. A bin-move pair is matched by refId + SKU + state + owner + lot + place + time.

### ADR-041 — Late delivery reasons and penalties (2026-12-13)
A late PO records a reason (supplier capacity, material delay, quality rework, transport, other + note). Contracts may carry a late penalty % per whole late week and a cap %, applied per late line. The penalty is raised once per PO as a debit-note line with tax 0 (demo, until the GST treatment is confirmed — 5.7); the contract is the supplier's newest one covering the order date. Calendar dates are checked as real dates.

### ADR-042 — Customer service cases (2026-12-13)
A case (CS- numbers) belongs to a customer (optionally an order), is owned by an active support user (else the founder), is due 2 local days after opening, keeps notes, and closes only with a resolution. Only `case.manage` (founder, support) changes cases. No attention kind yet.

### ADR-043 — Audit trail at the storage layer (2026-12-13)
Every create, update and remove through the local store appends one line to `enzi:v1:audit`: who, when, store, record, action and top-level field before/after (createdAt/updatedAt excluded; no-op updates write nothing). Lines are newline-separated JSON, capped at 2,000; seeding, reading and the log stores (activity, outbox, messages) are not audited; demo reset clears it. Readers: founder and auditor (`audit.view`). When a real backend arrives the same rows move to the server.

Wave G also adds: UPI tender (ADR-038), promotions (ADR-037), member birthday + style launch date with 2-day member early access, receipt unit conversion with exact PO-unit values until the user types, e-receipt for consenting members, similar item when sold out (same category, gender, size; nearest MRP; max 3; never stock already in the basket), five morning numbers on Today, stock ageing (FIFO by arrival at the place), scheduled reports (fixed; P&L pack waits for Phase 6).

The user approved wave G gap closure ("Approve, continue") after publishing (gh-pages f22fb77, 2026-12-13). Phase 5 Production and Quality planning starts next.

### ADR-044 — Making access and placement (2026-12-13)
New actions: `techpack.edit` (designer, founder), `techpack.approve` (founder), `production.manage` (sourcing, founder), `inspection.manage` plan (qc, sourcing, founder), `inspection.record` (qc, founder; 3.6), `inspection.reinspect` (qc only; 3.8). The auditor joins the `making` area read-only. Routes live under `/making`; samples stay at `/buying/samples`.

### ADR-045 — Production order is a companion of a job-work PO line (2026-12-13)
One production order (`PRD-`) per job-work PO line. The PO keeps money, approvals, components, material issue, receipts, late reason and penalty (ADR-033, ADR-041). The production order holds size ratio, fabric supplied by (ENZI / factory / mixed), time-and-action dates, stage reports and close-out.

### ADR-046 — Tech pack versions and the bulk gate (2026-12-13)
A tech pack is one record per version: draft → in-review → approved → superseded; approved is frozen; BOM and POM chart (cm, ± tolerance, graded per size) live in the version. Designer submits, founder approves. A production order pins an approved version and needs an approved PP sample of that garment at that version (2.6: designer and founder).

### ADR-047 — Raw materials in the stock ledger (2026-12-13)
Fabric, trim and packaging get ledger rows with skuId = material id. Receipts post `ready`. Issue to a factory = transfer-out/in pair into `Supplier.locationId` (no on-the-way leg; owner unchanged). New movement kind `consumption`, posted at close-out; leftover stays at the factory (4.3 undecided). Garment views ignore `mat-` ids. Closes the "fabric/trim stock not in the ledger" follow-up.

### ADR-048 — Stage tracking without cutting detail (2026-12-13)
Fixed stages cut, stitch, finish, pack, keyed by ENZI staff from factory reports (4.5); reports append-only; good + rejected ≤ in; a stage takes in at most the previous stage's good. T&A back-scheduled from ex-factory (−21/−10/−7/−3 days, final inspection −2), editable. Late = past due and not done; reasons reuse `LATE_REASONS`. Sourcing lead = PO owner, else first active sourcing user, else founder; notify = attention item + demo outbox row (ADR-039). Penalty stays on the PO (ADR-041).

### ADR-049 — Inspections and AQL (2026-12-13)
ISO 2859-1 general level II, normal single sampling. Demo limits: critical 0; major and minor each at AQL 4.0. An out-of-tolerance measurement counts as one major defect. Evidence: ≥1 photo per inspection, a photo per major/critical defect. Failed → rework (qc re-inspection, round + 1) or send back. No concession (3.9).

### ADR-050 — Final inspection gate at goods receipt (2026-12-13)
A job-work garment receipt (desktop and handheld) is refused unless its production order has a passed final inspection, and received qty ≤ Σ passed final lot sizes − already received. Moves to shipment creation when international logistics exists.

### ADR-051 — Cost sheet and factory scorecard are computed, not stored (2026-12-13)
Cost sheet: BOM qty × rate (preferred supplier's agreed rate, else newest price-list entry, else flagged), CMT converted to INR at latest FX, gap to target and Style.cost, % of MRP. Scorecard per factory: orders, on-time ex-factory %, first-pass final %, defect rate, rework rate, stage rejection %, average days late. Landed cost and standard vs actual go to Phase 6.

### ADR-052 — ENZI-ERP-V1 as an idea source only (2026-12-13)
The user shared Cloudspears-Nik/ENZI-ERP-V1, a separate vendor build for the same client. It has no license and another stack, so no code or data is copied. Its rules are used as a checklist for Phase 5–7 planning (docs/benchmark/census/enzi-erp-v1-review.md). Client-facing rules that differ from our approved modules (offline POS, refund default, invoice number format, no hand SKU entry) are raised with the user, not adopted silently. First adoption: optional colourway on tech-pack BOM lines (their DEC-189; ENZI answer "BOM changes with colour") → S5.21.

#### ADR-052 addendum 1 — the user owns ENZI-ERP-V1 (2026-12-13)
The user said the repo is theirs ("built by me so you can if you want"), so its code, rules and data may be reused. Because the stacks differ (NestJS/Postgres/Drizzle vs our Next.js static export with a local repository port), we port pure business logic (calculations, tables, validation rules) with its tests into `packages/domain` where it fits, rewrite rather than copy framework code, and still confirm client-facing rules that differ from approved modules with the user.

#### ADR-049 addendum 1 — AQL 4.0 small-lot rows corrected (2026-12-13)
Cross-checked against the user's own ENZI-ERP-V1 `scqc.aql_table` (ISO 2859-1 Table 1 × Table II-A, arrows resolved). General level II, AQL 4.0: code letters A, B, C (lots 2–25) → n 3, Ac 0/Re 1; D, E (lots 26–90) → n 13, Ac 1/Re 2; F 20 2/3 … M 315 21/22; N, P, Q → 315 21/22. The earlier rows (A–D → n 5, 0/1) were wrong.

#### ADR-052 addendum 2 — till and invoice rules reviewed against ENZI-ERP-V1 (2026-12-13)
Kept as approved: no offline billing (answer 8.4), refunds as store credit only (9.6), our invoice number format `<state>-<series>-<FY>-<seq>` (16 characters, per GSTIN × FY × series; adviser confirms, 8.6). The user chose to keep typing a SKU code at the till allowed (scan or type + Enter), not ENZI-ERP-V1's scan-only rule.

The user approved Phase 5 Production and Quality ("Approve, continue") after publishing (gh-pages f4421d9, 2026-12-14). Phase 6 Finance planning starts next.

### ADR-053 — Money module shape (2026-12-14)
Books per company (SG, IN live; third country a draft book that refuses postings). Journals come from source documents through an idempotent posting runner (one source key per journal). Routes under `/money`. New actions: money.post, period.close, payment.prepare, bank.verify, adviser.confirm (finance, founder); period.reopen (founder); payment.approve (founder, finance). The auditor reads only.

### ADR-054 — Integer minor units at the ledger boundary (2026-12-14)
Journal amounts are safe-integer paise/cents in the book currency; AP/GRNI lines also keep the foreign amount. The rest of the repo keeps decimal rupees with round2. FX ported from ENZI-ERP-V1 fx.ts: round half away from zero, remainders spread by largest remainder; the rate is the latest on or before the date, direct or inverse, no cross rates.

### ADR-055 — Posting rules and starter chart (2026-12-14)
Fixed starter chart, same codes in both books; posting rules per docs/plan.md "Phase 6 — Finance" (receipt → inventory/GRNI; invoice → GRNI/GST/PPV vs AP; debit note; payment with realised FX; landed cost by payer book; POS/web sales, advances, credit notes, store credit, points; till close and deposits; settlements; COGS and returns; close-out capitalisation; SG→IN customs transfer). Changes go through a new ADR.

### ADR-056 — Immutability and retention (2026-12-14)
Posted journals cannot be edited or deleted; corrections are reversals dated in an open period. Export per company × FY (lines and monthly summary) for 8 years (answer 11.7). Demo reset is the only clear.

### ADR-057 — Periods (2026-12-14)
Monthly per book, FY April–March in both books (SG to confirm). Close blockers (ported from ENZI-ERP-V1 closeBlockers): earlier period open, period not ended, unposted events, draft journals, posting exceptions, unconfirmed placeholder journals. Reopen founder only, with a reason, only while no later period is closed. Posting into a closed period is refused; late source events become exceptions.

### ADR-058 — Payables and payment runs (2026-12-14)
AP sits in the PO company's book (demo default: SG pays SG POs, IN pays INR POs — answer 1.9 says SG pays suppliers; to confirm). Due dates from the invoice. Acknowledged debit notes are open credits netted in runs. Maker ≠ approver; bank list CSV generated once, never executed (answer 1.10). An invoice becomes paid only through a run (Buying "Mark paid" removed). FX realised at the payment-date rate. A changed bank detail needs a second person's verification before payment (BR-E1-06).

### ADR-059 — Landed cost and stock valuation (2026-12-14)
Per receipt: freight by line weight; insurance, duty and other by value; import IGST kept out of cost (placeholder). Moving average cost per company × SKU; seed stock with no cost-in uses Style.cost flagged "standard". Standard vs actual per style. Posted COGS is never restated (true-up is P2).

### ADR-060 — Intercompany SG → IN (2026-12-14)
The customs owner change co-sg → co-in is the title transfer (answer 1.3). Transfer price = SG average cost × (1 + 10 % placeholder markup) in SGD, converted at SGD→INR. Journals are flagged until finance/founder records the adviser confirmation (answers 1.5, 1.7; BR-E1-10).

### ADR-061 — Store money and liabilities (2026-12-14)
Web payments are customer advances until the tax invoice. Till close posts cash in transit and over/short; the float stays in the till; deposits are a Money action. Gateway settlement is a provider-neutral demo CSV matched by gateway ref or till session; unmatched rows become exceptions. Store credit and points (₹1/point, expense approach) are GL liabilities reconciled to the subledgers; breakage is P2.

#### ADR-058 addendum 1 — Singapore pays all suppliers (user, 2026-12-14)
The user confirmed answer 1.9: ENZI Singapore pays every supplier, including Indian suppliers on INR purchase orders of ENZI India. So:
- Supplier payables (2000) and payment runs live only in the SG book. Bank lists can be in the supplier's currency (INR, USD, EUR…); SG books the payment in SGD at the payment-date rate and realises FX in SG.
- For an IN purchase order, the receipt and GRNI stay in the IN book. When the supplier invoice is approved: IN posts Dr 2100 GRNI (+ 1400 GST input, 5100 PPV) / Cr 2500 IC payable to SG; SG posts Dr 1250 IC receivable from IN / Cr 2000 AP (foreign amount kept, INR). Debit notes on IN purchase orders mirror this.
- SG POs are unchanged (AP in SG). Intercompany balances 1250/2500 are shown on the Intercompany screen; settling them is out of scope for the demo.

#### ADR-059 addendum 1 — insurance by weight (2026-12-14)
Following the user's own ENZI-ERP-V1 rule RULE-B4-25 (design note fn8-fn9), insurance is spread by line weight like freight; duty and other charges by value; import IGST never enters cost. Replaces demo default 14 ("insurance by value").

#### ADR-057 addendum 1 — ledger go-live and opening history (2026-12-14)
Each book's ledger starts at the start of its earliest open period (2026-11-01 in the demo). Source events dated before that are opening history: the posting runner neither posts them nor lists them as exceptions, and the Money overview shows their count. Events on or after go-live that fall in a closed period are still exceptions. Customs-transfer source keys include the SKU so several SKUs under one receipt each post.
Refinement (2026-12-14): a book's go-live is the earlier of the start of its earliest open period and the start of the period holding its earliest posted journal, so closing a period after posting never hides late events in it (they become exceptions). Journals posted in one run are numbered by date, then source key.

### ADR-062 — Stock master top-up phase (2026-12-15)
Context: the user shared a competitor slide and said its inventory and warehouse features should be present. A gap check found
ageing buckets, item sets, bin/rack WMS, full or bin-level counts and on-hand/ageing reports already built; bulk import, hierarchy,
user-defined fields, batch/serial/expiry, GS1, bulk HSN-GST, bundles, inventory turns and item images missing or partial.
Decision: add Phase 6c (S6C.1–S6C.11, docs/plan.md) after Finance is approved and before HR. No new dependency: import and export
use CSV (Excel opens and saves it); EAN-13 and GS1-128 are drawn as SVG by our own encoder; images are resized in the browser and
size-capped in local storage. Batch/serial tracking answers the open "piece-level serials" question (plan Q 6.4) with "per style,
optional". Consequences: Style grows (hierarchy, ≥40 fields, tracking mode, image); the stock ledger's optional lotId becomes a real
lot master; Phase 7 moves back by one phase.

### ADR-063 — Production top-up phase (2026-12-15)
Context: the user shared a competitor production slide. A gap check found landed cost and the Phase 5 job-work PO flow built;
BOM flat, stages fixed, one CMT rate, manual issue only, cost sheet without markup-to-MRP; multi-level BOM, routes and alternates,
jobber rate cards, jobber bills, backflush, WIP valuation, sample-run costing, stuck WIP clearance and item conversion missing.
Decision: add Phase 6d (S6D.1–S6D.10, docs/plan.md) after Phase 6c and before HR. Jobbers stay suppliers with a job-work flag (no
second party master). WIP valuation needs a WIP account; adding it to the frozen STARTER_CHART will be an addendum to ADR-055 when
S6D.6 starts. No new dependency. Consequences: Phase 7 HR moves back one more phase; production orders gain a route and MTO/MTS flag.

### ADR-064 — Web unit tests run on India time (2026-12-15)
Context: CI has been red on every code commit since Phase 5. The web tests that pin a clock near midnight assume the device is in
India (the app shows dates in the device's local day), and local runs set TZ=Asia/Kolkata by hand, but the CI runner is on UTC.
Decision: apps/web/vitest.config.ts sets process.env.TZ = "Asia/Kolkata" for every run. The frozen CI workflow is not edited
(R7). No new dependency. Consequences: CI and local runs agree. The app still uses the device's local day, so behaviour for a user
outside India (for example in Singapore) is untested; revisit if Singapore staff use the app.

#### ADR-064 addendum 1 — web test time limit (2026-12-15)
With the time zone fixed, CI's only failure was a stock adjustment screen test timing out at 5,043 ms under full-run load (it
passes alone). apps/web/vitest.config.ts sets testTimeout to 15 s. This closes the "5 s default" follow-up in todo.md.

#### Approval — Phase 6 Finance (2026-12-15)
The user approved Phase 6 Finance ("Approve, continue") after publishing (gh-pages 3659ab5, main d5092e6). Phase 6c Stock master
top-up (ADR-062) starts next, after research.

### ADR-065 — Work follows the BMAD method on top of R1 roles (2026-12-17)
Context: the user asked that work follow BMAD (github.com/bmad-code-org/bmad-method, v7, MIT): Clarify → Plan → Build and verify →
Learn and adjust, with the ticket as the spec. Decision: BMAD artifacts live as markdown in `docs/bmad/` (initiative with brief and
epics; UX flows; per-epic stories written at epic inception). Roles map onto R1: analyst/PM/architect/product-owner work = Opus
(orchestrator or lean-planner); UX design and big forks = one Fable session; developer = Sonnet; test architect = Opus test writer;
runs = Haiku. The BMAD installer and plugins are not installed (R9) — only the method is followed. YAGNI unchanged.
Consequences: an epic retrospective is added after each founder approval; todo.md, ADRs and hand-off stay the source of truth.

### ADR-066 — Back-office initiative replaces Phases 6c and 6d (2026-12-17)
Context: the Ginesys demo videos, procurement research and the Bigcapital study produced one capability matrix (133 rows, 28 missing)
and target flows (`docs/bmad/initiative-back-office.md`, `docs/bmad/ux-flows.md`). Decision: the planned Phases 6c (ADR-062) and 6d
(ADR-063) are superseded by the initiative's epics E1–E28 in four threads, built in the order "founder's test thread first"
(order → stock → buy → make → deliver). Production follows the stage-board design: stage job order, issue and receipt are created by
the system as children of one production order; no route-group, sub-assembly or "previous process" masters; the route is a stage list
on the style. Ten design principles apply to every epic (one record carries data once; actions on the record; suggest then confirm;
exceptions only; confirm is posting; lists open on open work; plain words; every automatic step explains itself, writes history and
can be undone; one page shows the chain). B2B and channel epics wait for the founder. Phase 7 HR moves behind the initiative.
Consequences: ADR-062/063 sub-task ids map into epics (S6C.* → E1–E7, E22; S6D.* → E7, E16, E18, E19). Each epic's stories are written
at its inception; new ADRs follow for the frozen chart (E8), named attributes (E1) and the automation policy.

#### ADR-066 addendum 1 — founder answers (2026-12-17)
B2B / wholesale is in scope (E25 delivery to B2B customers, E26 receivables). Channels are ENZI's own website and own stores only:
no franchise, no marketplaces (E27 dropped). Export stays CSV plus browser "Save as PDF" (no new library). One production stage of
one order may be split across several jobbers, each with its own quantity (E18). Other open questions get labelled demo defaults at
each epic's inception.

### ADR-067 — Product hierarchy and named attributes (E1, 2026-12-17)
Decision (from the E1 inception, docs/bmad/epics/e1-product-hierarchy.md §5): three levels Division > Section > Department, no Article
level (a style is the article, the SKU the item). Named fields replace Ginesys's numbered Category 1–6 slots: a catalogue of 27
standard fields in named groups plus founder-defined fields (text/number/date/pick list) defined at a level and inherited below, for
the style or each SKU. The department carries HSN default, ITC eligibility, unit, size run, category and required fields; the section
carries gender; `category`/`gender` stay on the style as copies (lookbook, similar-in-stock, finance read them). New Style fields
(`departmentId`, `attributes`, `skuAttributes`) are optional in the schema — required by the form and the seed test — because a failing
saved row reseeds the store and 13 fixtures build Styles. Per-SKU values live on the style keyed by SKU id. Levels are retired, never
deleted, refused while active styles sit below. Setup lives at /stock/styles/setup (no nav change), permission `style.manage`.
Demo defaults D1–D11 in the epic file are labelled and changeable by the founder.

#### ADR-065 addendum 1 — live board in todo.md (2026-12-17)
User request: todo.md opens with a live board — agents working now (agent, model, role, task, worktree, status), a Kanban of the
current epic's stories (owner, stage, status) and the upcoming epics — so the founder can see from the markdown who is doing what.
The orchestrator updates it whenever an agent starts or finishes (agents in worktrees do not edit todo.md, so parallel writers
never conflict on it). Every row still ends with the R8 marker; the detailed phase lists below stay as the record.

#### Approval — E1 Product hierarchy (2026-12-17)
The founder approved E1 as published (gh-pages 838fcc5, main f1ca51b): "Approve, start E8".
Retrospective (BMAD Learn and adjust): 10 stories, 5 fix rounds, none needed a second round. Edge-test writers caught 5 real bugs and
1 gap before merge. Keep: run each story's module suite on top of latest main before merging (found a stale overview test); rule on
older "no edit controls" tests whenever a new permitted action is added; Haiku runs strictly one heavy job at a time. Change for E8:
the inception planner lists existing tests that a schema change will break (spec-change list) up front, as E1 did — it saved rounds.

### ADR-068 — Editable chart of accounts and store P&L (E8, 2026-12-17; supersedes ADR-055's fixed chart)
Decision (from docs/bmad/epics/e8-chart-of-accounts.md §5): the chart becomes editable. The 37 starter accounts are locked system
accounts (code, type, sub-type fixed; never retired; may be renamed and put under a heading); posting rules keep using their codes
as the stable key, so no role-to-account remap is built (ENZI-ERP-V1 needs one because it exports to an external package; we own the
books — a remap would be a later ADR). 18 sub-types under the 5 types drive the statements (replaces hard-coded P&L codes). Founder
accounts: 4-digit code with the type's first digit; code/type/sub-type freeze once posted; retire, never delete; retire refused for
system accounts, headings with active children, and non-zero balances. One heading level; nothing posts to a heading. Cost centre =
optional store `locationId` on income/expense lines of store documents, checked against the location master (demo default for Q11:
per store; other lines "Not by store"). Store P&L = trial balance filtered by location through the same P&L function, so store
columns add up to the company P&L. Validation lists every bad line in one refusal. Chart-taking domain functions default to
STARTER_CHART; live callers pass the chart from data. Screen at /money/books/chart, permission `money.post`, no nav change.
Later system accounts (E19 WIP, E20 TDS) are appended to STARTER_CHART without schema change.

### Approval — E8 Editable chart of accounts and store P&L (2026-12-18)
Founder approved E8 as published (gh-pages 51ac41e, main 7a55fc7): "Approve, start E11".
Retrospective: 9 stories in 5 waves, 3 developers. Edge tests found 4 product bugs (retire message without currency symbol; bring
back under a retired heading; CSV negatives exported as text; store with no status not treated as active), each fixed in one round.
Spec-change lists missed 3 old tests (book detail 37→45 accounts; finance now sees "Edit chart"; a fixture used a non-existent
"retired" location status), ruled like E1. One story (E8.8) was started before the story it relied on (E8.4) merged and went red for
that reason only. Keep: inception file with waves and file ownership; one heavy run at a time. Change: list cross-story web wiring
as a hard dependency; ask the test writer to check money formats in every new sentence.

### ADR-069 — Suggested buys: one list, reorder levels per material, draft POs (E11, 2026-12-18)
Decision (from docs/bmad/epics/e11-suggested-buys.md §5): Buying › Suggested buys is one computed list, one line per material ×
delivery location, each with a `source` (reorder-level | order-shortage | bom-shortage — the last reserved for E17). Position =
ready + awaiting inspection + on the way + open PO remaining (drafts included) − waiting web-order pieces; strictly below min → buy up
to max; an order shortage without a level buys −position; rounded up to whole units (ENZI-ERP-V1 RULE-C3-06 adapted; no capacity,
safety, coverage-days or pack multiple). Reorder levels live per material and place in a new store `buying-reorder-levels`
(not the per-store SKU `stock-levels`); garments buy through their garment material (style + colour), sizes go in the reason.
Lines are not stored: ticking creates draft goods POs per supplier × place (reusing the quote-award shape); the draft counts as on
order so the line leaves the list; inputs and any override reason go into the PO notes and history; no PO schema change; approvals
run on Send as today. Defaults: preferred supplier → last PO supplier → none; price list → last PO rate → 0; supplier on hold
refused. `@enzi/ui` gains a hand-built Checkbox (no new dependency) and opt-in controlled DataTable row selection without
select-all; Replenishment moves to it. Permissions reuse `po.raise` and `stockLevels.manage`. Demo scope: Bhiwandi / co-in;
due today + 21 days; tax and tolerance 5 %.

### ADR-069 addendum 1 — E11 build rulings (2026-12-18)
- Seed (D7): no order-shortage line in the demo seed. Every seeded waiting web order has stock of that style + colour at Bhiwandi, and
  buying more of a colour with 56 on the shelf is right at colour level (splitting by size is E28). No garment material added
  (materials stay 42). Order-shortage is covered by tests with stored data.
- Choosing a supplier where none was suggested is not an override (no reason, no "Supplier changed" note). Changing a default is.
- Usage over 28 days nets out a consumption later undone by a reversal, but only when that consumption is inside the window.
- reorderLevelProblems refuses NaN or infinite min/max ("Enter numbers for the minimum and maximum."); the order-shortage sentence
  names orders sorted by number; quantities in sentences and notes use en-IN grouping.
- Kept as built: no fallback to an older PO when the latest PO's supplier is unknown; first-wins for duplicate levels; trigger is
  position strictly below min (ENZI-ERP-V1 uses <=; D4 stays a labelled demo default).
- Gate: domain 9,104 · ui 451 · web 11,974 in 6 chunks + config · lint · typecheck · e2e 176/176 · pages 2/2. Published gh-pages 9c108fc (main e5359f5).

### Approval — E11 Suggested buys (2026-12-18)
Founder approved E11 as published (gh-pages 9c108fc, main e5359f5): "Approve, start E16". Open questions D8 (approved requisitions in
the list) and D2/D3 (21-day lead time, 5 % tax and tolerance) stay demo defaults until the founder answers.
Retrospective: 8 stories in 4 waves, 3 developers. Edge tests found 6 product bugs (Infinity qty; notes without en-IN grouping; wrong
source and empty sentence on negative stock; size counts without grouping; a reversal of an out-of-window consumption made usage
negative; double save on the level dialog; plus a Checkbox type override), each fixed in one or two rounds. The seed AC asked for an
order-shortage line the seed could not produce (ruled D7). A session restart stopped two background runs; one runner wrote overlapping
logs. Keep: waves with file ownership; rulings sent to developer and test writer together. Change: check seed ACs against the real seed
during inception; one fresh log per runner command, no second copies; after a restart, read the logs and resume only the missing steps.

### ADR-070 — Multi-level BOM: semi-finished items, shrinkage, explode (E16, 2026-12-18)
A semi-finished item (collar, cuff, printed panel) is a new material kind `semi-finished` carrying its own materials list (`Material.bom`, same line schema as the tech pack); stock uses the ledger with skuId = material id (ADR-047); not a style; no sub-assembly or route master. Every BOM line gains optional `shrinkagePct` (0 default, ≥ 0, < 100); effective qty = qty × (1 + pct/100) (ENZI-ERP-V1 `waste_pct`), compounding down the levels. `explodeBom` walks recursively with a path-based cycle refusal and a cap of 6 levels (tech pack level = 1); colour lines apply at every level; returns raw leaves summed per material, per garment or for n pieces. The cost sheet, close-out consumption plan and the order's "Raw materials for this order" use the explode; with no shrinkage and no semi-finished lines output is unchanged. The BOM line schema moves to zod-only `production/bom.ts` (re-exported from tech-pack.ts). Semi-finished BOMs are live, not versioned; an approved tech pack stays frozen (ADR-046) at its own level only. Consumption stays at close-out (ADR-047), now over exploded raw materials; E18 may move semi-finished consumption to the stage that uses it. Substitutes (Q12) not built. Consequence: E17 reads explode × open order pieces.

### ADR-071 — Stage list on the style, copied onto the production order (E16, 2026-12-18; supersedes ADR-048's fixed stages)
ADR-048's fixed cut / stitch / finish / pack become a stage list: stage = `{name, mode: in-house | job-work, minutes?}`, lower-case unique names, 1–10 stages, "final" reserved. In-house = the order's own maker (factory on the job-work PO); job-work = another jobber (E18: issue, challan, bill); minutes stored and shown, not costed (E19). A style has a default list (absent = Standard, all in-house) and at most one named alternate; no route master. Creating a production order picks Standard or the alternate and copies it onto the order, frozen; orders without a list read as Standard. ADR-048's rules apply to the order's list: append-only reports; good + rejected ≤ in; first stage ≤ planned × (1 + PO tolerance); every other stage ≤ previous stage's good; late = past due and not done, same late reasons and notify. T&A: Standard keeps −21/−10/−7/−3 (final −2); other lists spread evenly from −21 to −3, all editable. Plan dates keyed by stage name plus `final`, `exFactory`. Messages are generated from the list, so Standard reads exactly as before. ADR-048's other parts unchanged (staff key factory reports, no cutting detail, sourcing-lead routing, penalty on the PO).

### ADR-072 — Make-to-order / make-to-stock on the production order (E16, 2026-12-18)
A production order carries `supply`: to-stock (default; legacy orders read as to-stock) or to-order. To-order must link a sales order with open pieces of the order's style and colour; until wholesale (E25) that is a web order (`ENZ-…`), stored as `salesOrderId` only — no reservation, no change to the web order. ADR-045 (one production order per job-work PO line) unchanged. Consequence: E25 widens the link to wholesale orders.

### ADR-073 Parallel tracks for the back-office initiative (2026-12-18)
- **Context:** the founder asked (voice, 2026-12-18) to work the modules that can run in parallel at the same time, each with its own Opus orchestrator, Sonnet developers, Opus test writers and Haiku test runners. Until now one epic was built at a time and the next started only after approval.
- **Decision:** four tracks per `docs/bmad/parallel-tracks.md`: P Production + Sales (this session, main checkout: E16 → E17 → E18 → E19 → E25 → E26 → E29), F Finance (E3 → E9 → E23 → E22 → E24 → E20), I Inventory (E2 → E4 → E5 → E6 → E7), B Procurement + Warehouse (E10 → E12 → E14 → E28 → E13 → E21). Cross-track waits: E20 after E10, E21 after E3. One heavy test run on the PC at a time through a `mkdir` lock at `G:\enzi-locks\heavy`; at most 2 developers per track. Tracks merge by rebasing on `origin/main` and pushing `HEAD:main`; boards and hand-offs per track in `docs/tracks/`; ADR numbers reserved per track (P 073–099, F 100–129, I 130–159, B 160–189). Only the main orchestrator publishes gh-pages; the founder approves each epic, in any order.
- **Supersedes:** the "next module only after approval" sequencing for this initiative (approval per epic still required before `[x]`).
- **Consequences:** more conflicts on shared pins (menu and seed counts, domain index, permissions), handled by the track that merges second; slower single runs because of the shared lock; the founder reviews several epics at once.

### ADR-074 Bigcapital code may be reused; the repo moves to AGPL-3.0 when it does (2026-12-18)
- **Context:** Bigcapital (bigcapitalhq/bigcapital, the open-source QuickBooks alternative) was studied for Finance under "study only" because it is AGPL-3.0 (census README, ADR-067). The founder said by voice on 2026-12-18: "you can go with the AGPL thing, take the code from it, or take the reference of it, and merge it inside the application".
- **Decision:** tracks may port Bigcapital code (not the Enterprise `EE` folders) into `packages/domain` or `apps/web`, adapted to our stack. The first commit that contains Bigcapital-derived code also adds `LICENSE` (AGPL-3.0 full text) and `NOTICE.md` naming Bigcapital, its licence and the files derived from it. Each derived file starts with a one-line header comment naming its Bigcapital source path. Reference-only use (rules, flows) needs none of this.
- **Consequences:** the whole ENZI back office becomes AGPL-3.0 once derived code lands: anyone who uses it over a network may request its source. The repo is already public. ENZI-ERP-V1 code (the founder's own, ADR-052 addendum 1) may be lifted directly too, preferring its plain TypeScript logic.

#### ADR-073 addendum 1 (2026-12-18): tracks run on other accounts and machines
The founder will run tracks F, I and B in Claude sessions on the cloud and on a team laptop, signed in with GitHub `buckleson` (a collaborator). The founder PC (`vjk7989`) stays the main agent: it verifies and merges. The instruction kit lives in `docs/tracks/` (README, 01–05, one file per track), with the agent cards and the pipeline skill copied into `.claude/` so any account gets the same roles. Tracks push `track/*` branches and open one PR per epic; they never push `main`. Communication is Markdown only: each track's board and hand-off on its branch, and its inbox on `main` (written by the main agent). This supersedes ADR-073's "push HEAD:main" and the per-track board path.

#### ADR-073 addendum 2 (2026-12-18): branch protection and CLAUDE.md
The founder asked to add any rules the parallel setup needs. `buckleson` was added as a collaborator with write access. `main` and `gh-pages` are now protected: changes need a pull request, force-push and deletion are refused, and admins (`vjk7989`, the main agent) can still push directly because `enforce_admins` is off. No required status checks were added, so CI stays as frozen by R7. CLAUDE.md R4 and R8 gained one line each pointing to the track kit.

#### ADR-073 addendum 3 (2026-12-18): tracks work in a buckleson fork
The founder wants track sessions to use only the `buckleson` account. Cloud sessions can push only to repos where the Claude GitHub App is installed, and it is installed on buckleson's account, not on vjk7989's. So the tracks work in the fork `buckleson/enzi-erp-backoffice` (created 2026-12-18): they push `track/*` branches there and open PRs into `vjk7989/enzi-erp-backoffice`; `upstream` = the product repo, read for `main` and the inboxes. The main agent reads boards from the fork and merges PRs as before. buckleson keeps its collaborator write access, but tracks don't use it, and `main` stays protected.

#### ADR-073 addendum 4 (2026-12-18): browser tracks dropped; all work in the main session
Claude Code in the browser could not push to this repo, so the founder dropped the external track sessions. From now on the main session (founder PC) does all the work. It finishes Production (E16 onward) and runs the Finance, Inventory and Procurement tracks itself, as local subagent waves inside this session. ADR-026 still applies: one heavy test run at a time, using the `G:\enzi-locks\heavy` lock. The kit in `docs/tracks/` and the fork `buckleson/enzi-erp-backoffice` stay in place, unused, in case external sessions come back.

## ADR-100 GSTINs are an editable store; one per state per company — 2026-12-18 — Accepted (E3; founder approval of the epic pending)
- GST registrations move from the code constant to the localStorage store `enzi:v1:gst-registrations`, seeded from `gst-registrations.json`.
- `GST_REGISTRATIONS` stays as the seed and as the default argument of `registrationFor` and `nextNumber`. Web code reads the store.
- Only the India company holds GSTINs, one per state. ENZI Singapore holds a UEN.
- Company and GSTIN editing reuse `money.post`; there is no new permission.
- The number of a GSTIN that a tax document carries is frozen. A GSTIN never moves to another state and is never deleted.

## ADR-101 GSTN check digit on new or changed GSTINs; demo GSTINs exempt — 2026-12-18 — Accepted (E3; founder approval of the epic pending)
- `GstRegistrationSchema` refines with the GSTN mod-36 check digit unless `demo` is true. `demo` becomes an optional boolean.
- The four demo GSTINs (`27AAEZD1234A1Z5`, `07…Z6`, `29…Z3`, `36…Z8`) fail the check digit. They stay unchanged as invoice-series keys used across tests, and keep `demo: true`.
- Changing a demo GSTIN's number drops the exemption.
- Supplier GSTINs are unchanged (format only).

## ADR-102 A site's GSTIN is derived from its state; sites gain state and PIN — 2026-12-18 — Accepted (E3; founder approval of the epic pending)
- India stores, warehouses and offices carry `state` and `pin`. Their GSTIN is the company's GSTIN for that state; `locationIds` is derived, not stored.
- State and country are fixed once a state is saved (demo default).
- The locations store goes to v3, so saved rows without a state cannot break the till.
- Mills and factories belong to suppliers and need no GSTIN.

## ADR-103 The GST account map is derived and read-only — 2026-12-18 — Accepted (E3; founder approval of the epic pending)
- Output 2200/2210/2220, input 1400 and import IGST 1410, from the system codes of the starter chart (ADR-066 to ADR-068). Shown with live names, never picked or stored. Posting rules are unchanged.
- Input GST per head (CGST/SGST/IGST input accounts) is deferred to E22.

## ADR-104 The state table has the 36 current GST state codes; Telangana stays TG — 2026-12-18 — Accepted (E3; founder approval of the epic pending)
- Replaces the 8-state table. Abbreviations follow V1's `india-gst.ts` (ISO 3166-2:IN), except 36 = `TG`, because stored data and tests use `TG`.
- Codes 25, 28, 97 and 99 are refused.

## ADR-075 The back office is a simple admin console; keep scope and tests lean — 2026-12-18 — Accepted
The founder (2026-12-18): "this is just a simple ERP… a dashboard with some CRUD operations or an admin console… don't make it too complicated."
**Why:** plans and tests kept growing beyond the screens the founder needs. E3 was sized S in the initiative but was planned at 14 points, and test writers wrote thousands of brute-force cases.
**Rules from now on:**
- Each epic delivers list / form / detail screens first.
- A domain rule is added only when it protects money, stock or tax correctness, or when the founder asked for it. Optional locks, freezes and extra validations are cut.
- Plans prefer fewer, larger-grained stories. The planner states the initiative size, and must justify any plan above it.
- Edge tests: about 10–20 focused cases per story, aimed at the AC and the money/stock/tax rules. No brute-force or random sweeps.
- E2E: one spec per epic (the happy path plus the key refusals).
Applied at once to the rest of E16 and E3 (see the note at the top of the E3 epic doc). CLAUDE.md R3 gains one line.
Addendum 1 (2026-12-18), speed: the founder expects screens in hours, not days. The bottleneck is the whole-suite test run: about 11,800 web tests at one worker take about an hour on this PC. From now on, each story runs only the folders it touches, plus lint and typecheck. The whole suite (all 6 chunks plus e2e) runs once per epic, before publishing, or for a story that changes seeds, shared domain code or the menu.
Addendum 2 (2026-12-18): the touched-folder run must run on the rebased branch, right before the merge. I merged E16.9 and E16.11 after rebasing them onto a main that already had the E16.6 seed, but without re-running their folders. That left one red test and one lint error on main. Fixed in e16-fix-seed-clash.

## ADR-130 HSN codes are a master with dated GST rate rules — 2026-12-18 — Accepted (founder approval of the epic pending)
- New store `enzi:v1:hsn-codes`. Each code has a description and a list of `{from, rule}`.
- A rule is flat or a price band. The slabs are 0/5/18/40 (demo).
- The seed reproduces today's hard-coded rule, so issued documents and tests do not change.
- `splitGst` keeps that rule as its default argument (the E3 pattern).
- Rates are demo values until the tax adviser confirms them.

## ADR-131 Rates are never back-dated; issued documents keep their rate — 2026-12-18 — Accepted (founder approval of the epic pending)
- A rate change starts tomorrow at the earliest. A change on the same date that has not started replaces the earlier one.
- Entries already in force are never changed.
- Invoices use the rule in force on their date.
- Credit notes copy the HSN and rate of the original invoice line.
- Source: V1 RULE-A1-33 ("an answer already given never changes").

## ADR-132 Moving styles to another HSN code takes effect at once — 2026-12-18 — Accepted (founder approval of the epic pending)
- The effective date of the bulk update lives on the HSN rate, not on the style. Styles carry no scheduled HSN.
- The move covers styles and department defaults, but never materials.

## ADR-133 One ITC list; materials carry ITC eligibility — 2026-12-18 — Accepted (founder approval of the epic pending)
- `ITC_ELIGIBILITY`/`ITC_LABELS` live in `product/hsn.ts`. Departments (E1) and materials (optional) use them.
- Nothing posts from ITC until input GST is built (E13/E22).

## ADR-134 The tax master is edited with `money.post` and lives at `/stock/styles/tax` — 2026-12-18 — Accepted (founder approval of the epic pending)
- It adds no permission and no nav entry. It is reached from the Styles list.
- An HSN must be in the master before a style, department or material can save it, or a sale can tax it.

## ADR-160 New suppliers wait for the founder's approval; the KYC checklist is derived — 2026-12-18 — Accepted (founder approval of the epic pending)
- Suppliers created after E10 carry `onboarding: "pending"`. A supplier without the field is approved, so existing suppliers are unaffected.
- The checklist is computed from fields the supplier already has: GSTIN, PAN, MSME status (India), bank, second-person bank verification, and a contact. There are no document uploads.
- The founder approves (new permission `supplier.approve`). Approval removes the marker, and the activity log is the record.
- A pending supplier is refused by the PO form and by suggested buys, the same places as the hold. Payment runs are unchanged.
- Editing an approved supplier does not reset approval (ADR-075).

## ADR-161 MSME status and the statutory pay-by limit on supplier invoices (demo default until the adviser confirms) — 2026-12-18 — Accepted (founder approval of the epic pending)
- Indian suppliers get `msme` (micro, small, medium or no) and a Udyam number.
- For micro and small suppliers, an invoice due date may not pass acceptance + 45 days, or + 15 days when the terms state no "Net N" (MSMED s.15).
- Acceptance = the latest posted receipt date of the order. Medium is recorded with no limit (MSMED s.2(n)).
- Only invoices saved from now on are checked. There is no MSME-1 list and no attention item yet.
- The suppliers store goes to v2 to seed the MSME values.

## ADR-162 Supplier scorecard: RULE-B1-34 measures and a display-only standing — 2026-12-18 — Accepted (founder approval of the epic pending)
- On time in full reuses `onTimePct`.
- QC pass rate comes from receipt-line QC quantities, excluding awaiting.
- Claims = return-note value ÷ order value.
- Lead-time variance = the average of last receipt − due over fully received lines.
- Standing New (< 3 orders) / Watch (< 80 % on time, < 90 % QC, > 5 % claims) / Good. These are demo thresholds.
- The standing never blocks or warns on a PO. Blocking stays the manual hold. The factory scorecard (ADR-051) is unchanged.

## ADR-163 Lead time lives on the price-list row and drives suggested-buy due dates — 2026-12-18 — Accepted (founder approval of the epic pending)
- `PriceListEntry.leadDays` (1-365, optional).
- `draftPos` uses the matched row's lead days, falling back to 21 (supersedes ADR-069's fixed "due today + 21 days" for rows that have it).
- `minQty` stays a price break, not an MOQ. Late POs (RULE-B1-21) were already built, so nothing is added.

## Approval 2026-12-19 — E16, E3, E2 and E10 approved by the founder
The founder approved all four epics with every demo default kept: E16 (stage lists, multi-level BOM; ADRs of E16), E3 (ADR-100 to ADR-104), E2 (ADR-130 to ADR-134) and E10 (ADR-160 to ADR-163). Those ADRs move from "Accepted (founder approval of the epic pending)" to accepted and approved. Retrospectives are in each epic doc.

## ADR-073 addendum 5 — Up to 10 agents; two local track sessions (2026-12-19, founder request)
- The founder asked for up to 10 agents working in parallel, and for 2 more sessions with tasks that don't interfere, merged by this session.
- Agent cap: 10 at once across the main session and its track sessions. Supersedes the "3-5 developers" line of CLAUDE.md R1.
- Machine limit unchanged: 16 logical CPUs, 15.4 GB RAM. Whole suite, build and e2e run one at a time under `/g/enzi-locks/heavy`. Folder test runs take one of three light slots: `until mkdir /g/enzi-locks/light-N` for N in 1..3, then `rmdir` when done.
- Split:
  - The main session does Thread A (E17 + E18) and track F (E9).
  - The local session "track-i" does E4.
  - The local session "track-b" does E12.
  Each track session keeps up to 3 agents.
- Track sessions:
  - Each track session works in its own worktrees, made with Worktrunk (`wt switch --create`), one per story.
  - It merges green stories into its local integration branch (`track/i-e4`, `track/b-e12`).
  - It never touches `main` and never pushes or publishes.
  - The main session verifies each integration branch (rebase on main, touched folders, epic gate), merges it into main, publishes Pages and asks for founder approval.
- File ownership: tracks don't share files. A cross-track file is reported to the main session first.

## ADR-164 Open-to-buy is one rupee budget per season × department, set by the founder — 2026-12-19 — Accepted (founder approval of the epic pending)
- New store `enzi:v1:budgets`.
- The value is before GST and there are no units.
- Editing uses `approvals.manage` (no new permission). Everyone in Buying reads.
- One budget per season and department. Edits change the amount only. There is no delete.

## ADR-165 Commitment is derived live from POs; the PO names its budget — 2026-12-19 — Accepted (founder approval of the epic pending)
- The PO gains an optional `budgetId`, picked by the buyer, because material lines have no department. It is fixed once the order leaves draft.
- Counted: every status but draft and cancelled, at R1 value (before GST, with charges, net of cancelled quantity, in rupees at the order's rate).
- Nothing is stored as a running total.
- `purchase-orders` stays v2. Seed tags are added without a bump.

## ADR-166 Over budget sends the order to the founder; no hard block — 2026-12-19 — Accepted (founder approval of the epic pending)
- On Send of a draft, and on a grown amendment of a sent order, an over-budget order gets the founder as a level (appended, or replacing the third), with the reason in its history.
- Inside the budget nothing changes. The approval rules still decide on the total including tax.

## ADR-167 Approval delegation by dated hand-over, inside the approval engine — 2026-12-19 — Accepted (founder approval of the epic pending)
- New store `enzi:v1:approval-delegations`. The founder (`approvals.manage`) hands one person's approvals to another for inclusive local dates.
- The delegate acts for the delegator's role on every approval document. The level records "{delegate} for {delegator}" and the delegate's id.
- Guards: a delegate cannot approve what they sent, and one person decides at most one level of a round.

## ADR-168 Phone approval is a handheld screen at `/m/approvals` — 2026-12-19 — Accepted (founder approval of the epic pending)
- It lists the POs and work orders this person may decide (own role or delegation), with Approve / Reject and the budget sentence.
- Return for changes and templates stay on the console. There are no push notifications. The home tile shows for `po.approve` holders and active delegates.

## ADR-105 Opening balances are one journal per book on the go-live day — 2026-12-19 — Accepted (founder approval of the epic pending)
- Asset, liability and equity accounts only. The entry must balance, with no suspense or opening-balance-equity account (Bigcapital uses one; we refuse instead).
- Source `opening-balance`. Once per book while that journal is not reversed; reversing it lets finance enter them again.
- Dated `goLiveOf` (ADR-057 addendum 1). Permission `money.post`. Screen `/money/books/opening`.
- Supplier and customer open items wait for E13 and E26.

## ADR-106 Stock adjustments and count corrections post to 5300 Stock shrinkage — 2026-12-19 — Accepted (founder approval of the epic pending)
- 5300, expense, `cost-of-sales`, appended to `STARTER_CHART` (38 system accounts).
- The runner reads `adjustment` and `count-correction` movements, valued at the average cost on the movement date (`cogs`), netted per document and owner:
  - a loss: Dr 5300 / Cr 1300;
  - a gain: Dr 1300 / Cr 5300;
  - zero: nothing.
- The store is tagged on the 5300 line at a store.
- Source: V1 RULE-E1-38 (one journal per source, once) and the Bigcapital adjustment GL.

## ADR-107 Month close is a checklist page; opening balances are a close item — 2026-12-19 — Accepted (founder approval of the epic pending)
- `/money/periods/view` shows every check as a Done / To do row (V1 RULE-E1-48; Ginesys's three close screens become one page).
- The close dialog is removed. The blocker sentences are unchanged.
- New item: "Opening balances are posted" (book level). It is an optional fact, so `closeBlockers` is unchanged for old callers.

## ADR-108 E9 adds no permission, nav entry, store or dependency — 2026-12-19 — Accepted (founder approval of the epic pending)
- It reuses `money.post` and `period.close`.
- `RecordKind` gains `adjustments`, `counts` and `periods`.
- No stock-module file changes. Stock reaches the books only through the posting runner.

## ADR-135 E4 covers fabric rolls only; serial numbers and expiry are N/R for athleisure — 2026-12-19 — Accepted (founder approval of the epic pending)
- Apparel and fabric have no shelf life, and one barcode per SKU is enough, so S6C.5's serial, expiry, FEFO and expiry-report parts are not built.
- Garment production batches and batch-to-roll genealogy (V1 BR-B3-08) are not built. The trace is roll ↔ work order.
- Gap matrix: P13 and P8 (expiry) become N/R; X14 becomes HAVE.
- The founder confirms (FQ1-FQ3).

## ADR-136 A fabric roll is a ledger lot; its facts live on the receipt line — 2026-12-19 — Accepted (founder approval of the epic pending)
- Roll code = `<receipt number>-<nn>`, used as the movement `lotId`.
- Quantity, dye lot and shade live on `ReceiptLine.rolls`.
- No roll store, no ledger schema change, no new stock state.
- Rolls are optional; a fabric line without rolls posts ready stock as before.

## ADR-137 Roll-tracked fabric waits for inspection; only passed rolls can leave (BR-B3-03) — 2026-12-19 — Accepted (founder approval of the epic pending)
- Rolls post `awaiting-inspection`.
- QC passes, holds or rejects a whole roll with `stock.release`, using the existing release targets.
- The issue offers and accepts only `ready` rolls.
- This fixes the V1 review's note: fabric used to post straight to ready.

## ADR-138 Issue by roll; the roll's identity ends at the factory; mixed shades are shown, not blocked — 2026-12-19 — Accepted (founder approval of the epic pending)
- The out-leg carries the roll's `lotId`. The in-leg at the factory has none, so close-out consumption and factory balances do not change.
- The issue record keeps the roll code.
- A partial roll is allowed. The 5% over-issue rule covers roll and loose quantities together.
- Mixed shades produce a note, not a refusal (FQ6).

## ADR-139 Fabric rolls page under Stock; garment inspection stays garments-only — 2026-12-19 — Accepted (founder approval of the epic pending)
- `/stock/rolls` (list with ticks for bulk QC) and `/stock/rolls/view` (detail and trace).
- A nav entry after Inspection. No new permission.
- The garment inspection queue and its warehouse task leave out material stock. Rolls get their own task.

## ADR-073 addendum 6 — Shared files between E4, E9 and E12 (2026-12-19)
Three files are planned by more than one running epic, each in a different region:
- `packages/domain/src/procurement/purchase-order.ts`: E4 at the material issue line, E12 at the PO schema and the send/amend code.
- `apps/web/src/modules/buying/purchase-orders/po-detail.tsx`: E4.4 at the issue confirm, E12.3 at send, approval and the detail panel.
- `apps/web/src/shell/nav.ts`: E4.3 at Stock, E12.5 at Buying.
- `apps/web/src/shell/links.ts` `RecordKind`: E9 adds adjustments, counts and periods; E12 adds budgets.
Rule:
- Each track edits only its own region, with additive changes and no reformatting or reordering of other code.
- The main session merges the tracks one at a time and resolves the small conflicts (for example the `RecordKind` union).
- A track that merges second is rebased on main, and its touched folders are re-run before the merge.
- Inside the main session, E9 and E18 share the chart (E9.1 adds 5300, E18.2 adds 1330) and `money/posting.ts` (E9.1, E18.5). E18.2 starts after E9.1 is merged and counts 38 → 39 system accounts and 46 → 47 seeded. E18.5 rebases on E9.1's posting runner.

## ADR-076 BOM shortage feeds Suggested buys — 2026-12-19 — Accepted (founder approval of the epic pending)
- Production need = explode of the pinned tech pack × planned pieces − already issued.
- Need counts only for open production orders (planned or in production, PO not cancelled, received or closed, fabric not bought by the factory) and only for materials on the job-work PO's components (what ENZI supplies).
- It sits at the PO's Deliver-to place.
- `suggestBuys` takes the needs as plain data, adds them to the same line (position subtracts them) and marks a line `bom-shortage` when waiting + need exceed supply.
- Lines are still computed, not stored.
- An order whose explode fails is named, not silently skipped.

## ADR-077 Job-work stages are sent and received as jobs on the production order — 2026-12-19 — Accepted (founder approval of the epic pending)
- A job-work stage is sent to one or more jobbers (Q14) as jobs on the order record (`jobs`), each with a challan number `JWC-`, pieces, rate and receipts.
- Jobbers are active INR suppliers of kind factory. There is no jobber kind and no rate-card master (the last rate pre-fills).
- Ready = previous good − in − out, and the first stage keeps the planned × tolerance cap.
- Receipts write stage reports through `addStageReport`, so ADR-071's caps, done and late rules hold.
- Closing a job short records the missing pieces as rejected, with a reason.
- Close-out is refused while pieces are out.
- WIP pieces stay outside the stock ledger (E19 values them).
- A semi-finished item bought ready-made is a job-work stage (E16 Q6).

## ADR-078 Job-work delivery challan — 2026-12-19 — Accepted (founder approval of the epic pending)
- Printed from the job.
- Principal = the PO company and its GSTIN for the Deliver-to state. Value = pieces × style cost.
- These are demo values until the tax adviser confirms them. E-way bill fields remain E21.

## ADR-079 Jobber bills post to a new Work-in-progress account — 2026-12-19 — Accepted (founder approval of the epic pending)
- A jobber bill is its own record (store `jobber-bills`), not a supplier invoice, because there is no PO or receipt to match.
- It bills good pieces × job rate, plus GST 5 % (demo).
- Recorded with `invoice.match` and approved with `invoice.decide`.
- Posted by "Post new events": IN Dr 1330 Work in progress / Dr 1400 / Cr 2500, and SG Dr 1250 / Cr 2000 (ADR-058 add. 1).
- 1330 joins the starter chart.
- Paying jobber bills in payment runs, with TDS 194C, is E20. E19 clears 1330 to finished goods.

## ADR-075 addendum 3 — Story checks with three sessions; fair queue for heavy jobs (2026-12-19)
- With three sessions building at once, the plain heavy-lock loop starved runs: one gate waited 45 minutes without ever getting the lock.
- Heavy jobs (whole suite, build, e2e) now take a FIFO ticket:
  - take: `source /g/enzi-heavy-take.sh <name>`
  - release: `source /g/enzi-heavy-release.sh`, always, even on failure
  The oldest ticket runs first. Tickets older than 4 hours are dropped.
- Addendum 1 changes. A story that changes a seed, shared domain code or the menu now runs:
  - the whole domain suite;
  - the web folders that import the changed module or seed (found with grep), under a light slot.
  The whole suite runs once per epic, at the epic gate.
- Light slots: `source /g/enzi-locks-take.sh`, then `rmdir /g/enzi-locks/light-$SLOT`, for that slot only.

## E4 approval (2026-12-19)
The founder approved E4 (fabric rolls) as built and merged at 895df575. Its epic gate passed on the rebased branch: the whole suite (domain 9,839 plus every web chunk), lint, typecheck, the build and 11/11 e2e.

The demo defaults FQ1-FQ8 stand as built:
- no serial numbers;
- no expiry dates;
- trace runs from roll to work order only;
- rolls are optional on a fabric receipt;
- each roll needs a quantity and a dye lot, while shade is optional;
- mixing shades warns but does not block;
- trims have no dye lots;
- a roll is passed, held or rejected whole.

## E6 plan approval (2026-12-19)
The founder approved the E6 plan (`docs/bmad/epics/e6-barcodes-labels-images.md`, 4a1d48af) with every demo default:
- FQ1: in-store barcode range `2000000`, not a paid GS1 India prefix.
- FQ2: no GS1-128 carton or roll labels.
- FQ3: one barcode per SKU, ours.
- FQ4: one picture per colour.
- FQ5: 480 px and 120 KB pictures; uploads up to 10 MB.
- FQ6: barcodes on sellable SKUs only.
- FQ7: the current A4 label sheet.
- FQ8: no new barcodes for discontinued styles.
- FQ9: a printed barcode is permanent.
- FQ10: no print log.

Track I builds E6 on `track/i-e6`. ADR-190 to ADR-193 move from draft to accepted when their stories merge.

## E12 approval (2026-12-19)
The founder approved E12 (open-to-buy budgets, approval delegation, phone approvals), merged at 4308fd49.

The epic gate passed:
- domain: 9,917 tests;
- every web chunk: the three files that crashed under memory pressure passed when re-run alone;
- lint and typecheck;
- e2e: 13 of 13.

The demo defaults FQ1-FQ8 stand as built:
- the founder sets budgets;
- budgets are in rupees before GST, with no unit budgets;
- an order over budget waits for the founder and is not blocked;
- a budget is optional on a purchase order;
- budgets form a season × department grid;
- a delegate may not decide two levels of one round;
- the phone covers purchase orders and work orders, with Approve and Reject only;
- Needs attention is unchanged.

Follow-up for later: budget percentages use `Math.round(x / amount × 100)`, which can show half a point low. This affects display only.

## E9 and E17/E18 approval (2026-12-19)

The founder approved E9 and E17/E18 as built. Both are on main at 1754fdc7 and published to gh-pages at 80ff27c0.

**E9: opening balances, shrinkage and month close.** ADR-105 to ADR-108 are accepted.
- An opening-balances page posts each book's opening balances.
- Stock adjustments and count corrections post to the new account 5300 Stock shrinkage.
- `closePeriod` refuses while a book has no opening journal (demo default D6).
- The month-close checklist page (`/money/periods/view`) replaces CloseDialog.

**E17/E18: production and job work.** ADR-076 to ADR-079 are accepted.
- Production needs feed Suggested buys.
- Each production order has a stage board. Stages can be sent to a jobber, received back, or closed short with a reason.
- A Job work page lists the jobs, with a printable challan.
- Jobber bills post to the new account 1330 Work in progress, after founder approval.

**Combined epic gate**, all green:
- domain 9,839;
- every web chunk (memory-crashed files passed when re-run alone);
- lint and typecheck;
- e2e 16/16.

**Follow-ups:**
- `standardOf` (`valuation.ts`) uses the INR standard cost. A shrinkage or COGS line for a style SKU with no SG cost event posts INR amounts into the SGD book. This was already the case before E9.
- The opening-balances DataTable pages at 25 rows, and 25 accounts exist today. A 26th asset or liability account would push inputs to page 2.
- Approving a jobber bill with a double click writes once, but the second click shows an "already approved" error toast.

## E19 plan approval (2026-12-19)

The founder approved the E19 plan (`docs/bmad/epics/e19-wip-cost-sheet.md`) with every demo default, FQ1 to FQ11:
- Material sent to a factory stays in 1310 at the factory place. The WIP page is a computed report. Only job work sits in 1330.
- At close-out all job work in 1330 goes to finished goods (1300 India, 1320 Singapore). There is no variance account.
- "Stuck" means idle for 30 days or more, typed on the page and not stored.
- Write-off is founder only, in one step, with a reason. Materials typed as "back to stock" return; the rest posts Dr 5300 / Cr 1310. Job work of a written-off order clears Dr 5300 / Cr 1330.
- The cost sheet suggests an MRP from overhead 10 %, landed 0 %, a 75 % margin before GST, rounded up to the next price ending in 99, with GST from the style's HSN rule. It never changes the style's MRP. Job work per garment is typed (default 0).
- Sample run actual vs plan is cut. A finished-goods cost that includes fabric and job work is a later story.
- The WIP page is for the Making roles.

ADR-200 to ADR-204 (epic doc §5) are accepted as their stories merge. Every new posting is a posting-runner source (runner-only rule, ADR-183 on track/b-e13).
## ADR-169 Services are materials of kind `service`; a service order is a PO of kind `service` confirmed as done — E14, 2026-12-19; demo default for Q4 — Accepted (founder approval of the epic pending)
- `MATERIAL_KINDS` gains `service`, and a material gains an optional expense account.
- `PO_KINDS` gains `service`. PO lines carry an optional `accountCode`, copied at save.
- "Confirm done" raises `receivedQty`. There are no receipts, no stock and no GRNI, and the invoice match becomes order vs done vs billed with no code change.
- No store version bumps. The existing approval rules apply.

## ADR-170 Service invoices post the billed value to the line's expense account — E14, 2026-12-19 — Accepted (founder approval of the epic pending)
- In `postSupplierInvoice`, a service order's lines debit their `accountCode`, allocated so that the debits equal A/P less input GST. There is no GRNI and no price variance.
- The IN/SG intercompany entries are as for goods. `money/posting.ts` does not change.

## ADR-171 A bill without a PO writes a Done service record and a matched invoice; above the approval limit it is refused — E14, 2026-12-19 — Accepted (founder approval of the epic pending)
- One form creates both, so approval, posting, payment runs, ageing and the MSME rules work unchanged.
- A bill that the PO approval rules would send for approval must be raised as a service order.

## ADR-172 Direct expenses post at save through `postJournals` — E14, 2026-12-19; demo default for Q4 — Accepted (founder approval of the epic pending)
- New store `money-expenses` v1, `money.post` only. Paid from the bank or a founder cash account, never tills or clearing accounts.
- Lines go to operating-expense accounts with input GST to 1400 (IN only), and an optional store tag feeds store P&L.
- No drafts, edits or deletes; correction is by journal reversal. Source type `expense` stays outside the posting runner.
- The entry point is Money › Payables. No nav or links change, following the E9.3 precedent.

## E14 approval (2026-12-20)

The founder approved E14 (services and expenses) as built, with every demo default FQ1 to FQ8 (`docs/bmad/epics/e14-*.md` §8). ADR-169 to ADR-172 are accepted.
- Services bought: design, shoots, courier. Rent and electricity are direct expenses.
- A service order for planned work; a bill without a PO for one-offs, refused above ₹2,00,000.
- Only finance and the founder record expenses, paid from the bank or a cash account, never the till.
- GST is claimed at the line's slab. Direct expenses are reached from Money › Payables. Singapore pays all service vendors.
- A direct expense dated in a closed month is refused and nothing is saved.
- The E12 budget percentage now multiplies before dividing (14.5 % shows 15 %).

Epic gate (2026-12-20, on main 9bbb7964 + E14): domain 10,041; every web chunk (4 load timeouts green when re-run alone); lint; typecheck; e2e 16/16. Merged to main at b335c44a.
## ADR-173 Sales rate leaves out sold-out days — E28, 2026-12-19; ENZI-ERP-V1 RULE-C3-03 — Accepted (founder approval of the epic pending)
- rate = units sold net of returns ÷ days in stock, over the 28 local days ending today. With no sale in that window, the 28 days ending at the latest sale are used.
- A day counts as in stock when the place had ready pieces at its start or sold that SKU that day.
- One function in `procurement/size-curve.ts` feeds the size curve and the store split.
- Replenishment's ranking and Suggested buys' "Used … in 28 days" stay raw counts.

## ADR-174 A garment buy is sized by a sales curve per style + colour, written into the PO notes — E28, 2026-12-19; demo defaults D1, D6 — Accepted (founder approval of the epic pending)
- The curve is the sum of ADR-173 rates per size across places. Sizes are split by largest remainder, so they add up to the buy.
- Suggested buys shows the split and passes it in the line's `why`, so `draftPos` writes it into the notes.
- No PO line sizes. `purchase-orders` stays v2, and `suggested-buy.ts` and `suggested-po.ts` do not change.

## ADR-175 Store split of a warehouse receipt is a Warehouse page that requests transfers — E28, 2026-12-19; demo defaults D3-D5, D7 — Accepted (founder approval of the epic pending)
- For a posted garment receipt at Bhiwandi, each SKU's pieces (at most received, at most ready to send less open requests) go to stores below their maximum, highest ADR-173 rate first.
- Requested and picked transfers count as already asked for.
- Ticked lines become one requested transfer per store through `transfersFromSuggestions`.
- No new store, no schema change, no movement. The page sits at `/warehouse/store-split`, linked from the Warehouse overview header, so the receipt screens, Replenishment and the nav are unchanged.

## E21 plan approval (2026-12-21)

The founder approved the E21 plan (`docs/bmad/epics/e21-gstin-transfer-ewaybill.md` on `track/b-e21`) with every demo default, FQ1 to FQ8:
- Stock sent between our own GSTINs leaves a tax invoice (stock transfer), not a delivery challan, valued at the style's standard cost, with IGST.
- Invoices of ₹50,000 or less (tax included) are made automatically at dispatch. Above that, the warehouse makes the invoice, generates the e-way bill by hand on the portal, and records the vehicle, distance and 12-digit number (transporter optional); dispatch is refused until then.
- One running number series per GSTIN (ST27-000001 …), not reset each financial year.
- No posting of output IGST or input credit; the tax adviser decides later.
- Warehouse roles only see the transfer invoices. Cancelling a picked transfer that has an invoice shows it as void.
- Same-GSTIN transfers do not change. No government API.

ADR-184 to ADR-186 are accepted as their stories merge. Cross-track files approved by main: `stock/transfers/transfer-detail.tsx` (additive; a refused dispatch leaves the transfer unchanged) and the new `packages/domain/src/warehouse/transfer-doc.ts`.

## E28 approval (2026-12-21)

The founder approved E28 (size curve and store split) as built, with every demo default FQ1 to FQ6. ADR-173 to ADR-175 are accepted.
- One size curve per style and colour from recent sales, leaving out sold-out days (no stock at the start of the day and no sale that day). A colour with no sales gets no split.
- Suggested buys writes the size split into the PO notes, not as separate PO lines.
- The store split page fills stores up to their maximum, fastest sellers first, by tick only (no quantity edit), and requests the transfers. Replenishment is unchanged.

Epic gate (2026-12-20, track/b-e28 rebased on main c8d00297): domain 10,250; web 13,342 with no failures; lint; typecheck; e2e 14/14. Merged to main at 399ffa2d.

## E19 approval (2026-12-21)

The founder approved E19 (WIP value, stuck-WIP clearance, cost sheet to MRP) as built, with every plan default FQ1 to FQ11. ADR-200 to ADR-204 are accepted.
- WIP is a computed report; material stays in 1310 at the factory place. Only job work sits in 1330 and clears at close-out to 1300 (co-in) or 1320 (co-sg), waiting for the exact jobber-bill journal key.
- A founder-only write-off posts Dr 5300 / Cr 1310 through the posting runner; a blank "Back to stock" is refused.
- The cost sheet suggests an MRP ending in 99.

Epic gate (2026-12-21, main 3171a966+): domain 10,250; web 13,360 in six chunks; lint; typecheck; e2e 20/20 (e19, e17-e18, making-production, making-tech-packs, money-posting, e9, e14).

## E30 plan approval (2026-12-21)

The founder approved the E30 page kit plan (`docs/bmad/epics/e30-page-kit.md`) with both defaults: old screens move to the kit only inside a story that already changes them (FQ1), and E30 runs now, before the remaining business epics (FQ2). The founder's aim: reusable components so builds are faster, cost fewer tokens and do not break the UI.

### ADR-210 New screens are built from the page kit and `@enzi/ui` (Proposed → Accepted when E30 merges)
A brief names the kit blocks to use and links `packages/ui/CATALOG.md`.

### ADR-211 No bulk rewrite of existing screens (Accepted)
Existing screens move to the kit only inside a story that already changes them.

### ADR-212 No raw table, button, input or select in module code (Proposed → Accepted with E30.5)
A lint rule enforces it for new and touched files; existing files are listed as exceptions until touched.
## ADR-184 A transfer between two own GSTINs carries a tax invoice at standard cost with IGST; no posting — E21, 2026-12-20; Q9 demo default (D1, D2) — Proposed (founder approval of the epic pending)
- When a transfer's from-site and to-site belong to different GSTINs (ADR-100 to ADR-102), the transfer carries a tax invoice. Same GSTIN: no document.
- Value = the style's standard cost × picked pieces. The GST % is the HSN rule in force on that date. The tax is always IGST, because one GSTIN per state means different GSTINs are in different states.
- Nothing is posted, so `posting.ts` is unchanged. The adviser decides on output/input IGST journals (FQ6).
- Plan: `docs/bmad/epics/e21-gstin-transfer-ewaybill.md`.

## ADR-185 Transfer tax invoices are their own store with a number series per GSTIN — E21, 2026-12-20; D4 — Proposed (founder approval of the epic pending)
- New store `transfer-docs` v1, no seed. One invoice per transfer: a frozen snapshot of lines, parties and totals. Only the e-way bill fields can be edited, and only while the transfer is picked.
- Numbers are `ST<state code>-000001` per supplying GSTIN, running on across financial years.
- `TransferSchema` and `transfers` v1 are unchanged. A cancelled transfer's invoice shows as void; this is derived, not stored.

## ADR-186 Dispatch makes the invoice up to ₹50,000; above that it needs the e-way bill details first; no government API — E21, 2026-12-20; D3, D5 — Proposed (founder approval of the epic pending)
- Both dispatch paths (transfer detail, batch "Dispatch all") call one `prepareDispatchDocs`.
- Up to ₹50,000 (tax included), a missing invoice is made at dispatch. Above that, the invoice must exist with a vehicle number, a distance and a 12-digit e-way bill number pasted back by hand, or dispatch is refused.
- Invoices are written before the stock moves. A later refusal leaves the invoice on a picked transfer, where it is reused.
## ADR-176 Invoice tolerance is the smaller of a percent and an amount per currency; quantity over-billing is never tolerated — E13, 2026-12-19; demo default for Q15 — Accepted (founder approval of the epic pending)
- `runMatch` marks a difference within the band "matched" with a recorded resolution. `matchInvoice` figures and posting are unchanged, so the tolerated difference still goes to 5100 price variance.
- A currency without a band must match exactly.

## ADR-177 Supplier document numbers are compared by `refKey` (case, spaces and `- / . _` ignored), against every status — E13, 2026-12-19; V1 RULE-E1-08 duplicate — Accepted (founder approval of the epic pending)
- One helper serves invoices, bills without a PO and supplier credit notes.
- Jobber bills keep their own check.

## ADR-178 The supplier's credit note is recorded on our DN/CNR at the exact amount; a CNR becomes a credit and posts only once credited — E13, 2026-12-19 — Accepted (founder approval of the epic pending)
- `ReturnNote.supplierCredit` is optional, and `returns` stays v1.
- The posting runner includes credited CNRs and posts on the credit note date (`posting.ts:190-193`).
- Manual "Mark as settled" is withdrawn for DNs and credited CNRs.

## ADR-179 A supplier advance is a debit on Trade payables, posted at save from Singapore — E13, 2026-12-19; demo default for Q10 — Accepted (founder approval of the epic pending)
- The % comes from the PO payment terms text, and the advance is due once the order is sent.
- Dr 2000 / Cr 1100 in the SG book. No new account and no chart change.
- Why the SG book for every supplier, Indian INR POs included: ADR-058 addendum 1 says Singapore pays every supplier, and Trade payables (2000) and payment runs live only in the SG book. An India-company invoice reaches SG 2000 through intercompany (`post-buying.ts`), so the advance it offsets sits there too. The SGD amount is converted at the paid-on rate.
- New store `money-supplier-advances` v1.

## ADR-180 Open supplier credits are acknowledged DNs, credited CNRs and open advances; runs take applied credits and same-PO advances automatically — E13, 2026-12-19; V1 RULE-E1-10 — Accepted (founder approval of the epic pending)
- `markPaidNow` books advances through `apBooked`.
- An advance larger than its PO's chosen invoices stays open.

## ADR-181 Applying a credit outside a run is a link; a full settlement posts only the FX difference; a refund posts Dr Bank / Cr Trade payables — E13, 2026-12-19; Bigcapital BC-5 — Accepted (founder approval of the epic pending)
- Credits apply whole.
- Source types `credit-settlement` and `vendor-refund` post through `postJournals`, outside the runner.

## ADR-182 The packing list lives on the arrival; a carton scan posts the receipt through `useReceiveGoods` — E13, 2026-12-19; demo default for Q6 — Accepted (founder approval of the epic pending)
- The list is pasted text, materials only. Garments are counted by size on the handheld, and rolls stay with E4.
- Receipt screens are not edited.

## ADR-183 E13 advances, credit settlements and refunds post only through the posting runner — E13, 2026-12-19 — Accepted (main session ruling; supersedes the "at save" parts of ADR-179 and ADR-181)
- `posting.ts` gains the sources `supplier-advance`, `credit-settlement` and `vendor-refund`, shaped like the jobber-bill loop, with `sourceHref` cases and an optional `data.advances` input.
- There is no `postJournals` call at save for these three. One path avoids double posting; source-key idempotency handles re-runs; a closed month gives the standard runner exception.
- E14 direct expenses keep posting at save: a closed-month date is refused with the posting sentence and nothing is saved.


## Founder approval of E6, E13 and E21 — 2026-12-21 — Accepted
- The founder approved all three built epics ("Approve all three").
- E6 (GS1 barcodes, labels, item images): its ADRs move from "founder approval pending" to accepted.
- E13 (payables controls): ADR-178 to ADR-183 are accepted, including FQ10 — "Mark as settled" stays retired for debit notes and credited returns; settlement is by a payment run, applying to an invoice, or a refund.
- E21 (transfer documents between own GSTINs, e-way bill fields): its ADRs are accepted.

## Founder approval of E30 Page kit — 2026-12-22 — Accepted
- The founder approved E30 as built ("Approve E30"). ADR-210, ADR-211 and ADR-212 are accepted.
- New screens use the kit (RecordGate/gateFor, ListScreen, useZodForm/FormScreen, SimpleTable) and `@enzi/ui`; briefs link `packages/ui/CATALOG.md`. The 43 exempt files migrate only when a story touches them.
- Follow-up fix e206b474: `field.tsx` and `data-table.tsx` are client components, so `next dev` renders the console.

## ADR-187 ENZI India deducts TDS when it approves an Indian supplier's or jobber's document; it posts to 2170 TDS payable in the IN book and Singapore pays the net — E20, 2026-12-22; Q9 demo default (D2, D3) — Proposed (founder approval of the epic pending)
- Singapore pays every supplier (ADR-058 add. 1), but Indian TDS needs an Indian deductor with a TAN. ENZI India, which buys and books the expense, deducts it at approval (the date of credit).
- The IN journal of the invoice or jobber bill credits 2170 TDS payable with the TDS and 2500 IC payable with the rest. SG's 1250 / 2000 carry the net, so the SG payment run pays only the net.
- Posted through the existing `supplier-invoice` and `jobber-bill` runner sources (ADR-183); `posting.ts` is unchanged. SG-company documents carry no TDS. This closes the TDS part of ADR-079.

## ADR-188 TDS is a frozen record on the invoice or jobber bill; sections, rates and thresholds are demo data; payables treat gross − TDS as owed — E20, 2026-12-22; D1, D4-D8 — Proposed (founder approval of the epic pending)
- `finance/tds.ts` holds the sections (194C, 194J technical/professional, 194Q) with rates, no-PAN rates, thresholds and the catch-up rule. The labels are data, so the Income-tax Act 2025 renaming is a one-row change.
- The TDS is worked out once at approval and stored on the document (`tds`, with `deductedOn`); it is never recomputed. No new store and no schema version bump; the quarterly TDS payable list is derived from the documents.
- `PayableInvoice.totalMinor` is gross − TDS, so payment runs, advances, credits and settlement need no change.

## ADR-189 Jobber bills are paid in payment runs like supplier invoices — E20, 2026-12-22 — Proposed (founder approval of the epic pending)
- An approved, posted jobber bill becomes a payable with `poId` empty, so no advance matches it. `JobberBill.status` gains `paid`. A bill not yet posted is refused at mark-paid.

## Founder approval of the E7, E20 and E22 plans — 2026-12-22 — Accepted
- The founder approved all three plans with every demo default ("Approve all three").
- E7 Bundles, conversion and split (track I, ADR-140 to ADR-143, FQ1-FQ11 defaults). Conversion extra cost clears 1330 through jobber bills (FQ6); the E19 WIP view shows it as its own source, not under a production order.
- E20 TDS (track B, ADR-187 to ADR-189, FQ1-FQ10 defaults). Main OKs the shared-file changes: account 2170 TDS payable in `finance/books.ts` and the seed (chart pins 39→40, 47→48), optional `tdsSection` on suppliers, the TDS split in `post-buying.ts`, gross/TDS fields in `payables.ts`, payment runs net of TDS with jobber bills, and a new `money/tds` route.
- E22 Reporting depth (main, ADR-213 to ADR-217, FQ1-FQ8 defaults).
- Shared-file order: E7 and E20 both add a `MOVEMENT_KINDS` entry; E20 and E22.5 both add to `money/payables/page.tsx`. Whoever merges second rebases and keeps both.

## ADR-217 addendum 1 — supplier refunds on the vendor statement — E22.5, 2026-12-22 — Accepted (main session ruling)
- A supplier refund (E13, source `vendor-refund`, Dr Bank / Cr Trade payables) is a credit row on the vendor statement, on the refund date, so a refunded debit note, credited return or advance nets to 0.
- Credits applied to an invoice add no row (the link posts nothing). Goods-return notes stay out (R6).
- Same-day order: invoices, notes, payments, refunds, then number.

## ADR-142 Convert and split are one conversion document with a new `conversion` movement kind; no type master — E7, 2026-12-22 — Accepted (plan approved 2026-12-22)
- One output = convert, 2-5 outputs = split; the kind is derived, so there is no conversion type master (gap matrix P14).
- It takes ready `co-in` stock out (unbinned first, then bins in code order) and puts the outputs in as ready, unbinned, in one ledger batch with `refType "conversion"`.
- Never edited or cancelled; a mistake is corrected by a conversion the other way. Permission `stock.adjust`.

## ADR-143 Conversion cost is the input's average plus extra cost, spread by MRP × qty, valued by Money — E7, 2026-12-22 — Accepted (plan approved 2026-12-22)
- Money values the input with `cogs` on the local day (style cost fallback), adds the extra cost and allocates the total over the outputs by MRP × qty with `allocateUnits`, exact to the paisa.
- The outputs become `transferIn` cost events (`finance/post-conversion.ts`), used by both cost-event builders (posting and stock value).
- Journal Dr 1300 total / Cr 1300 input value / Cr 1330 extra cost (FQ6). Money refuses a conversion whose input has no cost or whose output has no known MRP, and stock value leaves it out, so the books and stock value agree.
## ADR-140 A bundle is a virtual kit in its own store; stock = min of its children; never priced above MRP — E7, 2026-12-22 — Accepted (plan approved 2026-12-22)
- Store `enzi:v1:bundles` (v1, 2 rows seeded inline). A bundle names 2-10 different child SKUs, one of each, and holds no stock of its own; what it can sell at a store is the lowest ready `co-in` count of its children.
- Code `BND-…` (never equal to an `ENZ-` SKU code), scanned through the shared `findSkuByScan`. Price at or below the sum of the children's MRPs (Legal Metrology).
- The price is split over the children by MRP with `allocateUnits`, exact to the paisa (`product/bundle.ts` `bundleSplit`). Multi-packs of one SKU are not built (FQ1). Add or edit: `style.manage`.

## ADR-141 The till sells a bundle as child sale lines; one line per SKU per sale — E7, 2026-12-22 — Accepted (plan approved 2026-12-22)
- `planSale` expands each bundle × qty into one line per child with `bundleId`, its `bundleSplit` share as the price and its MRP as `listPrice`. No member price or offer applies to bundle lines; loose lines keep theirs.
- Ledger (`saleOut` per child), COGS, the tax invoice (one line per child with the child's HSN, so GST per child), credit notes and returns are unchanged and work per child.
- A sale may not hold one SKU twice (loose and in a bundle, or in two bundles), because returns price by SKU (`customer-return.ts:230`). A bundle with a not-yet-launched child is refused to non-members with the existing launch sentence.

### ADR-189 addendum 1 — E20.4, 2026-12-22 — Proposed
- A paid jobber bill keeps status `approved` and gains `paidIn` (the run number) instead of a new `paid` status, because the posting runner and the WIP clearance read only approved bills and neither may change in E20.

## Founder approval of built epics E7, E20 and E22 (2026-12-23)

- Status: accepted.
- The founder approved all three built epics as merged on main:
  - E7 Bundles, conversion and split (track I, merged at 952779fa).
  - E20 TDS on purchases and job work (track B, PR #5, merged at 12f06928), including build ruling B5 (TDS capped at the document base; a zero-owed payable stays out of payment runs).
  - E22 Reporting depth (main, last story 5d8234bd, gate fix 94a976ff).
- Follow-ups carried, not built: payment-run dialog labels a jobber bill "Invoice"; overdue jobber bills raise no attention item; sweep other DataTable screens for the page-reset-on-render issue; Money posting and Finance stock value count different import costs (customs transfers vs landed costs).

## Founder approval of the E5, E23 and E24 plans (2026-12-24)

- Status: accepted. The founder approved all three plans with every default answer (E5 FQ1-FQ7, E23 FQ1-FQ8, E24 FQ1-FQ8).
- ADR-218 to ADR-222 (E5, track I), ADR-223 to ADR-227 (E23, track B) and ADR-228 to ADR-232 (E24, main) are accepted as proposed in the epic documents. Each is written out here by the story that builds it.
- E24.9 (column matching) and separate saved views are not built.
- Still for the adviser, shown as demo rules until confirmed: revaluation rules (E24 FQ4) and whether Singapore to India transfers settle the intercompany balance (E23 FQ5).
- Merge order: E5.1 before E23.2; E24.7 before E23.11.

## ADR-222 Copy opens a filled form; nothing is saved until submit — E5.4, 2026-12-24 — Accepted (plan approved 2026-12-24)
- A copy action opens the new-record form filled from the source (`?copy=<id>`, handed to the form as a prop). Nothing is saved until submit, and the source is never changed.
- Prices are re-worked, not copied, and numbers, barcodes and payments are never copied. A style's own MRP, member price and cost are master data and do fill its copy (E5.4).
- The PO "Duplicate" keeps its current behaviour of saving a draft.
## ADR-228 Locks by module act on posting, not on document entry — E24.1, 2026-12-24 — Accepted (plan approved 2026-12-24)
- One record per company and module (buying, selling, stock, money): a `through` date and its history, in `enzi:v1:money-locks`. A journal dated on or before it is refused, on top of the month close; a closed month stays closed whatever the locks say, and reopening does not change a lock.
- The module of a journal comes from its source type (`finance/locks.ts` `MODULE_BY_SOURCE`); manual journals, reversals and unlisted types are money.
- Documents still save. A late one shows as a posting exception, as it does today for a closed month.
- Moving a lock forward needs `period.close`, the end of an ended period, and nothing it would newly shut out: unposted events, open exceptions and draft journals already on or before the current date, or in a closed month, do not count, and a two-company event is judged leg by leg (build ruling L1). Moving it back or removing it needs `period.reopen` and a reason.

## ADR-230 Unrealised FX covers open supplier payables in the Singapore book, worked per document — E24.6, 2026-12-24 — Accepted (plan approved 2026-12-24)
- Only `co-sg` is revalued, on account 2000, at the period end D: supplier invoices, jobber bills, debit notes and credited credit note requests (negative), not in SGD, booked on or before D and still open at D (`finance/fx-revaluation.ts`).
- Settled by D means a paid run, or a settlement or refund event, dated on or before D. A document marked paid or settled with no dated run or event counts as settled.
- Value = foreign amount net of TDS at the rate on or before D; booked = `apBooked` on journals dated on or before D. The `fx` tags on 2000 are not added up.
- Supplier advances (prepayments, not money owed), goods returns, GRNI, freight and intercompany balances are left out. Demo rule until the adviser confirms (E24 FQ4).

## ADR-231 A revaluation is posted at month end and reversed the next day; a second run posts only the difference — E24.6, 2026-12-24 — Accepted (plan approved 2026-12-24)
- One journal dated D per run: source `fx-revaluation`, id = period id, key `fx-revaluation:<period id>:<n>`. We owe more: Dr 6900 / Cr 2000; less: Dr 2000 / Cr 4900; each line `fx: { currency, amount: 0 }`. Its mirror is dated D + 1.
- A later run posts, per currency, the difference less what the month's earlier runs posted. Nothing is posted for 0.
- The two journals are two writes; the next run first posts a missing reversal.
- Realised FX on payment is unchanged: it reads the invoice's own booked value, so nothing counts twice.
- V1: a revaluation whose reversal is dated on or before D has no effect at D, so it does not count as already posted; the next run posts it again with its own D + 1 reversal. A reversal dated after D changes nothing.
- V2: unposted events and exceptions dated in the month block only when they are `co-sg`, or their source is a supplier invoice, jobber bill or debit note of either company. An India till or stock exception does not block.

## ADR-232 Exchange rates are kept by hand and frozen once their month is closed in either book — E24.5, 2026-12-24 — Accepted (plan approved 2026-12-24)
- A rate is `{ date, from, to, rate }` in the `fx` store, kept on Money › Exchange rates (`/money/fx`, linked from Periods; no menu item). Add, edit and delete need `money.post`.
- Refused: the same currency twice, a rate of zero or less, a date after today, a second row for the same pair (in that direction) and date, and any change dated in a month that is closed in either book, including moving a rate out of or into one.
- Posted journals never change. A new rate affects later postings and the default rate on new purchase orders.
- Saved views stay with E5; column matching is optional.

## ADR-218 One shared CSV reader; files are UTF-8 CSV, no library — E5.1, 2026-12-24 — Accepted (plan approved 2026-12-24)
- `@enzi/domain/csv` `readCsv` reads what `toCsv` writes, including taking off the `'` before formula-like text; `parseSettlementCsv` stays as it is.
- A file that cannot be read gets one sentence. A row with extra non-blank cells carries its own `problem`, so the dry run lists it with the other bad lines.
- Semicolon-separated and non-UTF-8 files are refused, not guessed; so are prices with thousands separators.
- A value written as an apostrophe followed by = + - or @ reads back without the apostrophe, because toCsv's output cannot tell the two apart; toCsv stays unchanged.

## ADR-220 Imports are all or nothing through one `saveAll` write — E5.1, 2026-12-24 — Accepted (plan approved 2026-12-24)
- `saveAll({ create, update })` on the local repository validates every row, then writes the store once; a bad row, an unknown id or a full disk changes neither the store nor the audit trail.
- Each created or updated record gets its own audit line. The import checks the data again at apply.

## ADR-229 Rights are code defaults plus stored differences, read through one source inside `can` — E24.3, 2026-12-24 — Accepted (plan approved 2026-12-24)
- `enzi:v1:role-permissions` holds only differences `{ role, kind, key, allowed }`. `can` and `canSee` read them through `setOverrideSource`, so the call sites do not change; passing rights to about 300 of them was rejected.
- The founder, the auditor, `users.manage`, the three sample approval actions and the areas Today, Needs attention and Settings are fixed, also against hand-edited data, so nobody can be locked out. Unreadable data gives the defaults. This is demo access control, not security.
- Approval rules now check their levels' rights only while active: a switched-off rule naming a role that lost the right would otherwise fail to load, and the whole saved list would fall back to the seed.
- Known limit (2026-12-24): stored rows are trusted once they are readable, except rows for fixed rights, which are always ignored. A row edited by hand in the browser can still contradict an active approval rule (the rule list then fails to load), allow an action without its area, or leave an action with no role. The edit screen refuses all three, and "Reset demo data" repairs them. The founder can always reach Settings.

## ADR-223 A bank account owns one ledger code — E23.1, 2026-12-24 — Accepted (plan approved 2026-12-24)
- 1100 Bank is each company's main account (seeds `bank-sg-main`, `bank-in-main`). A new bank or cash account gets the first free code in 1150-1199 (retired codes count as used), created as an ordinary asset/cash chart account in the same save; the user never types a code.
- Accounts are in the book currency only. Only the last 4 digits of an account number are kept (`last4` empty or exactly 4 digits); the full number is never stored.
- Bank lines may post only to `bankPostAccounts`: active, not a heading, not cash or inventory sub-types, and not the control accounts 1250, 2000, 2100, 2300, 2400, 2410, 2500.

## ADR-227 Singapore ↔ India transfers settle 1250/2500 at the amounts sent and received — E23.1, 2026-12-24 — Accepted (plan approved 2026-12-24)
- Supersedes "settling them is out of scope for the demo" in ADR-058 addendum 1.
- SG→IN posts SG Dr 1250 / Cr SG account (amount sent) and IN Dr IN account / Cr 2500 (amount received); IN→SG is the mirror. Source `bank-transfer`, id the TRF number, keys `:sg` / `:in`, sender first. Within one company: Dr to / Cr from, one journal.
- Each leg is in its own book currency; the difference between sent and received is not booked as FX here. Whether some funding is a loan or share capital is for the adviser (FQ5).

## ADR-224 Bank transfers and bank-line entries post when saved, not through the runner — E23.6, 2026-12-24 — Accepted (plan approved 2026-12-24)
- Like E14 direct expenses (the exception in ADR-183): a match must know its journal number at once, and a closed month or a module lock (E24.1, source `bank-transfer`/`bank-line` → money) must refuse on screen.
- A transfer is posted in its own serial queue with ONE `postJournals` call for all legs (all or nothing); its number is TRF-000001 upward. Transfers have no store: the list is read from journals with source `bank-transfer`.
- Reverse posts the mirror of every remaining leg together on the transfer's own date, so a closed or locked month refuses it until reopened. A leg reversed alone from Journals makes the transfer "Partly reversed".
- An expense may be paid only from an account of its own company (a cash account linked to another company's bank record is refused); unlinked cash accounts still work.

## ADR-225 A match equals its statement line exactly; any remainder posts as part of the match — E23.3, 2026-12-24 — Accepted (plan approved 2026-12-24)
- A matched line names 1..n journals of its account and Σ entries = line amount to the paisa; a journal is matched at most once per account (a transfer can match once on each side).
- Auto-match (R5: reference token, then a unique same-amount pair, then a settlement or payment-run group, all within 3 days and only when there is one choice on both sides) and rules (oldest "description contains" for the account and direction) never post; a person accepts.
- A remainder or a categorised line posts one journal dated the line date to a `bankPostAccounts` account, source `bank-line`, key `bank-line:<lineId>:<n>` (n counts earlier postings of the line, so a line undone and categorised again is not skipped). `bank-line` is in the money lock module.
- Statement lines are stored one record per line (the audit trail copies whole records).
(Recorded at E23.4 merge; built in E23.3, 3d95ecd6.)

## ADR-226 Finish needs a zero difference and locks the range; only the latest can be undone, while its month is open — E23.4, 2026-12-24 — Accepted (plan approved 2026-12-24)
- Starting = ledger balance before `startOn` + opening-balance journals (net of reversals); cleared = starting + Σ matched lines up to the end date; difference = closing − cleared. Book = closing + entries not at the bank yet − later-dated entries the bank already shows (judged as the books stood on the end date).
- Finish needs difference 0, no unmatched line up to the end date, an end date after the last finished one and not after today; every failing reason is listed.
- Undo: only the latest finished reconciliation of the account, and only while the month holding its end date is open; the record stays, marked "undone" with who and when.
- A bank account blocks the month close once its first statement is imported (addendum to ADR-057; built in E23.11).
## ADR-221 Saved lists are one store, per user and per screen — E5.6, 2026-12-24 — Accepted (plan approved 2026-12-24)
- One store, `saved-lists` (`{ userId, screen, name, filters }`, no seed), used by one shared control. A name is unique per user and screen, in any case.
- They hold filter values only (not search, sort or page) and are not shared. A saved value that is gone or retired reads as "All".
## ADR-219 The style file has one row per style, keyed by code — E5.2, 2026-12-24 — Accepted (plan approved 2026-12-24)
- A missing column leaves a field unchanged and a blank cell clears an optional one. A file adds colours and sizes but never removes them, because SKU ids carry stock.
- Barcodes, pictures, stage lists and per-SKU values are never in the file; an update patches only what changed.
- Colour names and codes are not escaped: a cell for a style with `;` or `:` in a colour can be left as exported but not changed by file.

## Founder approval of the built E24 — 2026-12-24
- E24 (ADR-228 to ADR-232) is approved as built, including ruling L1 (a forward lock counts only what it would newly shut out). ADR-230 and ADR-231 stay demo rules until the adviser confirms them (E24 FQ4).

## Founder approval of the built E5 — 2026-12-24
- E5 (ADR-218 to ADR-222) is approved as built. The round trip through real Excel is still to be tried by hand.

## Founder approval of the built E23 — 2026-12-25
- E23 (ADR-223 to ADR-227) is approved as built, with the review fix that a bank account with entries in the books keeps its company.

#### E31 approval (2026-12-25)
The founder approved the E31 plan by voice ("Yes, yes, yes", answering whether "approve it" meant the E31 plan) with the default answers to FQ1 to FQ8. The accountant still confirms FQ2 and FQ8. The founder also asked for a written instruction set for the developers that names the logic to use, allowed the orchestrator to decide open points, and named ENZI-ERP-V1 as the source of truth. That is `docs/bmad/specs/e31-build-spec.md`; what can be reused is in `docs/benchmark/census/enzi-erp-v1-reuse-map.md`.

## ADR-233 A goods return leaves stock and posts when it is sent — 2026-12-25 — Accepted (E31)
- Goods returns get a "Sent" step. Stock leaves and the books post on the sent date, inventory at average cost; the difference from the credit goes to 5100. Returns acknowledged before this keep their old posting.

## ADR-234 Replenishment counts requested and picked transfers — 2026-12-25 — Accepted (E31)
- They reduce what a store needs; requested ones also reduce what the warehouse can send. The trigger stays "ready below minimum" (ENZI-ERP-V1 uses stock plus incoming at or below minimum).

## ADR-235 Control accounts in manual journals are founder only, with a reason — 2026-12-25 — Accepted (E31)
- Inventory accounts, 1250, 2000, 2100, 2300, 2400, 2410 and 2500. Opening balances, reversals and system postings are not affected.

## ADR-236 An invoice can be rejected only before approval — 2026-12-25 — Accepted (E31)
- Rejected is final, needs a reason, does not count as billed, and frees the supplier's number.

## ADR-237 Store-to-warehouse stock waits for inspection — 2026-12-25 — Accepted (E31)

## ADR-238 One cost-event builder; late landed cost is split by units still held — 2026-12-25 — Accepted (E31)
- Extends ADR-059. Kept in inventory = share × min(held, costed) ÷ costed; the rest goes to 5010 (cleared to India) or 5000. Posted cost of sales is never restated.

## ADR-239 How ENZI-ERP-V1 and Bigcapital are reused — 2026-12-25 — Accepted (founder request)
- V1's rules are the first source for new epics; our approved rules win where they differ, and the difference is written down. Only small calculations are ported (about 7% of its business code runs without a database). No V1 data, settings or security code enters this public repo.
- Each epic from E31 on gets a build spec in `docs/bmad/specs/` with algorithms and function stubs before developers start.

## ADR-240 Business limits become policies in one register — 2026-12-25 — Accepted (E36, founder request)
- The founder asked by voice to take ENZI-ERP-V1 as the reference for logic, admin and policies, and to build it here with YAGNI: less code, same or better result.
- Twelve limits fixed in the code move to `packages/domain/src/policy.ts`: one value each for the whole company, changed only by the founder (`policy.manage`), with changes stored as differences from the default (same pattern as ADR-229) and recorded in the audit trail.
- Not taken from V1: values per country, store or SKU, future-dated versions, feature flags. Not made editable: tax values, gateway fees and the value of a loyalty point, because old entries would change.

## ADR-241 Local stores cache parsed rows; stock batches save once — 2026-12-25 — Accepted (E37, founder request)
- A store re-parses and re-checks its rows only when the stored text changed. A batch of stock movements is one write, so it is saved whole or not at all.
- Search and the sidebar count load after the page. No new library.
- Real security, shared data and larger volumes need a server and database; that is a separate founder decision.

## ADR-242 Spec-first development — 2026-12-25 — Accepted (founder request by voice)
- Every epic gets a feature list, rules with their source, and commented function stubs before coding; developers fill in the stubs. Recorded in CLAUDE.md R2 and `docs/bmad/specs/README.md`. E31, E36 and E37 already have specs. Plain screens need no stubs (R3 YAGNI).

## ADR-243 Each customs transfer has its own journal key — 2026-12-25 — Accepted (E31.9)
- Several customs transfers of one item can share a reference: one clearance drawn from two bins, or clearances without a receipt. They shared one journal key, so only the first reached the books, and with E31.9 later ones would have taken its value.
- One function pairs the rows, oldest first, and names each pair. The first keeps today's key (the SKU); later ones get `SKU#2`, `SKU#3`. Posting, stock value and the intercompany screen all use it.
- Journals already posted stay valid. Transfers missed before appear as new events to post.

## Founder approval of E31, E36 and E37 — 2026-12-26 — Accepted
- The founder approved all three built epics and their publishing ("Approve and publish"). ADR-238 to ADR-243 stand as built.
- Known and still open: average cost ignores goods that left stock (proposed as E31.12), and whether a supplier return always lowers what we owe (ADR-217).

## ADR-244 The average cost counts goods that left stock — 2026-12-26 — Accepted (E31.12, founder: "Yes, fix it")
- Completes ADR-059: goods that leave take their share of the value with them, so the next purchase is averaged with what is still held, not with everything ever bought.
- Goods coming back without a cost of their own join at the average. Demo stock without a purchase cost leaves first and never changes the average.
- A late landed cost raises the average only for the pieces still held, matching the journal split of ADR-238.
- Posted journals are not restated. "Standard vs actual" still compares everything bought.

## ADR-245 Quality: typed defects, reasons on the stock row, actions opened by people — 2026-12-26 — Proposed (E32, founder approval pending)
- One editable defect list serves inspections, holds, rejects and the report. The type is an optional field on the stock movement, so the reason lives with the decision and needs no second store.
- Corrective actions are simple records opened by a person: open, done, closed after a check. V1 opens one for every hold, rework and reject; that is too much for a small team.
- The fabric score (4-point) only advises; its limit is a policy (ADR-240). AQL rules (ADR-049) do not change, no new rights, nothing new posts to the books.

## Founder approval of the E32 plan — 2026-12-26 — Accepted
- The founder approved the plan with every default ("Approve with defaults"). ADR-245 is accepted. FQ2: 40 points per 100 m² is the starting limit, changeable on the Policies page.

## Founder approval of the built E32 and E31.12 — 2026-12-26 — Accepted
- The founder approved both as built and their publishing ("Approve and publish"). ADR-244 and ADR-245 stand as built.

## ADR-246 A full storage is reported by the storage layer — 2026-12-26 — Accepted (E38.1)
- The function that writes to storage tells the app once, and the app shows one message. Screens do not each need their own handler; a screen with its own message keeps it.
- Undoing the first half of a save made of several writes is not covered; that needs a real database.

## ADR-247 Membership: the rules page goes, two numbers become policies — 2026-12-26 — Accepted (E38.7, E38.8; default of FQ1 and FQ2)
- The page saved numbers nothing read. The founding multiplier and the number of founding members move to Policies and start to work.
- The value of a point and the 12-month expiry stay fixed, because posted entries and points already given read them again.

## ADR-248 A journal key names the event, not only its order — 2026-12-26 — Accepted (E38.15)
- One order can ship twice, or be cancelled or returned in parts. The key named only the order, so later events never reached the books.
- New journals for cost of sales, store credit without a note, and points carry the event in the key. A key without an event is an old journal; what it covers is worked out from its date, its time and its lines.
- No stored record changes. An event missed in a closed month stays an exception until the month is reopened. ADR-243 stays for customs.

## ADR-249 Points given back by a cancel leave customer advances — 2026-12-26 — Accepted (E38.16; rounding to be confirmed by the accountant)
- The payment put the points value in 2300. A cancel now moves its share to 2410, as it already does for the money part.
- Each credit note takes only the points of its own return, matched by the times already stored; no new field.
- Points are whole, money is not: a difference up to one point and one paisa goes to 6000. More than that is refused, as today.
- Posted journals are not restated.

## Founder approval of the built E38 — 2026-12-27 — Accepted
- The founder approved the 16 leftover fixes as built and their publishing ("Approve and publish"). ADR-246 to ADR-249 stand as built; the rounding in ADR-249 still waits for the accountant.
- The plans E34, E33, E35, E25+E26, E39 and E29 were not part of this approval and still wait.

## Founder approval of six plans — 2026-12-27 — Accepted
- The founder approved the plans E34, E33, E35, E25+E26, E39 and E29 with the suggested answers ("Approve all six"). Build order: E34 beside E35, then E33 beside E25+E26, then E39, then E29. Each built epic still goes to the founder before it is published.
- Questions marked for the accountant or adviser keep their default until answered. The decisions of an epic get their ADR numbers when its build starts.

## ADR-250 The smallest order lives on the price list — 2026-12-27 — Accepted (E34.1, E34.2)
- It raises suggested quantities and only warns on orders: someone may order less.

## ADR-251 The first finish date of a production order is never overwritten — 2026-12-27 — Accepted (E34.4)
- Revisions with a reason decide what is late; the scorecard keeps the first date.

## ADR-252 Close-out and write-off work per roll — 2026-12-27 — Accepted (E34.5, E34.6; cutting waste to be confirmed by the accountant)
- Fabric issued by roll is closed and written off by roll. Normal waste stays in the cost of the garments.

## ADR-253 Leftover fabric comes back by a direct movement — 2026-12-27 — Accepted (E34.7)
- It is ready at once, without a new inspection, and only within the country. Until then it stays ours at the factory.

## ADR-254 Till cash movements live on the session — 2026-12-27 — Accepted (E35.1, E35.2)
- They post inside the till-close journal. Petty expenses have their own system account 6210 and take no GST credit.

## ADR-255 Goodwill credit is an expense when given — 2026-12-27 — Accepted (E35.3, E35.4; to be confirmed by the adviser)
- Account 6010, limited per customer over 30 days by a policy, with no approval path above the limit.

## ADR-256 Waiting points are worked out, not stored — 2026-12-27 — Accepted (E35.5)
- They follow from the return window each time. The liability is booked on the day they are earned, as today.

## ADR-257 The margin report uses the posting cost — 2026-12-27 — Accepted (E35.7)
- Cost comes from the same function per movement as the journals, so the report agrees with the books and not with the standard cost.

## ADR-258 A roll keeps its number at the factory — 2026-12-27 — Accepted (E34.5; supersedes the in-leg rule of ADR-138)
- ADR-138 let the roll's identity end at the factory. ADR-252 and ADR-253 need it there, so the transfer into the factory now carries the roll number too.
- Fabric issued before this change stays loose at the factory. Close-out and write-off take the order's own rolls first, then loose material.
- Of a roll, an order can take at most what it was issued, so another order's share stays.
- Correction: the E34 plan said that orders issued by roll could not be closed or written off. That was wrong; they could, because the fabric arrived loose. The change adds tracking per roll, it does not repair a fault.

## ADR-254 addendum — A shortage does not block the till close — 2026-12-27 — Accepted (E35.1)
- A session with cash movements posts also when the counted cash is below the float: the part missing from the float is taken from the cash on its way to the bank, the difference goes to 6200. Example: float 5,000, sales 1,000, 1,000 to the bank, counted 4,990 gives Dr 1110 990, Dr 6200 10 / Cr 1120 1,000.
- A session without movements is refused as before.
- Accepted limit: sessions whose cash for the bank adds up to exactly zero wait for another session before they can be deposited.

## ADR-258 addendum — Written-off fabric comes back loose — 2026-12-27 — Accepted (E34.5)
- Fabric that returns when an order is written off has no roll number, as before E34.5, so it can be issued again. Only a leftover return (ADR-253) keeps the roll.
- A leftover whose roll still has stock at one of our places can only come back to that place, so a roll is never in two of our places. If that place is switched off, it has to be switched on first.

## E34 and E35 — approval — 2026-12-27
- The founder approved both as built and their publishing ("Approve and publish"). ADR-250 to ADR-258 stand as built. Cutting waste as garment cost (ADR-252) and goodwill without GST (ADR-255) still wait for the accountant.

## ADR-259 Stock and cost count in the material's own unit — 2026-12-27 — Accepted (E40)
- A receipt is converted once, when it is posted, and the stock figure is kept on the receipt. Orders, invoices, notes and claims keep the order's unit.
- Converting live from the material was rejected: a later change to its metres per kilo would change old costs but not the ledger.
- Receipts posted before this keep their figures, so they still agree with the ledger rows they wrote. Demo receipts get the right figures in the seed.
- Tech packs and work orders use the material's own unit.

## E40 — approval — 2026-12-27
- The founder approved the stock units fix as built and its publishing ("Approve and publish"). ADR-259 stands as built.

## ADR-260 Incoming goods stay out of stock and books until receipt — 2026-12-27 — Accepted (E33.1 to E33.5)
- A shipment is a plan with dates and papers, not a stock place. No goods in transit in the ledger.

## ADR-261 A carrier claim is income when the money arrives — 2026-12-27 — Accepted (E33.6 to E33.8; to be confirmed by the accountant)
- Dr 1100 / Cr 4200 on the day of the money, nothing when the claim is raised. It replaces the claim status on receipts.

## ADR-262 A lost parcel is refunded through a return of type "lost" — 2026-12-27 — Accepted (E33.9, E33.10; GST side to be confirmed by the accountant)
- It never moves stock; the cost stays in cost of sales. The refund does not wait for the claim.

## ADR-263 The papers asked for depend on crossing a border — 2026-12-27 — Accepted (E33.1)
- Three within a country, seven across a border. Only the bill of entry blocks a step.

## ADR-264 Business customers and orders are their own records — 2026-12-27 — Accepted (E25.1, E25.5)
- Not retail customers (found by phone) or web orders (prepaid). The stock rules are shared.

## ADR-265 Deliver is one action on the order — 2026-12-27 — Accepted (E25.8)
- Stock, invoice and due date together, no delivery document. Each delivery has its own stock reference, so its cost posts on its own key.

## ADR-266 Business prices are without GST — 2026-12-27 — Accepted (E25.3)
- The invoice builder supports both; old invoices keep their rounding. No e-invoice number in the demo.

## ADR-267 Customer receipts always credit 1200 — 2026-12-27 — Accepted (E26.6, E26.7)
- Used or not; splitting over invoices is a link and posts nothing (mirrors ADR-179, ADR-181). Advances for goods carry no GST.

## ADR-268 The credit limit is checked when goods leave — 2026-12-27 — Accepted (E25.8)
- Not when the order is taken. A limit of 0 means pay first; only the founder may go over, with a reason.

## ADR-269 One ageing and one statement calculation — 2026-12-27 — Accepted (E25.2)
- Shared by payables and receivables.
