# Track B board: E20 TDS on purchases and job work

Integration branch `track/b-e20` (cut from origin/main 43aaa8bf) · plan `docs/bmad/epics/e20-tds.md` · ADR-187 to ADR-189
Planned 2026-12-22; founder approved with every default (FQ1-FQ10) 2026-12-22. E13 and E21 are merged and approved.

- E20.1 Domain TDS rules (Dev A) 90e28e92 [x]
- E20.2 TDS payable account 2170 (Dev B) cf5b42e4 [x]
- E20.3 TDS section on the supplier (Dev B) e94ccf9d [x]
- E20.4 Fix TDS at approval (Dev A) 8fe77842 [x]
- E20.5 Post TDS through the runner (Dev A) 1f17b622 [x]
- E20.6 Net TDS in payables and runs (Dev B) c1b3e5fd [x] (AC3 mark-paid checked in E20.7)
- E20.7 Jobber bills in payment runs (Dev B) 4792aa31 [x]
- E20.8 Quarterly TDS payable list (Dev A, moved for balance) 7e830bce [x]
- E20.9 Epic e2e and gate (Dev A) d1898ea8 [x] (track gate green 2026-12-23)

# Track B board: E21 transfer documents between own GSTINs + e-way bill fields

Integration branch `track/b-e21` (cut from origin/main 2fb92632) · plan `docs/bmad/epics/e21-gstin-transfer-ewaybill.md` · ADR-184 to ADR-186
Planned 2026-12-20; founder approved with every default (FQ1-FQ8) 2026-12-21. Merged to main d3f2d4ac; epic approved by the founder 2026-12-21. E13 is merged (b7121942) and approved. Track B is idle until the next epic.

- E21.1 Domain rules and the store (Dev A) ba69d790 [x]
- E21.2 Make, e-way bill, prepare-at-dispatch, printable page (Dev A) fe3a64e3 [x]
- E21.3 Gate both dispatch paths and link the invoice (Dev B) 78827a5b [x]
- E21.4 Tax invoice list and the overview link (Dev B) eb4942b7 [x]
- E21.5 Epic e2e and gate (Dev B) 6db9ff0e [x] (e2e 19/19 with e28, money-stock-ic, stock-transfers, stock-views, warehouse-roles, warehouse-transfers)
# Track B board: E13 payables controls

Integration branch `track/b-e13` (rebased onto origin/main 2fb92632) · plan `docs/bmad/epics/e13-payables-controls.md` · ADR-176 to ADR-183
E12, E14 and E28 are on main.

- E13.1 Invoice tolerance and duplicate check (Dev A) 6a67b95d [x]
- E13.2 Supplier credit note on our note: domain and posting (Dev B) 32380ba8 [x]
- E13.3 Supplier credit note screen and manual-settle guard (Dev B) af7fabec [x]
- E13.4 Advances: domain, store, runner source, PO card (Dev A) 23a6625e eb67c98b [x]
- E13.5 Credits in payment runs: advances and applied credits (Dev B) 55654a76 [x]
- E13.6 Apply a credit to an invoice, refunds, Payables credit actions (Dev B) 8cba16b7 [x]
- E13.7 Packing-list scan receipt on the arrival (Dev A) fc76810d [x]
- E13.8 Epic e2e and gate (Dev A) 3d8c2640 [x] (e2e: E13 2/2, money-payments 1/1 after fix round 1; e14, money-roles, warehouse-inbound, warehouse-roles 8/8)

## E23 Bank and cash with reconciliation (plan approved 2026-12-24; branch track/b-e23 from main 73de69cb)
- E23.1 Domain: accounts and transfers (Dev B) b5ff958e [x]
- E23.2 Domain: statement parsing (Dev A) 6cbc17ac [x]
- E23.3 Domain: matching and rules (Dev A) 3d95ecd6 [x]
- E23.4 Domain: reconciliation (Dev B) 5981bf1f [x]
- E23.5 Web: accounts list and form (Dev B) ee55c31f [x]
- E23.6 Web: transfers; expenses pay from own company's account (Dev B) d2684123 [x]
- E23.7 Web: account page and import (Dev A) 725d933b [x]
- E23.8 Web: match and "Needs you" (Dev A) 776251c9 [x]
- E23.9 Web: rules (Dev A) c2e94508 [x]
- E23.10 Web: reconcile (Dev A) fb98b271 [x]
- E23.11 Month-close row (Dev B) 8964001b [x]
- E23.12 E2E and epic gate (Dev B) 836a6b9c [x]
- PR 8 review fix: account with book entries keeps its company (Dev B) 673388bf [x]
