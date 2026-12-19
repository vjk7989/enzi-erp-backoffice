# Epic E12: Open-to-buy budget with live commitment on the PO, approval delegation and phone approval

Status: inception done (2026-12-19). Founder approval pending. Planner: lean-planner (Opus), acting as BMAD product owner and analyst. Track B (Buying), second epic. ADR range 160-189, and this epic uses ADR-164 to ADR-168 (`docs/tracks/track-B-buying.md:5,12`).
Initiative row: `docs/bmad/initiative-back-office.md:67`. Size is **M** (4-6 stories), it depends on E1, and it is research must #3. This plan has **5 stories and 11 points**, so it stays inside M. That is the same size as E2, so nothing needs to be justified above the initiative size.
Founder answers that apply (`initiative-back-office.md` §5):
- Q8 (who sets budgets, value or units, hard block or founder approval) has no answer yet. It gets labelled demo defaults (§2.5, §8).
- Q7: no new library. E12 adds no dependency.
- ADR-075 is binding:
  - one list, one form dialog and one detail page for budgets;
  - one settings section for delegation;
  - one phone list.
  The only domain rules are the ones that protect money: the over-budget approval, and the two delegation guards.

## 0. Inputs and what they say

| Source | Finding used here |
|---|---|
| Procurement research (`docs/benchmark/census/ginesys/research-procurement.md:23-24,57,59,67,178-180,200,218-224`) | OTB by season × department. "Committed" comes from approved POs, live. PO approval shows "uses 12 % of Women-Tops SS27 OTB; 8 % left", and **over-budget POs go to the founder automatically**. There is no separate budget document chain. Delegation (U38) and phone approval (U85) are listed as "date-range delegate; one-screen phone view with Approve / Reject". Pattern 8 is a live budget meter on the form. |
| UX flows (`docs/bmad/ux-flows.md:43,109-113,162,194`) | One meter: "Women Tops SS27: 72 % committed, this PO +12 %, 16 % left", built with `SegmentedProgress`. When over budget, the PO goes to the founder with that sentence as the reason. Budgets are "one grid per season, department rows, one typed number each". Delegation and phone approval belong in E12 because they use the same approval panel. |
| Procurement census (`docs/benchmark/census/procurement.md:188,213,222,262,296,318,327,365,404,406`) | U16 and U47 (budgets, budget check at PO) are Missing. U38 (delegation) is Missing: "no delegate or date-range code". U85 (mobile approval) is Partial: the handheld exists for the warehouse only. The census calls delegation "small once the engine exists. Founder leave is the common case." |
| Gap audit (`docs/procurement-gap-audit.md:185`) | Mobile access: "Web console only". Nothing more on OTB. |
| ENZI-ERP-V1 (`enzi-erp-v1-review-2.md:24`; `gh api search/code q=delegat`) | "No open-to-buy anywhere (E12): ignore, nothing to take." A code search for delegation finds only platform contract text (`docs/requirements/contracts.md:75`, "delegated from C1"). There is no approval delegation and no mobile approval. Nothing to port. |
| Ginesys | Sells "buying limits" as a separate plan-and-report chain (research §1.1). We keep one meter on the PO and add no screen to the PO path. |
| Standard retail OTB formula (research `:267`, marked `*`) | planned sales + markdowns + closing stock − opening stock − on order. **Not built.** The founder types the budget value (§2.5). We only track "on order" (committed) against it. |
| E1 (`hierarchy.ts:29-44`; seed `stock/hierarchy.json`) | 11 departments. Styles carry `season` (free text; all 24 seed styles are "SS27") and `departmentId`. **PO lines are materials, and materials have no department** (`masters.ts:173-194`). So the PO cannot derive its budget, and the buyer picks it (ruling a). |
| E10 (`docs/bmad/epics/e10-supplier-onboarding.md:54,144,192-193`; ADR-160..163) | E10 left the PO schema unchanged. E10 changed seeds by adding optional fields without a store bump (price-lists `leadDays`), and that is the precedent here. Late POs (RULE-B1-21) are already built (ADR-163), so E12 adds none. |

**Orchestrator rulings (decisions; the orchestrator confirms):**
- **(a) The PO carries an optional `budgetId`, picked on the PO form.** Materials have no department, so the department cannot be derived from the lines. A PO without a budget is never checked (FQ4 asks whether every PO must have one).
- **(b) No store version bump.**
  - `purchase-orders` stays v2 (track rule). `budgetId` and the approval level's `byId` are optional fields, so stored rows still parse.
  - Seeded POs gain `budgetId` in the seed JSON only. A browser that already has v2 data keeps its rows untagged. A fresh demo and the e2e run see the tags.
- **(c) Budgets reuse `approvals.manage` (founder only) for editing.** No new permission is added, so no access-matrix test changes. Everyone in the Buying area can read budgets.
- **(d) Delegation is part of the approval engine (`approvals.ts`).** It therefore covers POs, work orders and templates with one change. The phone list covers POs and work orders only.
- **(e) Zero existing assertions change, except the handheld home tile lists (§7).**
  - The delegation list is a list of `ListRow`s, not a table, because `approvals-page.edge.test.tsx:118` uses `getByRole("table")`.
  - The phone tile renders **after** the My tasks section (`my-tasks.edge.test.tsx:148-149` expects the first task link at index 5).
  - The Budgets nav entry goes right after "Purchase orders", not between Contracts and Reports (`templates-nav.edge.test.ts:15-16`).

## 1. Current code (what exists; do not build twice)

| What | Where | Note |
|---|---|---|
| Approval engine (SB1.1, ADR-033) | `packages/domain/src/procurement/approvals.ts:10` documents po/template/work-order; `:13-34` rule schema (value band, suppliers, kinds, companies, 1-3 role levels); `:47-60` `requiredLevels` (most levels wins); `:63-84` state; `:92-95` `canDecide` (level role = user role and `can(user, perm)`); `:103-150` submit/approve/reject/return/withdraw | Levels are **roles**, not people. A level records `by` (a name) and `at`. There is no delegation and no record of who decided by id. |
| Approval rules store and seed | `apps/web/src/modules/approvals/data.ts:6-21` (v1); `apps/web/src/data/seed/buying/approval-rules.json` | PO ≥ ₹2,00,000 → founder. PO ≥ ₹10,00,000 → founder then finance. Every template → founder. Work order ≥ ₹1,00,000 → founder. The value is the total **including tax**. |
| Approval panel | `apps/web/src/modules/approvals/approval-panel.tsx:13-110` | Shows the levels, Approve / Return / Reject / Withdraw. Takes `user: ApprovalActor`. |
| Approval rules page | `apps/web/src/modules/settings/approvals-page.tsx` (200 lines), route `/settings/approvals` | `approvals.manage` (founder). Its test `approvals-page.edge.test.tsx:118` expects exactly one table. |
| PO approval wiring | `packages/domain/src/procurement/purchase-order.ts:401-480` (`approvalDocument`, `poRequiredLevels`, `submitOrSend`, `decideApproval`, `amendOrder`) | An amended PO goes back to approval only when it is "sent" and its total grew (`:477`). A cut never does. |
| Callers | `po-detail.tsx:259` (Send on a draft), `:266-274` (`act` → `decideApproval`), `:710` (`ApprovalPanel`), `:711-729` (`DetailPanel` items); `po-form.tsx:386-387` (`amendOrder`), `:403-404` (Save and send → `submitOrSend`), `:484` ("What it is for" field) | All under `apps/web/src/modules/buying/purchase-orders/`. |
| Needs attention approvals | `apps/web/src/modules/attention/engine.ts:288-310` | "Waiting for your approval" uses `canDecide` with the session user. E12 leaves it unchanged (FQ8). |
| PO totals | `purchase-order.ts:186-198` (`netRate`, `lineSubtotal`, `poTotals`; **qty is not reduced by `cancelledQty`**), `:232` `lineRemaining`, `:259` `isCommitted` (excludes pending-approval) | E12 adds its own `budgetValueInr`, which is before GST and net of cancelled quantity (R1). |
| PO schema and store | `purchase-order.ts:122-161` (no budget, season or department); `purchase-orders/data.ts:9-14` (**v2**); seed has 36 POs | `local-store.ts:18`: a version bump discards stored data. There is no migration hook. |
| E1 hierarchy | `packages/domain/src/product/hierarchy.ts:29-44` (`Department`); `style.ts:30` (`season`), `:45` (`departmentId`) | Departments: `dep-unisex-tops`, `dep-unisex-layers`, `dep-men-layers`, `dep-women-tops` and 7 more. |
| Handheld | `apps/web/app/(handheld)/m/page.tsx:10-16` (TASKS), `:21-42` (`MyTasks`, `section[aria-label="My tasks"]`), `:44-61` (home); screens in `apps/web/src/modules/handheld/{count,pick,putaway,receive,receive-goods}` | Warehouse only. There is no approval screen. |
| Permissions | `packages/domain/src/access.ts:81` `approvals.manage` (founder), `:82` `po.approve` (founder, finance), `:84` `template.approve` (founder) | E12 adds none. |
| UI parts | `SegmentedProgress` (`packages/ui/src/components/progress.tsx:55-86`, exported `index.ts:41`), `DataTable`, `ListRow`, `Select`, `Field`, `Dialog`, `ConfirmDialog`, `StatusPill`, `DetailPanel` | No new `@enzi/ui` part. |
| Nav and links | `apps/web/src/shell/nav.ts:46-68` (Buying children); `apps/web/src/shell/links.ts:4,41-52` (`RecordKind`, `recordHref` → `/buying/<kind>/view?id=`) | |
| Session | `apps/web/src/data/session.tsx:15-30` (`user`, `users`, `can`) | `localToday()` is already used by `po-detail.tsx`. Use it for every date check (E2 lesson: no UTC slicing). |

## 2. Epic spec

### 2.1 Rules (exact sentences)

**R1 Budget value of an order (money).** Only `budget.ts` computes it:
`budgetValueInr(po) = round( ( Σ round2((qty − cancelledQty) × netRate) + freight + insurance + duty + other ) × fxRate )`.
The value is before GST, because GST is recovered as input credit. It includes charges and is net of cancelled quantity.
- Worked: PO-SG-000001 (EUR, fx 90.4) has lines worth 15,500 and charges of 540, so the value is 16,040 × 90.4 = **₹14,50,016**.
- Worked: a line of 100 m at ₹500 with a 10 % discount and 40 m cancelled gives 60 × 450 = **₹27,000**.
- Worked: PO-IN-000212 is ₹3,74,400. Its total with tax (₹3,93,120) is **not** used.

**R2 What counts (money).** An order counts against its budget when it has a `budgetId` and its status is not `draft` or `cancelled`. Pending approval counts, so two buyers cannot both slip under the budget. Received orders still count, because the money is spent.
- `committedInr` = the sum of R1 over the counted orders, **excluding the current order**.
- `thisInr` = R1 of the current order, or 0 when there is none.
- `leftInr = amountInr − committedInr − thisInr`.
- `over` is true when `leftInr < 0`. Exactly 0 left is not over.
- Percentages are `Math.round(x / amountInr × 100)`.

**R3 Meter sentence.**
- Within budget: `"{season} · {department}: {c} % committed, this order +{t} %, {l} % left"`.
- Over budget: `"{season} · {department}: {c} % committed, this order +{t} %, over by ₹{x}"`. Amounts use `formatINR`.
- With no current order (budget detail page): `"{season} · {department}: {c} % committed, {l} % left"`, or `"…, over by ₹{x}"`.
- Worked (seed SS27 · Unisex tops, ₹12,00,000, committed ₹10,72,000 = 3,74,400 + 3,10,000 + 2,72,000 + 81,600 + 34,000):
  - a new draft of 300 m × ₹500 at 5 % tax has R1 = ₹1,50,000. The meter says **"SS27 · Unisex tops: 89 % committed, this order +13 %, over by ₹22,000"**;
  - 200 m × ₹500 = ₹1,00,000 gives **"SS27 · Unisex tops: 89 % committed, this order +8 %, 2 % left"**;
  - ₹1,28,000 gives "… +11 %, 0 % left" (not over). ₹1,28,001 gives "… over by ₹1".

**R4 Over budget sends the order to the founder (money; demo default, no hard block).** On Send of a draft (`submitOrSend`), and on an amendment of a sent order whose total grew (the existing `amendOrder` trigger), an over-budget order needs the founder.
- Levels = `withFounder(levels)`:
  - unchanged if `founder` is already a level;
  - otherwise `founder` is appended as the last level;
  - with 3 levels and no founder, the third level becomes `founder`.
- Worked: `[]` → `[founder]`; `[founder]` → `[founder]`; `[founder, finance]` → unchanged; `[finance]` → `[finance, founder]`; `[finance, finance, finance]` → `[finance, finance, founder]`.
- History gains the reason, older than the "Sent for approval" line, so `history[0]` = `"Sent for approval (founder)"` and `history[1]` = **"Over budget: SS27 · Unisex tops is over by ₹22,000 with this order, so the founder decides."**
- Worked: the ₹1,50,000 draft above has total with tax ₹1,57,500, below the ₹2,00,000 rule. Without a budget it is sent at once. With SS27 · Unisex tops it waits for the founder. The toast is unchanged: "PO-IN-0002xx is waiting for approval."
- Not over, or no budget: behaviour is exactly as today (no extra history line).
- A cut never re-approves, even when the budget is already over (the existing `amendOrder` rule).

**R5 The budget is fixed once the order leaves draft.** On the PO form the Budget select is disabled unless the order is a new order or a draft. Hint: **"The budget is fixed once the order is sent."** This stops a sent order being moved into a fuller budget without a check.

**R6 Budget form.**
- Season is trimmed and stored in upper case.
- Empty fields: **"Enter a season, such as SS27."** · **"Choose a department."** · **"Enter a budget above zero."**
- A fraction gives **"Enter whole rupees."**
- One budget per season and department, compared case-insensitively: **"SS27 · Unisex tops already has a budget. Change that one instead."**
- Department lists active departments only.
- Edit changes the amount only. Season and department are shown read-only.
- No delete. A budget lowered below what is committed is allowed; it shows as over.
- Only `approvals.manage` (founder) sees "New budget" and "Change amount". Others see the subtitle line "Only the founder sets budgets."

**R7 Delegation record.** Fields: who is away, who approves for them, first day, last day. Dates are local dates and both days are inclusive.
- Empty fields: **"Choose who is away."** · **"Choose who approves for them."** · **"Choose the first day."** · **"Choose the last day."**
- **"Pick someone else to approve for them."** (same person)
- **"The last day cannot be before the first day."**
- "Who is away" lists active people whose role holds `po.approve` or `template.approve`. "Who approves for them" lists active people.
- Managed with `approvals.manage`.
- "Remove" asks "Remove this delegation?", then shows the toast "Delegation removed."
- Save toast: `"{to} approves for {from} from {d MMM yyyy} to {d MMM yyyy}."`
- State pill, against `localToday()`: **Active** (green) when first ≤ today ≤ last · **Planned** (amber) when today < first · **Ended** (grey) when today > last.

**R8 Acting for someone (the engine).** `actsFor(userId, delegations, users, today)` returns `{ role, name }` of each **active** delegator for whom this person holds an active delegation today.
- A level may be decided by its own role (as today), or by someone acting for a person of that role, if that role holds the approve permission for the document.
- The level records `by: "{delegate} for {delegator}"` and `byId: delegate id`. The history text gets the suffix `" for {delegator}"`, for example "Approved at level 1 of 1 for {founder name}".
- Worked: the founder delegates to the finance user from 2027-01-04 to 2027-01-10. A PO waiting at level 1 (founder):
  - on 2027-01-03: finance cannot decide ("This level is not yours to decide.");
  - on 2027-01-04 and 2027-01-10: finance may decide;
  - on 2027-01-11: finance cannot decide.
  - A sourcing user with no delegation never can.
  - The founder can still decide during the window (delegating does not remove their right).

**R9 Delegation guards (money).**
- Someone acting for another person cannot approve an order they sent for approval: **"You sent this for approval, so you cannot approve it for someone else."**
- One person decides at most one level of a round. When an earlier level in this round has `byId` = the user: **"You already approved an earlier level of this order, so someone else must decide this one."**
- Worked: a ₹10,00,000+ PO is `[founder, finance]`. Finance approves level 1 for the founder. Level 2 (finance) is then refused for that same person and waits for another finance user or the founder's return.
- `canDecide` is false in both cases, so no buttons show. `approve`/`reject` return these sentences.

**R10 Phone approval (`/m/approvals`).**
- Lists POs and work orders in `pending-approval` where `canDecide` is true for the acting user, oldest `submittedAt` first.
- Each card shows:
  - number, supplier, purpose, total with tax in rupees;
  - "Level {i} of {n} · {role label}", plus " · for {delegator}" when acting for someone;
  - the R3 meter sentence when the order has a budget.
- Buttons: **Approve**, and **Reject**, which opens a Reason box with a **Reject it** button. An empty reason gives "Say why you are rejecting it." (existing engine sentence).
- Buttons are disabled while saving, so a double tap cannot decide twice.
- Toasts reuse `po-detail.tsx:268`:
  - "Approved and sent to {supplier}." (work order: "released")
  - "Approved. It moves to the next level."
  - "Rejected. The order is back to draft."
- Empty: **"Nothing waits for your approval."**
- Return for changes and templates stay on the console.
- Handheld home shows an **Approvals** tile (`/m/approvals`) after the My tasks section, when the user holds `po.approve` or has an active delegation today.

### 2.2 Constraints
- No PO store bump (ruling b). The approval state's new `byId` is optional, so old rounds parse and show `by` as before.
- Every date check uses `localToday()`.
- All UI comes from `@enzi/ui` (R6 of CLAUDE.md). No new component.

### 2.3 Done when
- The founder sets a budget per season × department and sees committed and left live on the list and the detail page.
- A buyer picks a budget on the PO and sees the meter while typing. An over-budget order goes to the founder with the reason in its history.
- The founder hands approvals to another person for dates. That person approves on the console or on the phone, and the record says "for {founder}".
- One e2e spec covers the happy path and the key refusals. The epic gate is green.

### 2.4 Out of scope (YAGNI)
- Budgets in units, by vendor, by store or by month. A computed OTB formula (planned sales etc.). A separate "Received" column.
- A budget picked automatically from the lines or the style. Suggested buys creating POs with a budget (they create drafts, and the buyer picks before Send).
- A hard block when over budget. Notifications by e-mail or SMS. Delegates in Needs attention (FQ8). Phone approval of templates. Return for changes on the phone.
- Budget delete and budget history beyond the audit trail.

### 2.5 Demo defaults (labelled "demo default, ENZI to confirm"; the founder can change them)
- D1 (Q8 who): the founder sets budgets. Everyone in Buying can read them.
- D2 (Q8 value or units): value in rupees, before GST. No units.
- D3 (Q8 over budget): no hard block. The founder must approve (R4).
- D4: the grain is season × department. A PO's budget is optional.
- D5: counting covers pending-approval and every later status, net of cancelled quantity.
- D6: the founder sets delegations for anyone. Both guards of R9 apply.
- D7: the phone shows POs and work orders, with Approve / Reject only.

## 3. Data

### 3.1 Domain
`packages/domain/src/procurement/budget.ts` (new):
- `BudgetSchema` = `{ id, createdAt, updatedAt, season: string (trim, 1-12, R6 sentence), departmentId: string (min 1, R6), amountInr: int > 0 (R6) }`.
- `countsAgainstBudget(po): boolean` (R2).
- `budgetValueInr(po): number` (R1).
- `budgetUse(budget, pos, current?): { budgetInr, committedInr, thisInr, leftInr, over, committedPct, thisPct, leftPct }` (R2).
- `budgetMeterText(label, use): string` (R3).
- `overBudgetReason(label, use): string | undefined` (R4 sentence, only when over).
- `budgetProblem(input, all, departmentName): string | null` (R6 duplicate).

`packages/domain/src/procurement/purchase-order.ts`:
- `budgetId: z.string().min(1).optional()` in `PurchaseOrderSchema`.
- `withFounder(levels)`.
- `submitOrSend(po, rules, user, at, kindOf?, overBudget?: string)` and `amendOrder(po, edited, user, at, rules, kindOf?, overBudget?: string)` follow R4.

`packages/domain/src/procurement/approvals.ts`:
- Level gains `byId?: string`. `ApprovalActor` gains `actsFor?: { role: UserRole; name: string }[]`.
- `canDecide` and `decide` follow R8 and R9.
- `DelegationSchema` (R7 fields and refinements). `delegationState(d, today): "active" | "planned" | "ended"`. `actsFor(userId, delegations, users, today)`.

### 3.2 localStorage keys and seeds
| Key | Version | Seed |
|---|---|---|
| `enzi:v1:budgets` (new, idPrefix `bud`) | 1 | `apps/web/src/data/seed/buying/budgets.json`, 4 rows (below) |
| `enzi:v1:approval-delegations` (new, idPrefix `dlg`) | 1 | `apps/web/src/data/seed/buying/approval-delegations.json` = `[]` |
| `enzi:v2:purchase-orders` | **unchanged (v2)** | 9 seeded POs gain `budgetId` (below). Nothing else changes. |

Budgets:
| id | Season | Department | Amount | Counted POs | Committed | Shown |
|---|---|---|---|---|---|---|
| `bud-ss27-unisex-tops` | SS27 | `dep-unisex-tops` | 12,00,000 | PO-IN-000212, 000208, 000218, 000222, 000224 | 10,72,000 | 89 % committed, 11 % left |
| `bud-ss27-unisex-layers` | SS27 | `dep-unisex-layers` | 15,00,000 | PO-IN-000206, 000214, 000220 (pending) | 16,46,500 | 110 %, over by ₹1,46,500 |
| `bud-ss27-men-layers` | SS27 | `dep-men-layers` | 8,00,000 | PO-IN-000204 | 4,62,000 | 58 % committed, 42 % left |
| `bud-ss27-women-tops` | SS27 | `dep-women-tops` | 5,00,000 | none | 0 | 0 % committed, 100 % left |

### 3.3 Web data
- `apps/web/src/modules/buying/budgets/data.ts` (new): `budgetRepo`, `budgetHooks`, `useBudgets()`.
- `apps/web/src/modules/approvals/data.ts`: `delegationRepo`, `delegationHooks`, `useActingUser()` (= session user + `actsFor(...)` with `localToday()`).

### 3.4 Migration
None. Both new stores start at v1, and every changed schema field is optional. A visitor with stored v2 POs sees committed ₹0 for budgets until their POs are re-saved with a budget. This is accepted (ruling b).

## 4. Screens

### 4.1 `/buying/budgets` (`BudgetsPage`; nav "Budgets" right after "Purchase orders")
- PageHeader "Budgets". Subtitle: "Open-to-buy: what each season and department may spend on orders, before GST." For readers without `approvals.manage`, add " Only the founder sets budgets."
- Primary action "New budget" (manage only) opens the budget dialog.
- `DataTable` columns: Season · Department · Budget · Committed · Left · Used (`SegmentedProgress` + "89 %") · a `StatusPill` "Over budget" (red) when over. Sorted by season descending, then department name. A row opens `recordHref("budgets", id)`.
- Empty state: "No budgets yet." with "Set one per season and department; orders then show how much of it they use."

### 4.2 Budget dialog
- Title "New budget" or "Change amount".
- Fields: "Season" `bud-season` (hint "For example SS27"), "Department" `bud-department` (Select), "Budget in ₹, before GST" `bud-amount`. On edit, Season and Department are disabled.
- Save toasts: "Budget SS27 · Women tops saved." / "Budget SS27 · Women tops changed to ₹6,00,000."

### 4.3 `/buying/budgets/view?id=` (`BudgetDetail`)
- Title "{season} · {department}". Back link "Buying · Budgets".
- `FactRow`: Budget · Committed · Left. Then the meter (`BudgetMeter`, no current order).
- "Orders counted" `DataTable`: PO number (link), Supplier, Status (`poStatusLabel`), Counted value (R1). Newest order date first. Empty: "No orders use this budget yet."
- "Change amount" (manage only).

### 4.4 PO form and detail
- Form: "Budget" Select `po-budget` after "What it is for" (`po-form.tsx:484`). Options "No budget" + "SS27 · Unisex tops"…. It is disabled outside new/draft, with the R5 hint. When a budget is chosen, `BudgetMeter` (`section aria-label="Budget"`) sits under it and updates while the lines change.
- Detail: a `DetailPanel` item "Budget" (link to the budget), only when `budgetId` is set. `BudgetMeter` sits above the Approval panel while the status is draft or pending-approval. `ApprovalPanel` and `decideApproval` get `useActingUser()`.

### 4.5 Settings › Approvals › Delegations (`DelegationsSection`, below the rules on `/settings/approvals`)
- `section aria-label="Delegations"`, heading "Delegations". One `ListRow` per delegation: "{to} approves for {from}" · "4 Jan 2027 – 10 Jan 2027" · state pill · "Remove" (manage only).
- Empty: "Nobody approves for anyone else."
- Button "Delegate approvals" (manage only). Its dialog has "Who is away" `dlg-from`, "Who approves for them" `dlg-to`, "First day" `dlg-start` and "Last day" `dlg-end` (date inputs).

### 4.6 Phone `/m/approvals` (`HandheldApprovals`) and the home tile
- Heading "Approvals", then cards per R10. Buttons are `min-h-12` and full width. The reject reason uses `Textarea` id `m-reject-reason`.
- Home: a link "Approvals" → `/m/approvals`, `min-h-16`, rendered after `section[aria-label="My tasks"]`.

## 5. Draft ADRs (the orchestrator appends them)
- **ADR-164: Open-to-buy is one rupee budget per season × department, set by the founder (E12, 2026-12-19; demo default for Q8).**
  - New store `enzi:v1:budgets`.
  - The value is before GST and there are no units.
  - Editing uses `approvals.manage` (no new permission). Everyone in Buying reads.
  - One budget per season and department. Edits change the amount only. There is no delete.
- **ADR-165: Commitment is derived live from POs; the PO names its budget (E12, 2026-12-19).**
  - The PO gains an optional `budgetId`, picked by the buyer, because material lines have no department. It is fixed once the order leaves draft.
  - Counted: every status but draft and cancelled, at R1 value (before GST, with charges, net of cancelled quantity, in rupees at the order's rate).
  - Nothing is stored as a running total.
  - `purchase-orders` stays v2. Seed tags are added without a bump.
- **ADR-166: Over budget sends the order to the founder; no hard block (E12, 2026-12-19; demo default for Q8).**
  - On Send of a draft, and on a grown amendment of a sent order, an over-budget order gets the founder as a level (appended, or replacing the third), with the reason in its history.
  - Inside the budget nothing changes. The approval rules still decide on the total including tax.
- **ADR-167: Approval delegation by dated hand-over, inside the approval engine (E12, 2026-12-19).**
  - New store `enzi:v1:approval-delegations`. The founder (`approvals.manage`) hands one person's approvals to another for inclusive local dates.
  - The delegate acts for the delegator's role on every approval document. The level records "{delegate} for {delegator}" and the delegate's id.
  - Guards: a delegate cannot approve what they sent, and one person decides at most one level of a round.
- **ADR-168: Phone approval is a handheld screen at `/m/approvals` (E12, 2026-12-19).**
  - It lists the POs and work orders this person may decide (own role or delegation), with Approve / Reject and the budget sentence.
  - Return for changes and templates stay on the console. There are no push notifications. The home tile shows for `po.approve` holders and active delegates.

## 6. Stories (build order)

"+ std" = `pnpm --filter web lint && pnpm turbo run typecheck --concurrency=1`. "+ dstd" = `pnpm --filter @enzi/domain lint && pnpm turbo run typecheck --concurrency=1`. Thin route files and the developer's own `*.test.*` files do not count toward the 5-file limit. Heavy runs use `nice -n 19` and `--maxWorkers=1`. Each story runs on the rebased branch right before its merge (ADR-075 addendum 2).

Under ADR-075 addendum 1, E12.1 and E12.4 also run the whole suite, because they change seeds or shared domain code. Only one whole-suite run happens at a time. E12.5 runs it as the epic gate. Edge tests: about 10-20 per story.

### E12.1 Budget domain, PO budget field, over-budget founder level, seeds and store (M)
- **Files:**
  - `packages/domain/src/procurement/budget.ts` (new)
  - `packages/domain/src/procurement/purchase-order.ts:122-161` (field), `:406-480` (`withFounder`, `submitOrSend`, `amendOrder`)
  - `apps/web/src/modules/buying/budgets/data.ts` (new)
  - `apps/web/src/data/seed/buying/budgets.json` (new)
  - `apps/web/src/data/seed/buying/purchase-orders.json` (9 `budgetId` tags, §3.2)
  - own tests `packages/domain/src/procurement/budget.test.ts`, `apps/web/src/modules/buying/budgets/seed.test.ts`.
- **AC:**
  1. The §3.1 exports exist. The R1 worked examples hold (₹14,50,016; ₹27,000; ₹3,74,400).
  2. `budgetUse` follows R2: draft and cancelled are excluded, pending counts, the current order is excluded from committed, and exactly 0 left is not over.
  3. `budgetMeterText` returns the R3 sentences for ₹1,50,000 / ₹1,00,000 / ₹1,28,000 / ₹1,28,001 against the seed.
  4. `withFounder` matches the 5 R4 worked cases.
  5. `submitOrSend` with `overBudget`: levels and history follow R4. Without it, results are identical to today.
  6. `amendOrder` with `overBudget` on a sent order that grew adds the founder and the reason. A cut never re-approves.
  7. `budgetProblem` returns the R6 duplicate sentence case-insensitively, and the schema returns the R6 field sentences.
  8. The seed parses. Committed per budget equals the §3.2 table. `budgetRepo` is `enzi:v1:budgets`. `poRepo` is still v2.
- **Verify:** `cd packages/domain && npx vitest run src/procurement/budget src/procurement/purchase-order && cd ../../apps/web && npx vitest run src/modules/buying/budgets src/modules/buying/purchase-orders src/data/seed` + dstd + std. Then the whole suite once (addendum 1).
- **Deps:** none. **First tool:** lines given.

### E12.2 Budgets list, dialog and detail page (M)
- **Files:**
  - `apps/web/src/modules/buying/budgets/budgets-page.tsx` (new: list + dialog)
  - `apps/web/src/modules/buying/budgets/budget-detail.tsx` (new)
  - `apps/web/src/shell/links.ts:4` (add `"budgets"` to `RecordKind`; the base is `/buying` by default)
  - `apps/web/app/(console)/buying/budgets/page.tsx` and `.../budgets/view/page.tsx` (new, thin)
  - own tests `budgets-page.test.tsx`, `budget-detail.test.tsx`.
- **AC:**
  1. The list shows the 4 seed rows with the §3.2 numbers. Unisex layers shows "Over budget".
  2. The founder adds SS27 · Men tops ₹3,00,000, and the toast follows §4.2. Typing "ss27" + Unisex tops gives the R6 duplicate sentence. Blank fields, 0 and 1.5 give the R6 sentences.
  3. "Change amount" on Unisex tops to ₹10,00,000 shows "over by ₹72,000" on the detail page. Season and department are disabled.
  4. The detail page lists the 5 counted orders with R1 values, newest first, and the meter sentence without "this order".
  5. Sourcing sees no "New budget" and no "Change amount", and the subtitle carries "Only the founder sets budgets."
  6. Empty store shows the §4.1 empty state.
- **Verify:** `cd apps/web && npx vitest run src/modules/buying/budgets src/shell` + std
- **Deps:** E12.1 (same developer).

### E12.3 Budget on the PO: form select, live meter, detail fact, over-budget send, acting user on the console (M)
- **Files:**
  - `apps/web/src/modules/buying/purchase-orders/budget-meter.tsx` (new)
  - `apps/web/src/modules/buying/purchase-orders/po-form.tsx:386-404` (pass `overBudget`), `:484` (Select + meter)
  - `apps/web/src/modules/buying/purchase-orders/po-detail.tsx:259` (Send with `overBudget`), `:266-274` and `:710` (`useActingUser()`), `:711-729` (Budget item)
  - own tests `po-budget.test.tsx`.
- **AC:**
  1. On a new PO, picking SS27 · Unisex tops with 300 × ₹500 at 5 % shows the R3 over sentence. Changing the qty to 200 updates it live to "2 % left".
  2. Save and send of the 300 m order gives status pending-approval with levels `[founder]` and the R4 history line. The 200 m order is sent at once.
  3. A PO with "No budget" behaves exactly as today (no meter, no extra line).
  4. Editing a sent PO shows the Budget select disabled with the R5 hint. Growing a sent, budgeted order over budget re-approves with the founder (R4).
  5. The detail page shows "Budget" as a link only when set, and the meter while draft or pending-approval.
  6. With an active delegation (founder → finance today), finance sees Approve on a founder-level PO. Approving records "{finance} for {founder}". Without the delegation, no buttons show.
- **Verify:** `cd apps/web && npx vitest run src/modules/buying/purchase-orders src/modules/approvals` + std
- **Deps:** E12.1, E12.2 (same developer: `links.ts` kind), E12.4 (`useActingUser`, merged first).

### E12.4 Delegation in the engine, delegation store and the settings section (M)
- **Files:**
  - `packages/domain/src/procurement/approvals.ts:63-84` (`byId`), `:86-95` (`ApprovalActor.actsFor`, `canDecide`), `:116-126` (`decide`), plus `DelegationSchema`, `delegationState`, `actsFor` (append)
  - `apps/web/src/modules/approvals/data.ts` (delegation repo, hooks, `useActingUser`)
  - `apps/web/src/data/seed/buying/approval-delegations.json` (new, `[]`)
  - `apps/web/src/modules/approvals/delegations-section.tsx` (new)
  - `apps/web/src/modules/settings/approvals-page.tsx` (render the section at the end)
  - own tests `packages/domain/src/procurement/approvals-delegation.test.ts`, `apps/web/src/modules/approvals/delegations-section.test.tsx`.
- **AC:**
  1. The R7 sentences come back from the schema as written.
  2. `delegationState` and `actsFor` follow the R8 date example (01-03 no, 01-04 yes, 01-10 yes, 01-11 no). An inactive delegator gives nothing.
  3. `canDecide` and `approve` follow R8: own role as today, a delegate decides, `by` = "{delegate} for {delegator}", `byId` set, history suffix " for {delegator}".
  4. R9: a delegate who submitted gets the first sentence. The same person on level 2 after level 1 gets the second. Both make `canDecide` false.
  5. All existing approval tests pass unchanged (no `actsFor` = old behaviour).
  6. The settings section lists, adds (toast per R7) and removes (confirm) delegations. The state pills follow R7. Non-founders see the list without buttons. The page still has exactly one table.
  7. `delegationRepo` is `enzi:v1:approval-delegations`.
- **Verify:** `cd packages/domain && npx vitest run src/procurement/approvals src/procurement/purchase-order-approval src/procurement/access && cd ../../apps/web && npx vitest run src/modules/approvals src/modules/settings` + dstd + std. Then the whole suite once (addendum 1), after E12.1's run.
- **Deps:** none. **First tool:** lines given.

### E12.5 Phone approval screen, home tile, Budgets in the menu, and the epic e2e (L)
- **Files:**
  - `apps/web/src/modules/handheld/approvals/approvals.tsx` (new)
  - `apps/web/app/(handheld)/m/approvals/page.tsx` (new, thin)
  - `apps/web/app/(handheld)/m/page.tsx:44-61` (Approvals tile after `MyTasks`)
  - `apps/web/src/shell/nav.ts:58` (`{ label: "Budgets", href: "/buying/budgets" }` after "Purchase orders")
  - `apps/web/e2e/e12-budgets-approvals.spec.ts` (new)
  - own test `apps/web/src/modules/handheld/approvals/approvals.test.tsx`, plus the §7 spec edits.
- **AC:**
  1. The founder sees the seeded pending orders at founder level (PO-IN-000220, PO-SG-000009) with "Level 1 of n · Founder". Sourcing sees "Nothing waits for your approval."
  2. Approve sends a one-level order and shows the toast. A two-level order shows "Approved. It moves to the next level." Reject with an empty reason shows "Say why you are rejecting it." Reject with a reason gives "Rejected. The order is back to draft."
  3. A double tap on Approve decides once (the button is disabled while saving).
  4. A finance delegate acting for the founder sees the card with " · for {founder}". A card for an order they submitted does not appear.
  5. A budgeted order shows the R3 sentence.
  6. The home tile shows for founder and finance, and for any active delegate. It is hidden for others and sits after My tasks. The Buying menu shows "Budgets" after "Purchase orders".
  7. e2e happy path:
     - the founder opens Budgets (Unisex tops 89 %) and adds SS27 · Men tops;
     - sourcing raises 300 m × ₹500 on SS27 · Unisex tops; the form shows "over by ₹22,000", Save and send waits for approval with the R4 history line;
     - the founder delegates to finance from today to today + 6;
     - finance approves on `/m/approvals`, and the PO is Sent with "for {founder}" in its history;
     - sourcing raises 200 m on the same budget, which goes straight out.
  8. e2e key refusals:
     - the duplicate budget sentence;
     - a delegation to the same person;
     - a last day before the first day;
     - sourcing sees Budgets read-only.
- **Verify:** `cd apps/web && npx vitest run src/modules/handheld "app/(handheld)/m" src/shell` + std. Then: `pnpm build && nice -n 19 pnpm e2e e2e/e12-budgets-approvals.spec.ts e2e/approvals.spec.ts e2e/e11-suggested-buys.spec.ts --workers=1`. Then the epic gate (whole suite once) and the Pages steps in `hand-off.md`.
- **Deps:** E12.4 (same developer). It also needs E12.1 merged for the budget sentence. The e2e waits for E12.2 and E12.3 to be merged.

### 6.1 Waves and balance (2 developers; S=1, M=2, L=3)
| Wave | Dev A | Dev B | Gate before next |
|---|---|---|---|
| 1 | E12.1 (M) | E12.4 (M) | both merged (whole-suite runs one after the other) |
| 2 | E12.2 (M) | E12.5 unit part (phone screen, tile, nav) | E12.2 merged |
| 3 | E12.3 (M) | E12.5 e2e, after E12.3 merges | epic gate, founder approval |

Points: **A 6** (E12.1, E12.2, E12.3) · **B 5** (E12.4, E12.5).

Wave 1 runs in parallel because the two stories share no file. B finishes E12.5's unit part in wave 2 and runs the e2e last.

**File ownership** (no file in both queues):
- **A:** `procurement/budget.ts`, `procurement/purchase-order.ts`, `buying/budgets/data.ts`, `budgets-page.tsx`, `budget-detail.tsx`, `seed/buying/budgets.json`, `seed/buying/purchase-orders.json`, `shell/links.ts`, the `/buying/budgets/**` routes, `purchase-orders/budget-meter.tsx`, `po-form.tsx`, `po-detail.tsx`.
- **B:** `procurement/approvals.ts`, `modules/approvals/data.ts`, `delegations-section.tsx`, `settings/approvals-page.tsx`, `seed/buying/approval-delegations.json`, `handheld/approvals/approvals.tsx`, the `/m/approvals` route, `(handheld)/m/page.tsx`, `shell/nav.ts`, `e2e/e12-budgets-approvals.spec.ts`, and the §7 handheld test edits.

**Cross-developer deps:**
- E12.3 (A) needs E12.4 (B): it imports `useActingUser` from B's `approvals/data.ts` and only reads it.
- E12.5 (B) needs E12.1 (A): it imports `budget.ts` and `budgets/data.ts` and only reads them. Its e2e needs E12.2 and E12.3 (A).

## 7. Spec changes (for the test writer; developers do not edit these)
The new home tile changes the exact link lists for the roles that hold `po.approve` (founder, finance). Add `const APPROVALS = ["Approvals", "/m/approvals"];` and change:
- `apps/web/app/(handheld)/m/page.test.tsx:25`: the founder expects `[RECEIVE, RECEIVE_GOODS, PUTAWAY, PICK, COUNT, APPROVALS]`. (E12.5)
- `apps/web/app/(handheld)/m/handheld.edge.test.tsx:121`: the founder row gains `APPROVALS` at the end. `:127`: the finance row becomes `[APPROVALS]`. Optionally, `:137-144` gains `expect(shown.includes("Approvals")).toBe(can({ role }, "po.approve"))`. (E12.5)

**Unchanged on purpose (checked):**
- `my-tasks.edge.test.tsx:148-149`: the tile renders after the My tasks section, so the first task link stays at index 5.
- `handheld.edge.test.tsx:182` (a warehouse user has no `po.approve`) and `:101` (the layout's only link is "Back to console"; the tile is on the home page, not the layout).
- `settings/approvals-page.edge.test.tsx:118`: delegations are `ListRow`s, so there is still one table.
- `shell/templates-nav.edge.test.ts:15-16`: "Budgets" sits after "Purchase orders", not in the Contracts → Reports slice. `nav.test.ts:104` (unique hrefs) holds.
- `e2e/approvals.spec.ts` and PO form, detail and approval tests: their POs carry no budget, so R4 never fires. Approval history texts and `by` are unchanged when nobody acts for someone else.
- Seeded pending POs PO-IN-000220 and PO-SG-000009 keep their approval state. Budget tags do not re-run approval.
- No access-matrix test changes: no permission is added.

**Web chunks for the per-story runs:** buying (budgets, purchase-orders), approvals, settings, handheld, shell. The epic gate runs the whole suite.

## 8. Founder questions (none blocking; the §2.5 defaults apply)
| # | Question | Demo default |
|---|---|---|
| FQ1 (Q8) | Who sets the open-to-buy budgets? | D1: the founder only. Everyone in Buying can see them. |
| FQ2 (Q8) | Budgets in rupees, in units, or both? Before or after GST? | D2: rupees, before GST. No units. |
| FQ3 (Q8) | When an order goes over budget, is it blocked, or does it wait for you? | D3: it waits for your approval. Nothing is blocked. |
| FQ4 | Must every PO name a budget, or only the ones you plan for (fabric for a season, for example)? | D4: optional. A PO without a budget is not checked. |
| FQ5 | Is season × department the right grid, or do you also want budgets by supplier or by month? | D4: season × department only. |
| FQ6 | May a delegate approve two levels of the same big order (for example yours and their own as finance)? | D6: no. Someone else decides the second level. |
| FQ7 | On the phone, do you also need templates and "Return for changes", or only Approve / Reject on orders? | D7: orders and work orders, Approve / Reject. |
| FQ8 | Should a delegate also see your waiting approvals in Needs attention on the console, or is the phone list enough? | The phone list and the order page are enough. Needs attention is unchanged. |

## 9. Retrospective
Approved by the founder 2026-12-19 as built, with every demo default (FQ1-FQ8). Built by track session B on `track/b-e12`; after the rebase on main, the main session ran the epic gate and merged it (origin/main 4308fd49).
- 5 stories in 3 waves (E12.1 and E12.4; E12.2; E12.3 and E12.5), plus the e2e spec, with at most 3 agents at once.
- Track checks after the rebase: domain 9,887, web importer folders 3,475 + 4,951, lint, typecheck, build and e2e 12/12. Main's epic gate: domain 9,917, every web chunk, lint, typecheck, e2e 13/13.
- Fix rounds: 1. In E12.1, an edge-test fixture typed `uom` as a plain string. The fixtures were retyped as `PoLine`, and E12.2 was rebased onto the fixed commit.
- Kept: commitment is derived live from POs, so there is no commitment store. `purchase-orders` stays v2 with optional `budgetId`/`withFounder`. Over budget routes to the founder and never hard-blocks. Delegation lives inside the approval engine (`actsFor`). Phone approval reuses the engine at `/m/approvals`.
- Deviations accepted: the e2e uses the seed's display names; the second e2e order uses the Men tops budget; the founder level of PO-IN-000220 was already approved in the seed.
- Follow-up: budget percentages use `Math.round(x / amount * 100)`, so floating-point error can show half a point low. To be fixed with E14 if small.
- Change: developers ran tests outside the lock slots until the briefs required the lock scripts. A heavy build ran out of memory and passed under the fair queue. A dead heavy-queue ticket blocked the queue until main removed it. The rebase on main moved the Buying menu pins (16 sub-pages, sidebar 18 links); main fixed them in 0c8dd878. Rebase track branches with `--onto` so a story is never replayed twice.
