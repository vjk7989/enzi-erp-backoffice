# Inventory benchmark: what leading ERPs offer, and what ENZI should add

Compiled 2026-12-10. Research only, no app code. Feeds Phase 2 "Stock" (docs/plan.md, ADR-032).
ENZI context: Indian D2C apparel brand, 4 stores + 1 warehouse (Bhiwandi), factories abroad, stock owned by two companies (Singapore on paper, India), one append-only ledger, 7 stock states.

How to read: "ENZI plan" = **planned** (already in Phase 2 plan.md / ADR-032), **missing** (not planned), **N/A** (does not apply to ENZI). Source keys `[O1]` etc. are listed in section 6.
Evidence caveat: official pages were read as full text returned by `agent-reach web search`; direct fetching was blocked or rate-limited (section 6.3). "n/r" in a matrix = not read, not "absent".

---------------------------------------------------------------------
## 1. Sub-module map (inventory)
---------------------------------------------------------------------

```
INVENTORY
├─ 1 Item master
│   ├─ style → colour → size → SKU (variants / size-colour matrix)        ENZI: planned S2.1.1
│   ├─ units of measure, pack/carton sizes, barcodes (item, GS1)          ENZI: barcodes undecided (6.4)
│   ├─ tracking mode: none / lot-batch / serial / piece-level             ENZI: lot id missing on ledger (see P1-3)
│   ├─ negative-stock policy per item (ignore / warn / stop)              ENZI: missing (P1-4)
│   └─ categories, HSN, MRP, cost, min/max defaults                       ENZI: planned
├─ 2 Locations
│   ├─ company → site/warehouse → zone → rack → bin                       ENZI: planned S2.1.2
│   ├─ storage category (capacity, mixed/empty-only bins)                 ENZI: missing (warehouse.md)
│   └─ system locations: in-transit, packet, reserve, scrap, take-back    ENZI: in-transit planned as a state
├─ 3 Stock states / statuses (available vs unavailable, quality, blocked) ENZI: planned (7 states, ADR-032)
├─ 4 Stock moves (ledger / goods movements / inventory transactions)
│   ├─ receipt, issue, internal move, bin move                            ENZI: bin-move missing (P1-2)
│   ├─ state change, owner change, reversal                               ENZI: planned
│   └─ void / reverse with reason + typed confirmation                    ENZI: reversal planned, UI for it missing (P2-2)
├─ 5 Transfers between places
│   ├─ request → pick → dispatch → in-transit → receive                   ENZI: planned S2.2.2
│   ├─ short / damaged / excess on receipt, resolve the difference        ENZI: planned
│   └─ tracking number / courier timeline on transfer                     ENZI: missing (P3)
├─ 6 Adjustments (reason, account, approval, draft → adjusted)            ENZI: planned S2.2.3
├─ 7 Counts
│   ├─ plan, freeze snapshot, count sheet, variance, approve, recount     ENZI: planned, recount missing (P1-1)
│   ├─ cycle count schedule (per location frequency in days)              ENZI: weekly/quarterly planned, scheduler missing (P2-4)
│   └─ continuous scan reconciliation (no wall-to-wall)                   ENZI: N/A for now
├─ 8 Valuation and costing
│   ├─ standard / average / FIFO, perpetual vs periodic                   ENZI: accounting view planned; method undecided (P2-5)
│   ├─ landed cost allocation (freight by weight, duty by value)          ENZI: missing, required by 5.6 (P2-1)
│   └─ COGS provisional / final, inventory closing                        ENZI: Finance module
├─ 9 Replenishment
│   ├─ min/max per item per location, order-up-to, multiples              ENZI: planned S2.3.1 (multiples missing, P2)
│   ├─ auto vs manual (suggest list) triggers                             ENZI: suggest list planned
│   ├─ allocation by sales rank, store redistribution, coverage           ENZI: best-seller first planned; redistribution P3
│   └─ demand forecast, assortment, size-curve planning                   ENZI: later
├─ 10 Reservations and availability
│   ├─ reservation per order, hierarchy of levels, reserve at confirm     ENZI: reserved state planned
│   ├─ sellable = on hand - reserved - held - buffer                      ENZI: planned (2-unit online buffer)
│   └─ availability explanation (why is this not sellable)                ENZI: partly planned (P1-5)
├─ 11 Traceability (lot/serial genealogy, forward and backward)           ENZI: later, but lot id on ledger is P1-3
├─ 12 Inquiry views (on-hand by site/warehouse/location/batch/status)     ENZI: planned S2.2.1
└─ 13 Reports (on hand, movements, ageing, valuation, in-transit, stock cover, negative stock)
                                                                          ENZI: 5 planned S2.3.3; ageing/cover missing (P2)
```

---------------------------------------------------------------------
## 2. Main flows
---------------------------------------------------------------------

### 2.1 Receipt to sellable (what each product does, merged with ENZI states)
```mermaid
flowchart LR
  PO[Purchase order / ASN] --> R[Receipt posted]
  R -->|ledger: receipt, state awaiting-inspection, owner Singapore| QC{QC release}
  QC -->|pass| READY[ready]
  QC -->|hold| HELD[held]
  QC -->|reject| REJ[rejected]
  HELD -->|release by qc only| READY
  REJ --> RTV[return to supplier]
  READY -->|owner-change at customs, no movement| READY2[ready, owner India]
  READY2 --> PUT[bin putaway, bin-move]
```
Odoo: receipt validate then putaway rules [O14]. SAP: quality-inspection stock type then unrestricted [S6, S8]. NetSuite: status "Inspection" unavailable then "Good" [N1]. D365: inventory status Blocked at arrival, changed at putaway [D5]. ENZI uses one ledger with state as a dimension, so there is no document per step, only paired movements.

### 2.2 Store replenishment
```mermaid
flowchart LR
  MM[min/max per SKU per store] --> SUG[suggestion: qty to max]
  SUG -->|from warehouse sellable only| ALLOC[allocate; scarce goes to best seller]
  ALLOC --> TR[transfer Requested]
  TR --> PICK[Picked] --> DISP[Dispatched: on-the-way at destination]
  DISP --> RCV[Received by store scan]
  RCV -->|all matched| CLOSED[Closed]
  RCV -->|short| DIFF[Resolve the difference: found / claim courier / write off]
  DIFF --> CLOSED
```
Odoo reordering rules create RFQ/MO from min/max, manual rules only suggest on the replenishment report [O1, O2]. LS Central adds allocation plans, store stock redistribution and capacity/coverage [L1]. Zoho transfer order: Initiate transfer then In-Transit then manual Receive, with courier tracking timeline [Z2]. Ginesys: Advice, Packet, Transfer, GRN with Received/Damaged/Short/Excess [G].

### 2.3 Count and correct
```mermaid
flowchart LR
  PLAN[Count plan: place, section, date] --> FREEZE[Freeze: snapshot book qty]
  FREEZE --> COUNT[Count sheet by bin/section, scan]
  COUNT --> VAR[Variance vs snapshot]
  VAR -->|small / matched| APP[Approve]
  VAR -->|unmatched| RECOUNT[Reject and recount]
  RECOUNT --> COUNT
  APP --> COR[count-correction movements]
  VAR -->|moved during count| FLAG[flag suspected transactions]
```
SAP: phases create document, count entry, analyse with recount (new document referencing the first), clear difference; posting block while counting [S7]. Zoho: counts assigned to a user, submitted from mobile, approver sees Matched/Unmatched and a variation badge listing transactions during the count, approve with reason or reject and schedule another count [Z3]. Odoo: per-location "Inventory Frequency (Days)", next date auto-set after the adjustment [O5, O6]. Ginesys: activate plan = snapshot, Verify/Update Stock Positions [G].

### 2.4 Landed cost
Receipt, then vendor bill lines marked "landed cost" are split over receipt lines by Equal / Quantity / Current cost / Weight / Volume and revalue the stock [O7]. ENZI 5.6 asks for "freight by weight, duty by value", which maps exactly to two Odoo split methods.

---------------------------------------------------------------------
## 3. Feature matrix
---------------------------------------------------------------------
Y = documented in source read. "-" = not offered or not documented in the page read. n/r = not read.

| # | Feature | Odoo | SAP S/4 IM/EWM | NetSuite | D365 SCM | Zoho Inv. | Ginesys | LS Central | Unicommerce / Increff | ENZI plan |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Item variants / attribute-rich SKU | n/r | n/r | n/r | n/r | n/r | Y item per size + article group [G] | n/r | Y attribute-rich SKUs [I2] | planned |
| 2 | Lot / batch tracking | Y [O8] | Y batch [S6] | Y lot in bins [N3] | Y batch on-hand [D9] | Y batch adjust [Z1] | Y batch [G] | n/r | Y [I1] | missing on ledger (P1-3) |
| 3 | Serial / piece-level tracking | Y [O9] | Y | Y [N3] | n/r | Y [Z1] | Y serial (out only) [G] | n/r | Y piece serial [I1], item trace [U3] | N/A (SKU-level for now; barcode undecided 6.4) |
| 4 | Stock states with available flag | - (via locations) | Y unrestricted / QI / blocked [S6][S8] | Y custom statuses, available or not [N1] | Y statuses, blocking flag [D5] | - | partial: IN TRANSIT/PACKET/RESERVE [G] | n/r | Y "bad inventory" via QC [U1] | planned (7 fixed states; no admin-defined) |
| 5 | Location hierarchy to bin | Y sublocations [O14] | Y plant/storage loc/warehouse no. [S8] | Y bins, advanced bin [N3] | Y site/warehouse/location/LP [D6] | warehouse only [Z2] | site + stock point [G] | n/r | Y bin-level [I1] | planned |
| 6 | Move inside one place (bin/zone move) | Y internal transfer [O15] | Y warehouse task [S4] | Y bin transfer, putaway [N2] | Y [D1] | - | Y stock point transfer, no void [G] | n/r | Y putaway list [U1] | missing (P1-2) |
| 7 | Between-place transfer with in-transit | n/r | n/r | Y basic transfers [N2] | n/r | Y Initiate, In-Transit, Receive [Z2] | Y Advice/Packet/Transfer/GRN [G] | Y transfer orders [L1] | n/r | planned |
| 8 | Courier tracking on transfer | - | - | - | - | Y AfterShip timeline [Z2] | - | - | - | missing (P3) |
| 9 | Short/excess/damaged on receipt | Y backorder Ask/Always/Never [O15] | n/r | n/r | n/r | manual receive [Z2] | Y Received/Damaged/Short/Excess [G] | n/r | n/r | planned (resolve the difference) |
| 10 | Adjustment with reason + account | Y [O6] | via physical inventory [S7] | Y adjustment/worksheet [N2] | n/r | Y reason, account, draft/adjusted, value mode [Z1] | partial, no reason list [G] | n/r | n/r | planned (reason picklist, HO only) |
| 11 | Value-only adjustment | n/r | n/r | n/r | n/r | Y [Z1] | - | n/r | n/r | N/A (ledger is quantity; cost via landed cost) |
| 12 | Count with freeze snapshot | Y [O6] | Y posting block [S7] | Y count then approve auto-adjusts [N2] | Y cycle counting work type [D1] | Y [Z3] | Y activation snapshot [G] | n/r | Y continuous scan [I1] | planned |
| 13 | Recount / reject with new count | - | Y recount doc [S7] | n/r | n/r | Y reject then schedule [Z3] | Y reset count [G] | n/r | n/r | missing (P1-1) |
| 14 | Variation badge "moved during count" | - | posting block instead [S7] | n/r | n/r | Y [Z3] | - | n/r | n/r | missing (P1-1) |
| 15 | Cycle-count frequency per location | Y days per location [O5] | Y cycle counting [S8] | n/r | n/r | Y schedule + remind [Z3] | no recurrence [G] | n/r | n/r | partly planned (weekly/quarterly, no scheduler) |
| 16 | Valuation methods | Y Standard/AVCO/FIFO [O11] | Y qty and value per movement [S6] | n/r | n/r | cost price on adjustment [Z1] | FIFO/LIFO/WAC named; provisional/final COGS [G] | n/r | n/r | accounting view planned, method undecided |
| 17 | Perpetual vs periodic valuation | Y [O11][O12] | Y auto account determination [S6] | n/r | n/r | n/r | Y monthly closure [G] | n/r | n/r | Finance module |
| 18 | Landed cost allocation | Y split Equal/Qty/Cost/Weight/Volume [O7] | n/r | n/r | n/r | n/r | partial (last landed cost) [G] | n/r | n/r | missing (P2-1) |
| 19 | Min/max reordering | Y per product per location, multiple qty, auto or manual [O1] | n/r | n/r | Y replenishment via location directives [D2] | n/r | not documented [G] | Y automatic replenishment, package sizes [L1] | Y store-SKU planning [I3] | planned |
| 20 | Allocation to stores / redistribution / coverage | - | - | - | - | - | - | Y allocation plans, redistribution, coverage [L1] | Y size-curve, store transfers [I3] | best-seller first planned; rest P3 |
| 21 | Reservation levels (hierarchy) | Y reservation method per op type [O15] | Y reserved stock [S6] | via status [N1] | Y hierarchy site..license plate [D6][D8] | n/r | RESERVE stock point [G] | n/r | allocation then Fulfillable [U3] | planned (reserved state) |
| 22 | On-hand by many dimensions, mobile view | Y [O8] | Y [S6] | Y subtabs bin/number/status [N3] | Y on-hand list, mobile workspace [D7][D9] | n/r | stock-point-wise report [G] | n/r | Y bin-level [I1] | planned (Where it is) |
| 23 | Negative stock policy | - | - | Y negative inventory report [N2] | - | - | Y Profile/Ignore/Warning/Stop [G] | n/r | n/r | missing (P1-4) |
| 24 | Traceability report forward/back | Y [O8] | Y batch [S6] | n/r | n/r | n/r | partial [G] | n/r | Y [I1] | later |
| 25 | Stock ageing / season-end markdown view | n/r | n/r | n/r | n/r | n/r | Y 30/60/90 [G] | n/r | Y seasonal [I3] | missing (P2-3) |
| 26 | Void / reverse with reason and typed confirm | n/r | n/r | n/r | n/r | n/r | Y [G] | n/r | n/r | reversal movement planned; UI missing (P2-2) |

---------------------------------------------------------------------
## 4. Screenshot index (inventory)
---------------------------------------------------------------------
Only 3 inventory UI images could be saved (docs pages could not be fetched; image URLs guessed from vendor CDN patterns, 3 of ~15 hit). All under `G:\enzi-erp-backoffice\sources\benchmark\img\inventory\` (gitignored, vendor docs images, internal reference only).

| File | Shows | Pattern worth borrowing |
|---|---|---|
| `zoho-quantity-adjustment.png` | New Adjustment form: mode (Quantity/Value), date, account, **reason** (required), warehouse, description, one line with Quantity Available, **New Quantity on hand**, Quantity Adjusted (auto -2), prices; buttons Save as Draft / Convert to Adjusted | Type the counted number, the delta computes itself; draft then convert. Maps to ENZI `/stock/adjustments` with reason picklist. |
| `zoho-transfer-order-new.png` | New Transfer Order: source and destination warehouse with address, swap button, line shows **Source Stock vs Destination Stock** next to transfer qty; "Initiate transfer" vs "Transfer and Receive" | Show both sides' stock on the line when requesting a transfer (helps min/max decisions). Two-button split for "send now" vs "instant move". |
| `zoho-items-value-adjustment.png` | Value adjustment form (downloaded by filename, not opened) | Not recommended for ENZI. |

Related images saved by other benchmark tasks (not viewed here, named by file): `sources/benchmark/img/finance/odoo-integrating-landed-costs-landed-cost-product.png`, `...-checkboxes.png`, `...-journal-entry.png` (Odoo landed cost setup, relevant to P2-1).

Not available as images: Odoo reordering rule list, cycle-count grid, D365 on-hand list, SAP physical inventory. Describe from text in sections 2 and 5.

---------------------------------------------------------------------
## 5. Recommended additions for ENZI (inventory)
---------------------------------------------------------------------
Roles: founder, sourcing, designer, qc, finance, warehouse, store, auditor (store = store manager, new in S2.1.2).
Ledger movement fields as in ADR-032: {at, skuId, locationId, binId?, state, ownerId, qty ±, kind, reason, refType, refId, by}.

### P1 (demo or required by ENZI answers)

**P1-1 Count: recount and "moved during count" flag** (6.6, 11.2; Zoho [Z3], SAP [S7])
- Screens: `/stock/counts/<id>` variance table with a Matched/Unmatched chip per line; actions Approve, **Reject and recount** (creates a child count for only the rejected lines); a "N movements since freeze" badge per line that opens a side panel listing ledger movements for that SKU/place after freeze time.
- Statuses: Planned, Counting, Submitted, Review, Recount-requested, Approved, Cancelled (Zoho: Yet to start / In progress / Pending approval / Completed / Cancelled).
- Roles: store counts and submits; warehouse counts at Bhiwandi; finance or founder approves; auditor read-only.
- Ledger: no movement until Approve. On approve one `count-correction` movement per differing SKU×bin×state, `refType=count`, reason "Stock taking results". Recount posts nothing. The "moved since freeze" panel is a pure ledger query (movements with at > freeze and same sku/place), no new storage.

**P1-2 Bin move (move inside one place)** (6.3 rack and bin; NetSuite bin transfer [N2], Ginesys SPT [G])
- Screen: `/stock/moves/new` "Move within a place": from bin, to bin, scan SKUs, qty; shows available vs updated qty before posting (Ginesys). Reverse by a new swapped move, never void.
- Roles: warehouse, store. Statuses: Draft, Posted.
- Ledger: paired movements `kind=bin-move`, qty -n at (place, bin A) and +n at (place, bin B), same state and owner, one `refId`. Add `bin-move` to the Movement kinds (currently missing in S2.1.3). Must reject same-bin and unavailable states (held/rejected cannot be moved by store role).

**P1-3 Optional `lotId` on Movement (production batch / roll)** (Selvedge p8 roll-to-garment trace; Odoo lots [O8], Increff piece trace [I1])
- Not a screen yet. Add nullable `lotId` to Movement now because an append-only ledger cannot be back-filled later. Balances may group by lot but the first views ignore it.
- Roles: sourcing and qc set it at receipt; everybody reads. Ledger: receipt movements carry `lotId = supplier batch`; transfers copy it. Later screen: "Trace" action already planned in the Lookbook side panel.

**P1-4 Negative-stock guard** (Ginesys per-item policy [G]; plan principle "last unit safe", Selvedge p8)
- Rule, no screen: a posting that would make any SKU×place×state balance below zero is rejected with a clear message, except `opening` and `reversal` kinds. Single global setting (Stop), not per item (YAGNI).
- Roles: applies to all. Tests: concurrent last-unit transfer, replayed movement id (idempotent).

**P1-5 Availability explanation on the SKU page** (D365 on-hand list and reservations [D6][D7]; NetSuite status flag [N1])
- Screen: `/stock/sku/view?id=` top card "Why 3 and not 7": table per place with columns Ready, Reserved, Held, Awaiting inspection, Rejected, Rework, On the way, Online buffer (2), **Sellable**. Each number links to the movement history filtered to it.
- Roles: all staff (8.8). Ledger: read-only, derived from `balances()`.
- Reason: this is the screen that makes the state model understandable in a client demo.

**P1-6 Receipt vs shipped with carrier claim (inbound shortage from factory)** (5.8; Ginesys GRN short/excess [G])
- Part of S2.3.2: Buying receipt line shows Shipped, Received, Damaged, Short; short or damaged items stay as an open attention item with owner and deadline and can start a "claim against carrier" status. Ledger: receipt only for what is physically received; the difference is a document-level record, not stock.
- Roles: warehouse receives, finance owns the claim.

### P2

- **P2-1 Landed cost allocation** (5.6; Odoo [O7]). Screen: "Add costs to a shipment" under a Buying receipt: lines Freight (split by weight), Duty (split by value), Other (qty/equal); preview of per-SKU unit cost change; Post. Ledger stays quantity-only; add `cost-adjustment` movements of qty 0 with a value field per SKU×lot, or a separate cost layer table keyed by receipt (decide with finance). Roles: finance posts, sourcing views.
- **P2-2 Reverse a movement with reason and typed confirmation** (Ginesys void pattern [G]). Action "Reverse" on any movement/transfer/adjustment (head office roles) opens sheet: reason picklist, remark, type the last 4 digits of the document no. Ledger: a `reversal` movement referencing the original id; the original is never edited.
- **P2-3 Stock ageing and season-end view** (Ginesys ageing [G], Increff seasonal markdown [I3]). Report: on hand by style×age band (0-30, 31-60, 61-90, 90+) using first receipt date from ledger FIFO matching, plus a Sell-through chip. Roles: founder, finance, designer.
- **P2-4 Count scheduler** (6.6; Odoo frequency days [O5], Zoho schedule + reminder [Z3]). `/stock/counts/plan`: per place and section, frequency (weekly store sections, quarterly full), next due date, creates the count automatically and raises "Count due" in Today. Roles: founder or finance sets plan; store and warehouse see due items.
- **P2-5 Costing method decision** (Odoo [O11]). Decide once with finance: cost at lot level (ENZI note in Ginesys section 5 says cost is held at batch level) with moving average as fallback. Accounting view uses it. No per-category choice (YAGNI).
- **P2-6 Reorder multiples and cover** (Odoo multiple qty [O1], LS coverage [L1]). Min/max form gets "order in multiples of" (carton size); suggestion rounds up. Store list shows days of cover from 4-week sales.
- **P2-7 Opening stock wizard for a new store** (6.5; Ginesys opening stock [G]). Screen: "Open a store" step: choose size curve or copy from a similar store, creates `opening` movements in one batch; reversible.
- **P2-8 Broken size run flag** (Increff size-curve [I3]). Style card badge "Broken run" when a store has stock but is out of 2+ adjacent core sizes; filter on Lookbook. Pure ledger query.
- **P2-9 CSV import for opening stock and count sheets** (Ginesys bulk [G]). Roles: warehouse, store.

### P3

- P3-1 Courier tracking timeline on a transfer (Zoho + AfterShip [Z2]), only when ENZI picks couriers (9.4 undecided).
- P3-2 Store stock redistribution proposals and capacity/coverage (LS [L1], Increff [I3]).
- P3-3 Admin-defined stock statuses with an "available" flag (NetSuite [N1], D365 [D5]). Not needed: ENZI has 7 fixed states.
- P3-4 Item sets / bundles as virtual SKUs (Ginesys [G], Increff [I1]) when Selling needs bundles.
- P3-5 Demand forecasting and planned demand events (LS [L1]).

Dropped as N/A: store-wise price (6.7), serial numbers per garment (decide with barcode answer 6.4), value-only adjustments, batch expiry/FEFO (apparel has no expiry).

---------------------------------------------------------------------
## 6. Sources
---------------------------------------------------------------------
### 6.1 Pages read this task (raw copies in `G:\enzi-erp-backoffice\sources\benchmark\raw\`, URL on line 1)
| Key | Page | URL |
|---|---|---|
| O1 | Odoo 17 Reordering rules (mirror of official docs) | https://simbiozems.com/documentation/17.0/applications/inventory_and_mrp/inventory/warehouses_storage/replenishment/reordering_rules.html |
| O2 | Odoo 17 Replenishment | https://www.odoo.com/documentation/17.0/applications/inventory_and_mrp/inventory/warehouses_storage/replenishment.html |
| O3 | Odoo 17 Batch picking | https://www.odoo.com/documentation/17.0/applications/inventory_and_mrp/inventory/shipping_receiving/picking_methods/batch.html |
| O4 | Odoo 17 Wave transfers | https://www.odoo.com/documentation/17.0/applications/inventory_and_mrp/inventory/shipping_receiving/picking_methods/wave.html |
| O5 | Odoo 17 Cycle counts | https://www.odoo.com/documentation/17.0/fr/applications/inventory_and_mrp/inventory/warehouses_storage/inventory_management/cycle_counts.html |
| O6 | Odoo count products / inventory adjustments | https://www.odoo.com/documentation/saas-17.2/applications/inventory_and_mrp/inventory/warehouses_storage/inventory_management/count_products.html |
| O7 | Odoo 17 Landed costs | https://www.odoo.com/documentation/17.0/applications/inventory_and_mrp/inventory/product_management/inventory_valuation/landed_costs.html |
| O8 | Odoo lots | https://www.odoo.com/documentation/saas-17.2/applications/inventory_and_mrp/inventory/product_management/product_tracking/lots.html |
| O9 | Odoo serial numbers | https://www.odoo.com/documentation/saas-17.2/applications/inventory_and_mrp/inventory/product_management/product_tracking/serial_numbers.html |
| O10 | Odoo product tracking | https://www.odoo.com/documentation/17.0/applications/inventory_and_mrp/inventory/product_management/product_tracking.html |
| O11 | Odoo automatic inventory valuation, costing method | https://www.odoo.com/documentation/17.0/applications/inventory_and_mrp/inventory/product_management/inventory_valuation/inventory_valuation_config.html |
| O12 | Odoo using inventory valuation | https://www.odoo.com/documentation/17.0/applications/inventory_and_mrp/inventory/product_management/inventory_valuation/using_inventory_valuation.html |
| O13 | Odoo 17 Removal strategies (seen in search output, not saved raw) | https://www.odoo.com/documentation/17.0/applications/inventory_and_mrp/inventory/shipping_receiving/removal_strategies.html |
| O14 | Odoo 17 Putaway rules / storage categories (mirror, seen in search output, not saved raw) | https://documentation.erptoancau.com/17.0/applications/inventory_and_mrp/inventory/routes/strategies/putaway.html |
| O15 | Cybrosys Odoo 17 operation types and routes (3rd party) | https://www.cybrosys.com/odoo/odoo-books/v17/inventory/inventory-operations/ and https://www.cybrosys.com/odoo/odoo-books/v17-ce/inventory/rules-and-routes/ |
| S4 | SAP Learning: basics of EWM (warehouse request, task, order) | https://learning.sap.com/courses/basic-customizing-in-sap-s-4hana-ewm/outlining-the-basics-of-sap-ewm |
| S6 | SAP Learning: inventory management (quantity and value, stock types) | https://learning.sap.com/courses/inventory-management-and-physical-inventory-in-sap-s-4hana/defining-inventory-management-and-physical-inventory-1 |
| S7 | SAP Learning: physical inventory phases, posting block | https://learning.sap.com/courses/exploring-foundations-of-physical-inventory-in-sap-s-4hana-cloud-private-edition/preparing-and-planning-for-physical-inventory |
| S8 | SAP Community: S/4HANA logistics and inventory guide | https://community.sap.com/t5/supply-chain-management-blog-posts-by-members/the-ultimate-s-4hana-guide-for-logistics-and-inventory-management/ba-p/14225166 |
| N1 | NetSuite Inventory Status | https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_1515696627.html |
| N2 | NetSuite inventory management overview (adjust, count, transfer, bins) | https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/chapter_N2250682.html |
| N3 | NetSuite Advanced Bin / Numbered Inventory | https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_N2271791.html |
| D1 | D365 work templates and location directives | https://learn.microsoft.com/en-us/dynamics365/supply-chain/warehousing/control-warehouse-location-directives |
| D2 | D365 create location directive | https://learn.microsoft.com/en-us/dynamics365/supply-chain/warehousing/create-location-directive |
| D5 | D365 inventory statuses | https://learn.microsoft.com/en-us/dynamics365/supply-chain/inventory/inventory-statuses |
| D6 | D365 reservations in warehouse management | https://learn.microsoft.com/en-us/dynamics365/supply-chain/warehousing/reservations-in-warehouse-management |
| D7 | D365 on-hand list | https://learn.microsoft.com/en-us/dynamics365/supply-chain/inventory/inventory-on-hand-list |
| D8 | D365 reserve inventory quantities | https://learn.microsoft.com/en-us/dynamics365/supply-chain/inventory/reserve-inventory-quantities |
| D9 | D365 on-hand mobile workspace | https://learn.microsoft.com/en-us/dynamics365/supply-chain/inventory/inventory-on-hand-mobile-workspace |
| Z1 | Zoho Inventory adjustments | https://www.zoho.com/us/inventory/help/items/inventory-adjustments.html |
| Z2 | Zoho Inventory transfer orders | https://www.zoho.com/us/inventory/help/warehouses/transfer-orders.html |
| Z3 | Zoho Inventory stock counts | https://www.zoho.com/us/inventory/help/items/stock-counts.html |
| I1 | Increff WMS | https://www.increff.com/solution/warehouse-management-system |
| I2 | Increff fashion WMS essentials (blog) | https://www.increff.com/blog/fashion-warehouse-management-system-essentials |
| I3 | Increff fashion and apparel | https://www.increff.com/industry/fashion-apparel |
| U1 | Unicommerce Uniware putaway picklist item | https://support.unicommerce.com/index.php/knowledge-base/putaway-picklist-item-new-ux/ |
| U3 | Unicommerce order processing, item traceability | https://support.unicommerce.com/index.php/knowledge-base/order-processing-through-picklist-with-item-traceability/ |

### 6.2 Reused from earlier tasks (not re-read)
- G = `G:\enzi-erp-backoffice\sources\ginesys\inventory\features.md` (Ginesys inventory, 19 pages).
- L1 = LS Central Replenishment, https://help.lscentral.lsretail.com/Content/Product-Overview/Replenishment.htm (`sources/benchmark/raw/ls-replenishment.md`).

### 6.3 Not accessed
- `agent-reach web search` and `read` hit a rate limit (about 1 hour) after 14 searches. Direct page fetch with curl was refused by the sandbox, and Shopify help returned 403.
- Not read: Shopify POS stock transfers, Lightspeed Retail stock orders/transfers, LS Central inventory/warehouse pages beyond Replenishment, Apparel Magic and WFX (apparel size-grid ERPs), SAP S/4 IM goods-movement detail, Odoo variants and putaway original page.
- Matrix cells for those are "n/r"; no claims were made from memory.
