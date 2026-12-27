# Epic E39 (Phase 7): Staff and payroll

Status: **approved by the founder 2026-12-27 with the default answers.** 10 stories, 22 points (S=1, M=2, L=3). This file is also the build spec (ADR-242).

**Goal.** Keep the staff list, mark who worked, and once a month work out the pay, approve it, put it in the books and print payslips. Only the founder and HR see anyone's salary.

## 1. What we have and what is missing
| Have today (checked in the code) | Missing |
|---|---|
| People who sign in, with one role each (`masters.ts:212`, `access.ts`) | An HR role, and a list of staff who may never sign in |
| Rights by role, some of them fixed (`FIXED_ACTIONS`) | A right for salaries |
| Journals posted once per key, refused in a closed month (`postJournals`, `money/data.ts:97`) | Accounts for salaries, for what we owe staff and for what we owe the authorities |
| Payment runs for suppliers, paid by Singapore (`payment-run.ts`) | A pay list. The supplier run cannot be used: finance prepares it and would see every salary |
| Account 6320 "Store staff salaries", typed by hand as an expense | A monthly payroll behind the figure |

**Two leaks this epic must close first.**
1. The audit trail copies the old and new value of every field (`local-store.ts`, `diff`). The auditor would read every salary there.
2. A journal line for a store with one employee is that person's salary. Finance and the auditor read journals.

## 2. What you will be able to do
1. Keep the staff list: company, place, job, type of employment, joining and leaving date.
2. Mark a month of attendance per place. HR corrects a mark or a missing punch, and the old one stays visible.
3. Record leave, approve it, and see what is left for the year.
4. Record travel, hotel, meal and local transport claims with a receipt photo, against a trip allowance that only you can raise.
5. Set each person's pay from a date, and keep PF and ESI rates with a date and "to confirm by the adviser".
6. Work out a month's payroll, change what needs changing, approve it, and record the payment.
7. Print payslips, download the pay list for the bank portal, and see what is owed to the authorities.

**Left out, and why**
| Left out | Why |
|---|---|
| Staff signing in to punch, ask for leave or see payslips | Needs a server and real accounts. HR or the store manager enters it |
| Punch machines, phone location, shifts, automatic overtime | HR has not shared the policy (answer 10.5). Overtime is typed as an amount |
| Working out tax on salary, professional tax and CPF | Each depends on facts we should not hold here (age, declarations) or on rules per state. They are typed per person |
| Government returns and forms, bonus, gratuity, final settlement, loans | Not in the discovery answers. The adviser or a payroll provider does them |
| Pay for the third country | The country is not decided (answer 1.1) |
| Per-visit inspectors in payroll | They send a bill, which the app already pays with TDS (E14, E20). See FQ3 |
| Hiring, appraisals, letters, documents | Not asked |

## 3. Privacy
This demo is a public page. The data sits in the visitor's browser, and anyone can sign in as any role. So roles show how it will work; they protect nothing.

| The demo never has a field for | It keeps instead |
|---|---|
| Aadhaar, PAN, UAN, ESI number, NRIC or FIN, passport | Nothing. The payroll provider or HR's own file holds them |
| Full bank account number | Bank name and last 4 digits, as for our own accounts (ADR-223) |
| Date of birth, home address, private phone or email, health, family | Nothing. Leave is "paid" or "unpaid", never "sick" |

- Seeds hold invented people only. No staff or pay record may carry the name of a real person, the founder included.
- The staff, claim and pay forms say: "Demo: use invented people and receipts only."
- Real staff data goes in only after there is a server with real sign-in. That is a separate decision (ADR-241).

**Who may do what** (new role `hr`, new areas Staff and Payroll, 5 new rights)
| Right | Founder | HR | Store manager | Others |
|---|---|---|---|---|
| See the Staff area | yes | yes | own store | no |
| `staff.manage`: staff records, corrections, decide leave, trips | yes | yes | | |
| `staff.team`: mark attendance, enter leave and claims, check claims | yes | yes | own store | |
| `trip.topUp`: raise a trip allowance (fixed) | yes | | | |
| See the Payroll area, `pay.manage`: pay, rates, make a run, payslips (fixed) | yes | yes | | |
| `pay.approve`: approve, cancel and mark paid (fixed) | yes | | | |

"Fixed" means the roles page cannot give it to anyone else. Finance and the auditor see payroll totals in the journals, never names.

## 4. Rules
| # | Rule | Source |
|---|---|---|
| R1 | Salaries and bank details: founder and HR only | Answer 10.6 |
| R2 | The audit trail records which pay field changed, by whom and when. Both values read "hidden" | R1; orchestrator |
| R3 | A salary line names a store only when at least two people in the run work there. All other pay goes in one line without a store. Journals, history and activity never carry a name with an amount | R1; V1 posts totals per cost centre |
| R4 | Types: full-time, contract, per visit. Per-visit people have no pay record and no attendance | Answer 10.3; FQ3 |
| R5 | A day is present, half day, absent or holiday when marked. Unmarked, it is leave if leave is approved, off on the weekly day off, else "not marked" | Orchestrator, simplest form |
| R6 | A mark with only an in time or only an out time is a missing punch. HR corrects it with a reason; both stay visible | Answer 10.8 |
| R7 | The store manager fills empty days. Changing a mark needs `staff.manage` and a reason. No day after today | Answer 10.8 |
| R8 | A month with an approved payroll is locked for attendance and leave. A mistake is put right by an amount in a later run | V1 |
| R9 | Leave counts working days only. Paid leave needs enough days left in the year April to March; unpaid leave does not | V1; FQ5 |
| R10 | The person who typed a claim cannot check it. A checked claim is paid with the next payroll, once | Answer 10.7; V1 |
| R11 | Every claim has a receipt photo. A foreign claim is converted at the rate on the claim date, and the rate is kept | Answers 10.10, 10.11 |
| R12 | Claims on a trip never go above its allowance plus top-ups. Submitted claims count, rejected ones do not | Answer 10.9; V1 |
| R13 | Pay is dated from the first of a month and never changed backwards into an approved month | V1; ADR-131 idea |
| R14 | Pay for the month = each part × paid days ÷ calendar days. Paid days = days employed less absent, unpaid leave and half of each half day | Orchestrator; FQ4 |
| R15 | PF and ESI rates are rows with a start date, a source and a status: to confirm, or confirmed with name and date. No rate is in the code | Founder's direction; V1 |
| R16 | Professional tax, tax on salary and CPF are typed per person and can be changed in the run | Section 2 |
| R17 | A run cannot be approved with a day not marked, a missing punch, a person without pay, a missing rate or a net below zero | V1 |
| R18 | One live run per company and month. It is worked out again at approval; if the figures changed, approval stops | Orchestrator |
| R19 | HR prepares, the founder approves. Approval posts at once; a closed month refuses on screen | ADR-224 pattern; FQ8 |
| R20 | With any unconfirmed rate, the journal carries the placeholder mark and the payslip says so | `Journal.placeholder` |

## 5. Money
Five system accounts, appended to `STARTER_CHART`. No test, seed or code uses these codes today.
| Code | Name | Type, sub-type | Use |
|---|---|---|---|
| 2450 | Salaries payable | liability, current-liability | Owed to staff. Also a control account |
| 2460 | Staff deductions payable | liability, current-liability | PF, ESI, professional tax, tax on salary, CPF; the line memo names which |
| 6700 | Salaries | expense, operating-expense | Pay for days worked, plus additions |
| 6710 | Employer contributions | expense, operating-expense | Our share of PF, ESI and CPF |
| 6720 | Staff travel and claims | expense, operating-expense | Claims paid with the run |

- **6320 stays** for what was typed before. Use one or the other for a month, never both.
- **Tax on salary goes to 2460, not 2170.** The TDS page lists supplier documents, and 2170 has to agree with it.
- **Each company pays its own staff** from its own bank. Only suppliers are paid by Singapore.
- **Paying the authorities** needs no new screen: match the bank line to 2460, or write a journal.

### Worked example (used by the tests)
**The percentages are invented for the test. They are not the legal rates.** November, 30 days. Asha earns basic 18,000 and allowance 12,000. She has 2 unpaid days. PF row: 10% and 10% on basic, on at most 20,000. ESI row: 1% and 2% on all pay, only when full monthly pay is at most 30,000. Typed: professional tax 150, tax on salary 500. Checked claim: 1,200.

| Step | ₹ |
|---|---|
| Basic 18,000 × 28 ÷ 30 | 16,800.00 |
| Allowance 12,000 × 28 ÷ 30 | 11,200.00 |
| **Earned** | **28,000.00** |
| PF 10% of 16,800: from pay, and from us | 1,680.00 + 1,680.00 |
| ESI on 28,000: 1% from pay, 2% from us (full pay 30,000 is within the limit) | 280.00 + 560.00 |
| Professional tax, tax on salary | 150.00 + 500.00 |
| Deducted: 1,680 + 280 + 150 + 500 | 2,610.00 |
| **To pay: 28,000 - 2,610 + 1,200** | **26,590.00** |

- Approve, dated 30 November: Dr 6700 28,000 · Dr 6710 2,240 · Dr 6720 1,200 · Cr 2450 26,590 · Cr 2460 4,850. Both sides 31,440.
- Paid: Dr 2450 26,590 · Cr the chosen bank account 26,590.

### Rates and facts for the adviser (no web access here, nothing below was checked)
| Row | Value | Where to check |
|---|---|---|
| PF: both shares, what pay counts, highest pay counted, admin charges | **to confirm by the adviser** | EPFO |
| ESI: both shares, pay limit, what happens when pay passes the limit mid-period | **to confirm by the adviser** | ESIC |
| Professional tax per state with a store or office | **to confirm by the adviser**, typed | Each state's tax department |
| Tax on salary, old and new regime | **to confirm by the adviser**, typed | Income Tax Department |
| CPF: both shares by age, pay limits; other Singapore levies | **to confirm by the adviser**, typed | CPF Board, IRAS |
| Rounding of each amount; dates each payment is due | **to confirm by the adviser** | As above |
| Minimum paid leave per state and in Singapore | **to confirm by the adviser** | State shop laws; Ministry of Manpower |

Seeded PF and ESI rows use the invented figures above, status "to confirm", source "Demo figure, not a legal rate".

## 6. Stories and stubs
`STD` below means: `cd ../.. && pnpm --filter @enzi/domain lint && pnpm --filter web lint && pnpm turbo run typecheck --concurrency=1`. Each verify starts at the worktree root. Thin route files, seeds, tests and one-line edits to `shell/nav.ts` do not count toward the five files. Web paths are under `apps/web/src/modules/`; new domain files are under `packages/domain/src/staff/`. Amounts are whole minor units, field names end in `Minor`.

### Amendments before the build (orchestrator, 2026-12-27; they win over the text below)
1. **Menu line and page land together.** The area guard works from the menu, so an address without a menu line is open to everyone. `/staff/payroll` sits under `/staff`: the first story that adds a page there also makes `areaForPath` answer `payroll`, not `staff`, for it and everything below it, with a test that a store manager is refused.
2. **Needs attention is one list for every role.** No item about staff may carry a name, a leave reason or an amount. An item says, for example, "A payroll run waits for approval" and links to it.
3. **Staff claims are numbered `EXP-0001`** and are called "staff claims" on screen. `CLM-` belongs to goods claims against suppliers and carriers (E31, E33).
4. **Chart pins** move from 45 to 50 system accounts and from 53 to 58 seeded (E25+E26 came first).
5. HR also holds `demo.reset`, as every working role does.

### E39.1 HR role, rights and hidden audit values (M, 2)
**Files:** `packages/domain/src/masters.ts` (`USER_ROLES`), `access.ts`, `apps/web/src/data/local-store.ts`; seed `users.json`.
- Role `hr` with one invented account. It sees Today, Needs attention, Staff, Payroll and Settings.
- Areas `staff` and `payroll`; the five rights of section 3. In `fixedProblem`, the area `payroll` and the three fixed rights answer "Only the founder and HR see salaries." or, for the founder's two, "Only the founder can do this."
```ts
// local-store.ts, beside NOT_AUDITED:
/** Stores whose values must not be readable in the trail (R2). The row keeps the field names; before and after read "hidden". */
const HIDDEN_VALUES = new Set(["staff-pay", "payroll-runs"]);
```
- Both `audit` and `saveAll` go through `trailWith`, so the change is in one place.
- Tests that pin 9 roles or users get the new count. Tests that list who holds an old right must pass unchanged.

**AC:** 1. The table in section 3, role by role. 2. The roles page cannot give Payroll or a fixed right to finance. 3. Create, update, remove and `saveAll` on a hidden store leave no amount in the raw stored trail. 4. Other stores are audited as before. 5. HR cannot open Money.
**Verify:** `cd packages/domain && npx vitest run src/access src/masters --maxWorkers=1 && cd ../../apps/web && npx vitest run src/data src/shell src/modules/settings app/sign-in --maxWorkers=1 && STD`
**Needs:** nothing.

### E39.2 Staff list and record (M, 2)
**Files:** `staff.ts` (new), `packages/domain/package.json` (export `./staff/*`), web `staff/{data.ts,list.tsx,record.tsx}` (new); seed `staff.json`.
```ts
export const STAFF_TYPES = ["full-time", "contract", "per-visit"] as const;
// Staff: number (EMP-0001), name, companyId, locationId, job, type, joinedOn, leftOn?, weeklyOff: 0-6[], paidLeaveDays (a year, typed). Nothing from section 3's left column.
/** Why this record cannot be saved: leaving before joining, a mill or factory as place, a place outside the company's country. */
export function staffProblem(s: StaffInput, places: readonly Location[]): string | undefined
/** Whether this user works with this person: founder and HR with everyone, a store manager with their own store. Same shape as `canCountAt`. */
export function inMyTeam(user, s: Pick<Staff, "locationId">): boolean
/** Employed on that day (both ends included). */
export function employedOn(s: Staff, date: string): boolean
```
- List: filters for place, type and "left", export. Leaving shows "Also switch off the sign-in in Settings, if there is one."
- Seed: 10 invented people: 8 in India (one contract, one per visit; two stores with 2 people, one store with 1), 2 in Singapore. No name of a demo user.

**AC:** 1. A store manager sees only their store and cannot edit. 2. The refusals. 3. A person who left stays in the list and in old payrolls. 4. No field from section 3's left column exists in the schema.
**Verify:** `cd packages/domain && npx vitest run src/staff --maxWorkers=1 && cd ../../apps/web && npx vitest run src/modules/staff src/shell src/data --maxWorkers=1 && STD`
**Needs:** .1.

### E39.3 Attendance (L, 3)
**Files:** `attendance.ts` (new), web `staff/attendance/{data.ts,page.tsx,day-dialog.tsx}` (new); seed for November 2026 with one missing punch.
```ts
// One row per person and month, id "<staffId>:2026-11": days: Record<"01".."31", Mark>.
// Mark: { status: "present" | "half" | "absent" | "holiday", in?, out?, by, at, was?: { status, in?, out?, by, at, reason }[] }   (was = what it replaced, oldest first)
export type DayStatus = Mark["status"] | "missing-punch" | "paid-leave" | "unpaid-leave" | "off" | "not-marked" | "not-employed";
/** One day by R5 and R6. Order: not employed, mark (missing punch first), approved leave, weekly off, else not marked. */
export function dayStatus(s: Staff, date: string, mark: Mark | undefined, leaves: readonly ApprovedLeave[]): DayStatus
export type MonthDays = { calendarDays: number; employed: number; unpaid: number; open: { date: string; why: "not-marked" | "missing-punch" }[] };
/** What payroll needs of a month. unpaid = absent + unpaid leave + 0.5 per half day. */
export function monthDays(s: Staff, month: string, marks, leaves): MonthDays
/** Sets or corrects a mark (R6, R7). Refused: after today, not employed, on approved leave, month locked (R8), a change without right or reason. */
export function markDay(row, date, next, ctx: Ctx, today: string, locked: boolean, reason?: string): Result<...>
```
- Month grid per place, one row per person. "Mark the rest present" fills one day's empty cells; "Holiday" marks the day for the whole place. Both save in one `saveAll`.
- `leaves` is an empty list until E39.4. `locked` is false until E39.8 passes the real value.

*Example:* in 10:02, no out: "missing punch", and payroll waits. HR enters out 19:05, "forgot to punch": present, and the first version still shows.

**AC:** 1. The example. 2. A store manager fills an empty day, cannot change one, and cannot reach another store. 3. Joining on the 10th gives 21 employed days in November. 4. Leap February. 5. "Mark the rest present" leaves weekly offs and existing marks alone. 6. Tomorrow is refused.
**Verify:** `cd packages/domain && npx vitest run src/staff --maxWorkers=1 && cd ../../apps/web && npx vitest run src/modules/staff src/shell --maxWorkers=1 && STD`
**Needs:** .2.

### E39.4 Leave (M, 2)
**Files:** `leave.ts` (new), web `staff/leave/{data.ts,page.tsx}` (new), `staff/attendance/data.ts`.
```ts
// Leave: number (LV-0001), staffId, from, to, kind: "paid" | "unpaid", note?, status: "asked" | "approved" | "rejected" | "cancelled", history.
/** Working days in the range: weekly offs and marked holidays are not counted (R9). */
export function leaveDays(s: Staff, from: string, to: string, marks): number
/** Paid days left in the leave year (April to March) that holds `date`; approved leave only. A range over 31 March counts in each year. */
export function leaveLeft(s: Staff, leaves, marks, date: string): number
/** Approve, reject (with a reason) or cancel. Approval is refused when days are short, overlap other approved leave, are already marked, or lie in a locked month. */
export function decideLeave(l: Leave, to: "approved" | "rejected" | "cancelled", facts, ctx: Ctx, reason?: string): Result<...>
```
- Anyone with `staff.team` enters it; `staff.manage` decides. The attendance grid reads approved leave; nothing is copied.

*Example:* 12 days a year, 9 taken. Friday to Tuesday with Sunday off is 4 days: refused, "Only 3 paid days are left; 4 are asked." Three days pass and leave 0.

**AC:** 1. The example. 2. Unpaid leave needs no days left and lowers pay. 3. Leave over 31 March splits. 4. A day already marked present blocks approval and is named. 5. Cancelling gives the days back.
**Verify:** as E39.3.
**Needs:** .3.

### E39.5 Claims and trips (L, 3)
**Files:** `claim.ts` (new), web `staff/claims/{data.ts,page.tsx,claim-form.tsx,trips-page.tsx}` (new). Reuses `buying/attachments.tsx`, `rateOn` and `convertUnits`.
```ts
// Trip: number (TRP-0001), staffId, purpose, from, to, allowanceMinor, topUps: { amountMinor, reason, by, at }[]
// Claim: number (EXP-0001), staffId, tripId?, date, kind: "travel" | "hotel" | "meals" | "transport", amountMinor, currency, rate, companyMinor, receipts: Attachment[], enteredBy, status: "submitted" | "checked" | "rejected", history
/** Allowance plus top-ups less claims submitted or checked, in the company's currency (R12). */
export function tripLeft(t: Trip, claims: readonly Claim[]): number
/** Builds a claim (R11): refuses no photo, a date after today or outside the trip, no rate on that date, the same person, date, kind and amount twice, or more than the trip has left. */
export function newClaim(input, facts, ctx: Ctx): Result<Claim>
/** Checks or rejects. Refused for the person who entered it, and for someone outside the team (R10). */
export function decideClaim(c: Claim, to: "checked" | "rejected", facts, ctx: Ctx, reason?: string): Result<...>
/** Founder only, with a reason. Always a new line, so the first allowance stays visible. */
export function topUpTrip(t: Trip, amountMinor: number, reason: string, ctx: Ctx): Result<Pick<Trip, "topUps">>
```
*Example:* allowance 40,000, claims 39,200. A claim of 2,000 is refused: "Only ₹800.00 is left on TRP-0001." After a top-up of 5,000 it is taken and 3,800 is left.

**AC:** 1. The example. 2. HR cannot top up. 3. A SGD claim by an India employee uses the rate of the claim date. 4. A rejected claim frees the allowance. 5. Whoever typed it cannot check it. 6. Two saves at once cannot pass the allowance together.
**Verify:** as E39.3.
**Needs:** .2.

### E39.6 Pay and rates (M, 2)
**Files:** `pay.ts` (new), web `staff/payroll/{pay-data.ts,pay-page.tsx,rates-page.tsx}` (new); seeds for pay and rates.
```ts
// Pay (store "staff-pay"): staffId, from (first of a month), basicMinor, allowances: { name, amountMinor }[], pf: boolean, esi: boolean,
//   professionalTaxMinor?, salaryTaxMinor?, cpfEmployeeMinor?, cpfEmployerMinor?, bankName?, bankLast4? (exactly 4 digits), reason
// Rate: code "pf" | "esi", from, employeePct, employerPct, on: "basic" | "all", maxBaseMinor?, onlyUpToMinor?, status "to-confirm" | "confirmed", confirmedBy?, confirmedOn?, source
/** The newest row that starts on or before the first of the month; undefined when there is none. */
export function inForce<T extends { from: string }>(rows: readonly T[], month: string): T | undefined
/** One contribution, both shares. {0, 0} when full monthly pay is above onlyUpTo. The base is what was earned, at most maxBase. Each share is rounded by itself. */
export function contribution(rate: Rate, i: { fullMinor: number; earnedBasicMinor: number; earnedAllMinor: number }): { employeeMinor: number; employerMinor: number }
/** Not from the first of a month, inside or before an approved month (R13), no reason, PF or ESI in Singapore, CPF in India, per-visit staff. */
export function payProblem(p: PayInput, s: Staff, lastApprovedMonth?: string): string | undefined
```
- Pay page: one row per person, "Set new pay from", and the earlier rows. Rates page: both rates with history, "Confirmed by the adviser" (name and date), and a warning while one is not.
- Both routes sit under `/staff/payroll`, so the area guard covers them. The staff record shows nothing about pay, for anyone.

**AC:** 1. The example's PF and ESI. 2. The limits exactly at, one paisa under and one over. 3. A raise from December leaves November alone. 4. A store manager who opens the address gets "no access". 5. A bank number of 5 digits is refused.
**Verify:** as E39.3.
**Needs:** .2.

### E39.7 Payroll run and journals (L, 3)
**Files:** `pay-run.ts` (new), `pay-journal.ts` (new), `finance/books.ts`, `finance/bank-account.ts` (2450 in `CONTROL_ACCOUNTS`); seed `accounts.json`.
```ts
export const DEDUCTIONS = ["pf", "esi", "professional-tax", "salary-tax", "cpf"] as const;
// Line: staffId, locationId, days: { calendar, paid }, basicMinor, allowances[], deductions: { code, employeeMinor, employerMinor, typed? }[], additions: { label, amountMinor, note }[] (may be negative), claims: { id, amountMinor }[], netMinor, unconfirmed
// Run (store "payroll-runs"): number (PAY-IN-0001), companyId, month, currency, status "draft" | "approved" | "paid" | "cancelled", lines, totals, history
/** One person's line, in the order of the worked example. `before` keeps typed deductions and additions when the run is worked out again. */
export function payLine(i: { staff; pay; rates; days: MonthDays; claims; month; before?: Line }): Line
/** Everyone employed in the month, except per visit, and what stops approval (R17), with names. Refuses a second live run (R18). */
export function buildRun(i, ctx: Ctx): Result<{ run: Run; problems: string[] }>
/** Founder only. Works the run out again and stops when it differs: "The figures changed since this was worked out. Check them again." */
export function approveRun(run: Run, i, ctx: Ctx): Result<Partial<Run>>
/** Paid needs an approved run; cancel needs a draft or approved run and a reason. */
export function closeRun(run: Run, to: "paid" | "cancelled", ctx: Ctx, i: { on?: string; reason?: string }): Result<Partial<Run>>
/** Claims in a run that is not cancelled. A claim is never marked by hand; it is free again when its run is cancelled. */
export function claimsInRuns(runs: readonly Run[]): ReadonlySet<string>

/** The approval journal: last day of the month, source "payroll", key "payroll:<number>:approve". Totals only (R3); zero lines are left out; placeholder by R20. */
export function approvalJournal(run: Run, storeIds: readonly string[], by: string, at: string): NewJournal
/** Dr 2450, Cr the bank account's ledger code; key "payroll:<number>:paid". */
export function paidJournal(run: Run, bankCode: string, on: string, by: string, at: string): NewJournal
```
Steps in `payLine`: 1. paid days = employed less unpaid. 2. each part × paid days × 2 ÷ (calendar days × 2), in whole numbers so half days are exact, rounded half up. 3. PF and ESI by `contribution`. 4. typed amounts from the pay record. 5. typed changes from `before` replace the worked-out ones. 6. net = earned + additions - employee shares + claims.
- Additions are part of 6700 and are not in the PF or ESI base; if the adviser says otherwise for one person, the amount can be typed.
- `payroll` needs no row in the lock table: a source it does not know counts as Money (`locks.ts`).
- Chart pins move from 45 to 50 system accounts and from 53 to 58 seeded.

**AC:** 1. The worked example to the paisa, both journals balanced. 2. A store with one person has no line of its own; two do. 3. Joined mid-month, left mid-month, half day, 28 and 31 days. 4. Each reason of R17 blocks approval and names the person or rate. 5. Working out again keeps typed amounts. 6. Singapore: CPF typed, no PF or ESI. 7. No name in any journal text.
**Verify:** `cd packages/domain && npx vitest run src/staff src/finance --maxWorkers=1 && cd ../../apps/web && npx vitest run src/modules/money/chart src/modules/money/opening src/modules/money/bank src/modules/money/journals --maxWorkers=1 && STD`
**Needs:** .3, .6.

### E39.8 Payroll screens (M, 2)
**Files:** web `staff/payroll/{data.ts,list.tsx,run.tsx,line-dialog.tsx}` (new), `staff/attendance/data.ts` (lock).
```ts
/** Saves an approval. One at a time: read fresh -> approveRun -> postJournals -> save the run. A second try after a failed save finds the journal by its key and only saves the run, when the lines are the same; otherwise it says to reverse that journal first. */
export function approve(runId: string, ctx: Ctx): Promise<Result<...>>
/** Refused when the approval journal was reversed by hand in Journals. The bank account must belong to the run's company (`companyPaidFrom`). */
export function pay(runId: string, i: { on: string; bankCode: string }, ctx: Ctx): Promise<Result<...>>
/** A draft is only marked. For an approved run the reversal (`reverseJournal`, on the run's own date) goes first; a closed month refuses. */
export function cancel(runId: string, reason: string, ctx: Ctx): Promise<Result<...>>
```
- List: company, month, people, total, status. New run: company and month.
- Run: one row per person, totals, a "To fix before approval" box with links, "Work out again". The dialog changes deductions and additions, each with a note.
- History says who did what, without amounts.

**AC:** 1. HR prepares and sees no Approve; the founder approves. 2. Closed or locked month: refused on screen and nothing saved. 3. Double click posts once. 4. Failure between journal and save heals on the second try. 5. Cancelling reverses the journal, frees claims and unlocks the month; a new run gets a new number. 6. A paid run cannot be changed or cancelled.
**Verify:** `cd apps/web && npx vitest run src/modules/staff src/modules/money/journals src/shell --maxWorkers=1 && STD`
**Needs:** .4, .5, .7.

### E39.9 Payslip, bank list and reports (M, 2)
**Files:** `pay-report.ts` (new), web `staff/payroll/{payslip.tsx,reports-page.tsx,run.tsx}`. Reuses `toCsv` and `downloadCsv` (`buying/reports/csv.ts`) and the print pattern of `tax-invoice-print.tsx`.
```ts
/** Rows for the bank portal: name, bank, last 4 digits, amount, reference. The full number is chosen in the portal, from its saved payees. */
export function bankList(run: Run, staff, pay): string[][]
/** What is owed to the authorities for a month: per deduction, from staff, from us, total. Approved and paid runs only. */
export function duesByMonth(runs: readonly Run[], companyId: string, month: string): { code: Deduction; employeeMinor: number; employerMinor: number }[]
```
- Payslip: company, person, month, days, pay, deductions, our contributions, claims, net, bank last 4. It says "Demo", and "Rates not confirmed by the adviser" where true.
- Reports, by company and month: pay per person, and dues. Both can be exported. Dues say "Pay these from Money > Bank and cash".

**AC:** 1. The payslip shows the worked example. 2. Drafts and cancelled runs have no payslip and are not in reports. 3. Dues add up to the 2460 credit of the run's journal. 4. The bank list adds up to 2450 and is offered only after approval. 5. A name starting with "=" is safe in the CSV. 6. A pay change later does not change an old payslip.
**Verify:** `cd packages/domain && npx vitest run src/staff --maxWorkers=1 && cd ../../apps/web && npx vitest run src/modules/staff src/modules/buying/reports --maxWorkers=1 && STD`
**Needs:** .8.

### E39.10 E2e and gate (S, 1)
**Files:** `apps/web/e2e/e39-staff-payroll.spec.ts` (new). Dates pinned with `page.clock`, as in `e2e/money-stock-ic.spec.ts`.
One run: the store manager marks a day; HR corrects the missing punch, approves unpaid leave and checks a claim; HR works out November; the founder approves and marks it paid; the payslip and the journals agree; finance finds the totals, no name, and no way into Payroll; the auditor sees "hidden".
**Verify:** `cd apps/web && pnpm build && pnpm e2e e39-staff-payroll roles money-roles sign-in e8-chart-store-pnl e9-opening-shrinkage-close e23-bank-reconciliation e24-controls --workers=1`, then the epic gate.
**Needs:** all.

## 7. Order
| Wave | Dev A | Dev B | Dev C |
|---|---|---|---|
| 1 | .1 (2) | | |
| 2 | .2 (2) | | |
| 3 | .3 (3) | .6 (2) | .5 (3) |
| 4 | .4 (2) | .7 (3) | |
| 5 | | .8 (2) | |
| 6 | | .9 (2) | |
| 7 | | | .10 (1) |
| Points | 9 | 9 | 4 |

- C has less because everything after wave 3 is one chain. With two developers, A also takes .5 and B takes .10 (12 against 10).
- `shell/nav.ts` gets one line from .2, .3, .4, .5, .6, .8 and .9. In wave 3 merge one at a time and rebase; no other file is shared inside a wave. `staff/attendance/data.ts` passes from .3 to .4 to .8, always one after the other.
- **With other epics:** E25+E26 also adds accounts and rights. Build E39 after it; then the chart counts above start from its numbers.
- **Smaller first version:** without E39.5 it is 19 points. Then claims stay with finance as direct expenses, and .7 and .8 get an empty claims list.

## 8. ADR candidates
1. Salaries have their own area, fixed to the founder and HR. Pay lives in separate stores, and the audit trail hides their values.
2. The public demo has no field for identity numbers, full bank numbers, birth dates or health.
3. Payroll posts at approval as totals. A store is named only from two people up. The supplier payment run is not used.
4. PF and ESI are dated rows with a confirmation; tax on salary, professional tax and CPF are typed.
5. New accounts 2450, 2460, 6700, 6710, 6720. Tax on salary stays out of 2170. Each company pays its own staff.
6. An approved month is locked; later corrections are amounts in a later run.

## 9. Questions for the founder (the default is used unless you say otherwise)
| # | Question | Default |
|---|---|---|
| FQ1 | Should payroll be worked out here, or by a payroll provider with only the totals entered here? | Here, as a simple version. No government returns |
| FQ2 | **Ask the adviser.** The rates, limits and rounding in section 5 | Invented demo figures marked "to confirm"; you can approve with them in the demo, with a warning |
| FQ3 | How are contract people and per-visit inspectors paid? | Contract: in payroll. Per visit: by their bill, with TDS |
| FQ4 | Is a day's pay the month divided by its calendar days, by 26, or by 30? | Calendar days |
| FQ5 | Leave: how many paid days, from which month, carried over? | Typed per person, April to March, not carried over |
| FQ6 | "A mix" for attendance: which places use a machine, a phone or a sheet? | All typed by the store manager or HR for now |
| FQ7 | Receipts: your answers say both "photo for every claim" and "receipt only above a set amount". Which one? | A photo for every claim |
| FQ8 | May you approve a run you prepared yourself? | Yes. Only you can approve, so a second person would block it |
| FQ9 | May the auditor see names and salaries? | No, totals only, as you answered in 10.6 |
| FQ10 | A store with one employee: hide the salary, or show it in the store's profit? | Hide. That store's profit then looks better than it is |
| FQ11 | Is the trip allowance a limit on claims, or cash paid per trip? | A limit |

A wrong default is costly for **FQ2** (wrong deductions), **FQ3** (wrong tax treatment) and **FQ4** (everyone's pay). **FQ1** decides whether E39.6 to E39.9 are needed at all, so please answer it first.

## 10. Known limits
- A company total still shows one person's pay when only one person is paid in that company, or when one person is left in the line without a store. With two people in a store, each can work out the other's.
- Rights in a browser demo are not security (ADR-229).
- Tax on salary is only as good as the typed amount. Nobody is reminded to change it.
- Entitlement to leave is a typed number; nothing checks it against the law.
