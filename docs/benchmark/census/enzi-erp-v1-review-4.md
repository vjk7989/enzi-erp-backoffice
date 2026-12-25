# Review 4: ENZI-ERP-V1 against our back office (2026-12-24)

Asked by the founder: "Out of 81, 78 are built. See if you can take things out of it and add it over here."
Read at their `main` of 2026-12-24 (requirement texts, no code run). Three read-only comparisons; rows marked **checked** were confirmed in our code by the orchestrator, the others rest on searches.

## What the 81 are
Rows of their release gate G2 (`docs/plan/gates.md` section 4; recount m, 2026-12-24: 78 done; SM10 test job, WB4 sign-in fix and RV6 review report left). They cover B1 procurement, B2 quality, B3 manufacturing, B4 logistics, E1 finance core and C1 stock support, plus portal, mobile, simulation, platform and review work. They are not 81 features. C2, C3, C4, D1, D3, D4, A2 and E2 have no "as built" text there: specification only.

## Faults this found in what we built
| # | Fault | Evidence | Size |
|---|---|---|---|
| 1 | A goods return to a supplier credits inventory in the books but moves no stock (**checked**) | `finance/post-buying.ts:270-295`; `buying/returns/data.ts` writes no movement | M |
| 2 | Replenishment ignores requested and picked transfers, so a rerun suggests the same need again (**checked**) | `stock/levels.ts:111-112` counts only "on-the-way" | S |
| 3 | A manual journal may post to control accounts (stock, payables, intercompany) (**checked**) | `finance/journal.ts:38-72`; bank lines already refuse them (`bankPostAccounts`, E23) | S |
| 4 | A wrong supplier invoice cannot be rejected; it can only be held and released (**checked**) | `procurement/supplier-invoice.ts:10,226-233` | S |
| 5 | A store-to-warehouse transfer lands as ready to sell, with no inspection (**checked**) | `stock/transfer.ts:206-219`; their RULE-C3-27 | S |
| 6 | Landed cost posted after goods are sold stays in inventory; no cost-of-sales correction | `finance/post-buying.ts:349-373`; their RULE-E1-19, 23 | M |

## Proposed epics (each needs the founder's approval)
- **E31 Stock and money fixes** (1 to 6 above).
- **E32 Quality control:** reason on hold and reject (B2-26); defect code list and defect report (B2-09, 44); corrective actions with owner and due date (B2-31, 32); 4-point fabric score (B2-07); supplier claim raised from rejected goods (B2-30, B1-12).
- **E33 Incoming shipments:** shipment with planned and actual dates and an expected-arrivals list (B4-01, 04, 12); required documents (B4-06); transit claim value and recovery (B4-05); lost parcel and courier claim (C4-12).
- **E34 Buying and making top-up:** supplier MOQ with round-up (B1-03); reason on every order change (B1-06); revised production date (B3-07); waste and yield per roll (B3-04, 05); return leftover fabric (B3-13).
- **E35 Store and sales top-up:** cash in and out during a shift (D3-28); margin by style, store and period (E1-49); monthly sales targets (A2-28); points pending until the return window ends (D4-19, 22); goodwill store credit with a cap (D4-09).

## Not proposed now
- Staff, attendance and payroll (E2), gift vouchers, export to Tally/Zoho/Xero, e-invoice number: specification only there, so nothing built to take; payroll is already our unplanned Phase 7; each is a founder decision.
- Portals, mobile and offline, carrier APIs, sign-in, row security, events, simulation: need a server.
- Batch genealogy and factory cartons: too heavy for a simple console.

## Our follow-ups that are already done
Scorecard measures (`procurement/supplier-performance.ts:54-82`), price-list lead days (`procurement/price-list.ts:18`), late-order attention item, and a screen for the customs owner change (`stock/inspection/customs-change.tsx`). MOQ round-up is still open.

**Correction (2026-12-25, E31 plan):** fault 6 is larger than written above. Landed cost never reaches cost of sales, even for sales made after it is posted, because posting and stock value build their cost events separately.
