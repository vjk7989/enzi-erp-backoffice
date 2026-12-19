# Track B board: E21 transfer documents between own GSTINs + e-way bill fields

Integration branch `track/b-e21` (cut from origin/main 2fb92632) · plan `docs/bmad/epics/e21-gstin-transfer-ewaybill.md` · ADR-184 to ADR-186
Planned 2026-12-20; founder approved with every default (FQ1-FQ8) 2026-12-21. E13 is on `track/b-e13` (e2e waits for browsers).

- E21.1 Domain rules and the store (Dev A) ba69d790 [x]
- E21.2 Make, e-way bill, prepare-at-dispatch, printable page (Dev A) fe3a64e3 [x]
- E21.3 Gate both dispatch paths and link the invoice (Dev B) 78827a5b [x]
- E21.4 Tax invoice list and the overview link (Dev B) eb4942b7 [x]
- E21.5 Epic e2e and gate (Dev B) 6db9ff0e [x] (e2e 19/19 with e28, money-stock-ic, stock-transfers, stock-views, warehouse-roles, warehouse-transfers)
# Track B board: E13 payables controls

Integration branch `track/b-e13` (cut from origin/main after E14) · plan `docs/bmad/epics/e13-payables-controls.md` · ADR-176 to ADR-183
E12 and E14 are on main. E28 is on `track/b-e28`.

- E13.1 Invoice tolerance and duplicate check (Dev A): green after 1 fix round, b-e13-1 2970abe6, awaits rebased check [.]
- E13.2 Supplier credit note on our note: domain and posting (Dev B) [ ]
- E13.3 Supplier credit note screen and manual-settle guard (Dev B) [ ]
- E13.4 Advances: domain, store, record-and-post, PO card (Dev A) [.]
- E13.5 Credits in payment runs: advances and applied credits (Dev B) [ ]
- E13.6 Apply a credit to an invoice, refunds, Payables credit actions (Dev B) [ ]
- E13.7 Packing-list scan receipt on the arrival (Dev A) [ ]
- E13.8 Epic e2e and gate (Dev A) [ ]
