# What ENZI-ERP-V1 and Bigcapital code can be reused here (2026-12-25)

The founder asked to take backend logic or code from ENZI-ERP-V1 ("the Cloudspears one") and use it here, and pointed to Bigcapital for finance.
Read at ENZI-ERP-V1 `f7c8d40` (2026-12-25). Rights: ADR-052 addendum 1 (V1) and ADR-074 (Bigcapital).

## Short answer
- **V1 code can be lifted only in small pieces.** In its four business packages, 99 of 398 files (6,754 of 101,826 code lines, about 7%) never touch the database. Most of those are logins, tokens, labels and file handling, not business rules.
- **V1's rules are the real value.** They are written in its requirement documents and are worth following. We rewrite them as small pure functions.
- **V1's database code does not fit.** The rest runs inside Postgres transactions, and part of the stock logic is SQL. This app has no server; it stores data in the browser.

| V1 package | Files | Code lines | Lines with no database use |
|---|---|---|---|
| supply-chain-qc | 148 | 46,954 | 1,079 (2%) |
| finance | 56 | 20,395 | 958 (4%) |
| inventory-logistics | 44 | 6,062 | 691 (11%) |
| core | 150 | 28,415 | 4,026 (14%) |

"No database use" is a text search for database calls and `await`, so it is an estimate.

## Code worth porting
| V1 file | What it does | Use here |
|---|---|---|
| `supply-chain-qc/src/qc/judgement.ts` (104 lines) | Current results, missing results, defect counts, suggested pass or fail with reasons | **Port in E32** |
| `supply-chain-qc/src/qc/defect-limits.ts`, `decimal.ts` | Compare defects with limits | **Port in E32** if our AQL code lacks it |
| `supply-chain-qc/src/shipments/customs-math.ts` | Spread duty and IGST over shipment lines | E33: use our `allocateUnits` instead; same job |
| `supply-chain-qc/src/procurement/agreed-dates.ts` | Agreed delivery dates | Look at it in E33 and E34 |
| `finance/src/landed-cost-shares.ts` | Largest-remainder split of a cost | **Already here** as `allocateUnits` (`packages/domain/src/finance/money.ts`) |
| `core/src/policy/*`, `core/src/permissions/registry.ts` | One register of settings and rights | We have rights in `access.ts`. A settings register only when an epic needs one. |

## Rules used in E31
| V1 rule | What it says | In E31 |
|---|---|---|
| RULE-E1-12 `reject_invoice` | Reason required, invoice ends cancelled, nothing posts | E31.6, same |
| DEC-307 | A cancelled invoice's number can be used again | E31.6, same |
| fn10 cost revaluation | Stock keeps the new cost only for units still held | E31.10, same method. V1 itself has **not** built the sold share yet. |
| RULE-B2-29 `return_to_supplier` | Rejected goods go back to that supplier | E31.1; we also allow held and ready stock (founder default) |
| RULE-C3-27 | A store return needs a reason and waits for inspection | E31.8 does the inspection; the reason moves to E35 |
| RULE-C3-06 | Reorder when stock plus incoming is at or below the minimum | E31.4 counts incoming stock. We still start from ready stock below the minimum, as approved. |

## Rules for the later epics
- **E32 Quality:** RULE-B2-07 (4-point fabric score), B2-26 (hold needs a reason and an owner), B2-29 (what happens to rejects), B2-31 (corrective action).
- **E34 Buying and making:** RULE-B1-34 (supplier scorecard), B3-10 (fabric issued = consumed + wasted + returned + left).
- **E35 Store and sales:** RULE-C3-27 reasons.

## Bigcapital (AGPL-3.0)
- **Average cost** (`InventoryAverageCostMethod.ts`): a running average in floating-point numbers. Ours is exact to the paisa, so there is nothing to port. A running average stays out of scope for E31.
- **Supplier credit** (`VendorCreditAccrualGL.ts`): Dr payable, Cr inventory at the credit note's price. We use the average cost and send the difference to 5100, so stock and books agree.
- **Manual journals:** it checks that lines balance, accounts exist and a contact is given. We already check the first two. It has no founder-only control accounts.
- **Landed cost:** sits in its `EE` (Enterprise) folder, which ADR-074 excludes. Not opened, not used.
- No Bigcapital code is copied, so no `LICENSE` or `NOTICE.md` is needed yet.

## Careful
This repo is public and V1 is private. Port only business rules and small calculations. Never copy its data, settings, security code or client details.
