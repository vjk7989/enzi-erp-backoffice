# Epic E36: Policies the founder can change

Status: **started 2026-12-25 on the founder's request (by voice): use ENZI-ERP-V1 as the reference for logic, decisions, admin and policies, and build it here with less and simpler code.** The scope below was set by the orchestrator. **4 stories, 5 points.** This file is also the build spec.

**Goal.** Business limits that are fixed in the code today can be seen in one place and changed by the founder, with a record of who changed what. Until someone changes a value, everything works as today.

## 1. What V1 does, and what we take
| V1 | Here |
|---|---|
| One register of policy keys, each with a plain name, a check and a default owner (RULE-X0-49) | **Take.** One list in one file |
| Change history | **Already here:** the audit trail records every stored change |
| "Placeholder until the adviser confirms" (RULE-E1-44) | **Take the idea:** each policy shows "Default" or "Changed by you" |
| Separate right to change policies | **Take:** `policy.manage`, founder only |
| Values per country, company, store, style and SKU | **Leave out.** One value for the whole company |
| Values that start on a future date, versions, feature flags | **Leave out.** No need today |
| Tax and statutory values | **Leave out.** They change with the law, and old entries must not move |
| Users, roles, rights, approval rules | **Already here** (E24 and Settings) |

## 2. The policies
| Key | Name on screen | Default | Replaces |
|---|---|---|---|
| `invoice.tolerancePct` | Invoice difference allowed (%) | 0.5 | `INVOICE_TOLERANCE.*.pct` |
| `invoice.toleranceInr` | Invoice difference allowed on rupee orders (₹) | 500 | `INVOICE_TOLERANCE.INR.abs` |
| `buying.overIssuePct` | Extra material a factory may get (%) | 5 | `OVER_ISSUE_PCT` |
| `buying.contractExpiringDays` | Warn before a contract ends (days) | 60 | `EXPIRING_DAYS` |
| `buying.claimWithinDays` | Claim on a delivery within (days) | 3 | `CLAIM_WITHIN_DAYS` |
| `stock.countDecideDays` | Decide on a stock count within (days) | 2 | `DECIDE_WITHIN_DAYS` |
| `selling.onlineBuffer` | Pieces kept back from the website | 2 | `ONLINE_BUFFER` |
| `selling.returnWindowDays` | Customer returns accepted for (days) | 15 | `RETURN_WINDOW_DAYS` |
| `selling.deliveryAttempts` | Delivery attempts before return | 3 | `MAX_ATTEMPTS` |
| `selling.shipWithinDays` | Ship a paid order within (days) | 2 | `SHIP_SLA_DAYS` |
| `selling.rupeesPerPoint` | Rupees spent for one loyalty point | 100 | `LOYALTY_RULES.rupeesPerPoint` |
| `money.overdueCriticalDays` | Overdue bill turns critical after (days) | 30 | `OVERDUE_CRITICAL_DAYS` |

**Safe on purpose:** each is read when a decision is made or a list is shown. None is read again when old entries are posted. Values that would change old books stay fixed: what a point is worth, gateway fees, TDS, GST and the e-way bill limit.

## 3. Stories

### E36.1 Policy register (S)
**Files:** `packages/domain/src/policy.ts` (new), its `exports` line in `packages/domain/package.json`, `packages/domain/src/access.ts` (one action), `apps/web/src/data/policies.ts` (new).
```ts
// packages/domain/src/policy.ts : the whole module, about 50 lines
type Def = { label: string; hint: string; unit: "%" | "days" | "₹" | "pieces" | "attempts"; default: number; min: number; max: number; decimals?: number };
/** Every business limit the founder can change. Add a row only when a screen or rule reads it. */
export const POLICIES = { "invoice.tolerancePct": { … }, … } as const satisfies Record<string, Def>;
export type PolicyKey = keyof typeof POLICIES;
/** Where changed values come from. With no source, the defaults apply. Same pattern as setOverrideSource in access.ts. */
export function setPolicySource(read: () => Readonly<Partial<Record<PolicyKey, number>>>): void
/** The value in force now. A stored value that fails its check is ignored. */
export function policy(key: PolicyKey): number
/** One sentence when the value is not allowed; undefined when it is fine. */
export function policyProblem(key: PolicyKey, value: number): string | undefined
```
- `apps/web/src/data/policies.ts`: copy the shape of `role-permissions.ts`. Store `enzi:v1:policies`, rows `{ id: key, value }`, cached synchronous read, `setPolicySource(...)` at load.
- `savePolicy(key, value, user)`: needs `policy.manage`, then `policyProblem`. **A value equal to the default removes the row.** Returns a sentence when refused.
- `usePolicies()` for screens. "Reset demo data" must clear it; check how the rights store does this and do the same.

**AC**
1. With nothing stored, `policy(key)` returns the default for all 12 keys.
2. Unreadable storage, an unknown key or a value out of range gives the default and never throws.
3. Only the founder can save; refusals change nothing. Each change is in the audit trail.
4. A new value applies at once, without a reload.

**Verify:** `cd packages/domain && npx vitest run src/policy src/access --maxWorkers=1; cd ../../apps/web && npx vitest run src/data src/modules/settings --maxWorkers=1`, then both lints and the typecheck.

### E36.2 Policies page (S)
**Files:** `apps/web/app/(console)/settings/policies/page.tsx` (new), `apps/web/src/modules/settings/policies-page.tsx` (new), one card on the settings page.
- One table from `@enzi/ui`: name with hint, value with unit, "Default" or "Changed", Edit. Dialog with one number field, "Use the default" and Save.
- Everyone who sees Settings can read it. Only the founder sees Edit.

**AC:** 1. All 12 rows come from `POLICIES`; no list is typed twice. 2. A wrong value shows its sentence in the dialog. 3. "Use the default" restores it. 4. Other roles see no Edit button.

**Verify:** `cd apps/web && npx vitest run src/modules/settings app/\(console\)/settings --maxWorkers=1`, lint, typecheck.
**Deps:** E36.1.

### E36.3 Use the policies (M)
Replace each constant in section 2 with `policy("…")` **where it is read**, and delete the constant. No new parameters.
- Sentences that name the number must show the current value ("Returns are accepted for 20 days…").
- The invoice band for other currencies keeps its fixed amounts; only the percent and the rupee amount become policies.
- Screens that show a value re-render after a change (they read through a hook or on render; no reload).

**AC:** 1. With defaults, no existing test number changes. 2. For each of the 12, one test shows that a changed value changes the result. 3. No removed constant is left in the code. 4. A posted journal, saved invoice status or earned points do not change when a policy changes.

**Verify:** the folders touched under a light slot; the whole suites in E36.4.
**Deps:** E36.1; **E31.1 and E31.6 merged** (same files).

### E36.4 E2e and gate (S)
One e2e: the founder changes the return window to 20 days; a return on day 18 is accepted; "Use the default" refuses it again; finance has no Edit button. Then the epic gate.
**Deps:** all.

## 4. Less code than V1 (check in review)
- V1's policy engine, without its settings screens and key lists, is about 980 lines. Target here: **under 200 new lines** for E36.1 and E36.2 together, tests not counted.
- E36.3 should add almost nothing: a constant goes, a call comes.
- No new dependency, no new pattern, no option that no story uses.

## 5. Out of scope
Values per store or company, future dates, tax values, moving approval rules or book settings here, policies for E32 to E35 (each epic adds its own rows when it needs them).

## 6. Retrospective
(Empty until built and approved.)
