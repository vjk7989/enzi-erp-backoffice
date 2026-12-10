# Warehouse management benchmark: what leading WMS offer, and what ENZI should add

Compiled 2026-12-10. Research only, no app code. Companion to `docs/benchmark/inventory.md`.
ENZI context: one warehouse at Bhiwandi, staff or 3PL undecided (6.2), rack and bin tracking (6.3), barcodes undecided (6.4), handheld for the floor (8.1), transfers to stores twice a week (9.3), online orders can ship in parts (7.7), online returns inspected at the warehouse (9.8), failed delivery gets two more attempts then returns to the warehouse (9.9), couriers undecided (9.4), prepaid only (no COD), factories ship direct to India, never sit in Singapore (5.1, 5.2).
Phase 2 plan only covers warehouse-side transfer dispatch (pick, dispatch) and bin locations. Online order fulfilment (allocation, pick, pack, ship, returns) is not in Phase 2; the matrix marks it "missing (later phase)".

"ENZI plan": **planned** / **missing** / **N/A**. Source keys `[S1]` etc. in section 6. "n/r" = not read, not "absent".

---------------------------------------------------------------------
## 1. Sub-module map (warehouse)
---------------------------------------------------------------------

```
WAREHOUSE MANAGEMENT
├─ 1 Inbound
│   ├─ advance notice: ASN / advice / inbound delivery / PO expected      ENZI: Buying receipts planned (S2.3.2); ASN doc missing (P2)
│   ├─ gate / dock arrival entry (vehicle, LR, AWB, bill of entry)        ENZI: missing, P2 (shipment docs 5.5)
│   ├─ receiving: scan vs expected, received / damaged / short / excess   ENZI: planned (transfers); factory receipts P1-6 in inventory.md
│   ├─ inbound QC: sampling AQL, hold, release, reject                    ENZI: simple QC release planned; AQL 4.0 sampling later (Making)
│   ├─ putaway: strategy, task, confirm by scan                           ENZI: bin putaway missing (P1-1)
│   └─ cross-dock / direct to pick face                                   ENZI: N/A
├─ 2 Storage
│   ├─ zones, racks, bins (location hierarchy)                            ENZI: planned S2.1.2
│   ├─ storage category: capacity, mixed vs single-SKU bin                ENZI: missing (P2)
│   ├─ bin type / section sequence (fast vs slow movers)                  ENZI: missing (P3)
│   ├─ chaotic (any piece, any bin) vs fixed pick-face                    ENZI: decide (P1-1 chooses chaotic with suggestion)
│   ├─ slotting / replenish pick-face from reserve                        ENZI: missing (P3)
│   └─ handling units / license plates / cartons                          ENZI: carton scan for transfers (P2)
├─ 3 Outbound
│   ├─ allocation / reservation, fulfillable vs unfulfillable             ENZI: reserved state planned; order allocation later phase
│   ├─ order routing and splitting (which node ships)                     ENZI: later phase (Selling), P3
│   ├─ pick: single order, batch, wave, cluster, zone                     ENZI: missing; transfer pick planned
│   ├─ picklist document, receive picklist at pack station                ENZI: missing (P1-2)
│   ├─ pack: boxes, multi-box pack slips, package type                    ENZI: missing (P2)
│   ├─ invoice and label at pack, scan-to-pack mandatory                  ENZI: later phase
│   ├─ ship: carrier handover, manifest (scan AWB), close manifest        ENZI: missing (P2), couriers undecided
│   └─ stage / load / dock door                                           ENZI: N/A
├─ 4 Returns
│   ├─ store counter inspection vs warehouse inspection                   ENZI: 9.8, later phase (Selling returns)
│   ├─ RTO (undelivered back) vs CIR (customer-initiated) routing         ENZI: 9.9 failed delivery, missing (P2)
│   ├─ inspect, grade, restock or route (rework, reject, supplier)        ENZI: states exist (ready/rework/rejected); grading flow missing (P2)
│   └─ return-to-supplier                                                 ENZI: reject outcome (3.7), P2
├─ 5 Cycle counting at warehouse (bin-level, by zone)                     ENZI: planned S2.2.3
├─ 6 Labour and devices
│   ├─ handheld/mobile scanning (receive, putaway, pick, count)           ENZI: handheld in hardware 8.1; UI for it missing (P1-3)
│   ├─ work templates, task queue, work pools, assign to user             ENZI: P2 minimal task list
│   └─ operator monitoring, productivity                                  ENZI: N/A (small team)
├─ 7 Labels and barcodes
│   ├─ item/SKU label, bin label, carton label, packet code               ENZI: undecided (6.4); P1-4 recommends decision
│   └─ shipping label, invoice print                                      ENZI: later phase
├─ 8 Yard and dock (appointments, dock doors, trailers)                   ENZI: N/A (single small warehouse)
└─ 9 Integrations (channel stock sync, marketplaces, courier, 3PL)        ENZI: later phase; 3PL question open (6.2)
```

---------------------------------------------------------------------
## 2. Main flows
---------------------------------------------------------------------

### 2.1 Inbound to bin
```mermaid
flowchart LR
  ASN[ASN / PO / transfer advice] --> ARR[Arrival: gate entry, dock]
  ARR --> RCV[Receive: scan cartons then pieces vs expected]
  RCV --> QC{QC sample AQL}
  QC -->|pass| TASK[Putaway tasks: system suggests bin]
  QC -->|hold/reject| QUAR[held / rejected zone]
  TASK --> CONF[Worker scans bin and SKU to confirm]
  CONF --> BIN[(bin: ready)]
```
SAP EWM: warehouse request (inbound delivery) creates warehouse **tasks** (product or handling-unit), grouped into warehouse orders; bin found by sequences of storage types, sections and bin types [S3][S5]. D365: **location directive** picks the put location; work templates define the task steps; a damaged status can be set on the PO line and the item is received as Blocked, with a directive pointing to a damage location [D1][D2][D5]. Odoo: receipt, then putaway rules by product/category/package, storage categories restrict capacity and mixing [O14]. Unicommerce: Putaway Picklist Item, scan SKU, create putaway list, change destination shelf, complete; quality-check toggle marks bad inventory during scan [U1].

### 2.2 Outbound (online order) pick-pack-ship
```mermaid
flowchart LR
  ORD[Paid order] --> ALLOC[Allocate: reserve ready stock]
  ALLOC -->|enough| WAVE[Group: single / batch / wave]
  ALLOC -->|part| SPLIT[Ship what is available, rest later 7.7]
  WAVE --> PL[Picklist]
  PL --> PICK[Pick by bin path, scan]
  PICK --> PACK[Pack station: scan each piece, close box]
  PACK --> INV[Invoice + label + pack slip]
  INV --> MAN[Manifest per courier: scan AWB]
  MAN --> HAND[Handover and close manifest]
```
Odoo: Batch = one picker, several whole pickings; Wave = parts of different pickings split then grouped (same operation type), 2 or 3-step outgoing routes (pick, pack, output) [O3][O4]. SAP EWM: wave groups warehouse request items by route, activity area or product; releasing the wave creates outbound tasks and picks the bin with removal strategies [S1][S2]. D365: wave templates run in order and pick the first whose query matches; methods create work; containerisation and loads [D3][D4]. Unicommerce: allocation sets Fulfillable/Unfulfillable, Create Picklist (manual or channel-wise auto), Receive Picklist at invoicing station, scan items, close box (multi-box pack slip), invoice, label, close picklist, Create/Close Manifest by scanning shipment id or AWB [U2][U3][U4]. Zoho: Sales order, Package (scan, pack qty with stock on hand), Shipment (manual or carrier), Mark as delivered [Z4][Z5].

### 2.3 Store transfer from the warehouse (in Phase 2 scope)
```mermaid
flowchart LR
  REQ[Requested by min/max] --> PICK[Pick list for Bhiwandi bins]
  PICK --> PACK[Pack into cartons, carton label]
  PACK --> DISP[Dispatch: stock goes on-the-way]
  DISP --> STORE[Store scans carton and pieces]
  STORE --> DIFF{difference?}
  DIFF -->|yes| RES[Resolve: found / claim / write off]
  DIFF -->|no| OK[Closed]
```
Ginesys Advice > Packet (sealed carton, code, void only while sealed) > Transfer > GRN is the closest match [G]. ENZI turns on this chain with ledger movements only.

### 2.4 Returns and failed delivery
```mermaid
flowchart LR
  RET[Return arrives or RTO] --> SCAN[Scan AWB / RMA]
  SCAN --> INSP[Inspect and grade]
  INSP -->|resellable| READY[ready, bin putaway]
  INSP -->|repair| RW[rework]
  INSP -->|damaged| REJ[rejected: to supplier / write off]
  INSP -->|doubtful| HELD[held for qc]
```
Unicommerce separates RTO and CIR and can route returns to a different facility than the one that shipped [U5][U6]. Increff stresses resell inside the season: inspect, grade, restock in one guided flow; apparel return rates 25 to 40% [I2].

---------------------------------------------------------------------
## 3. Feature matrix
---------------------------------------------------------------------

| # | Feature | Odoo | SAP EWM | NetSuite | D365 WMS | Zoho Inv. | Ginesys | LS Central | Unicommerce / Increff | ENZI plan |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | ASN / inbound delivery doc | n/r | Y inbound delivery [S3] | n/r | n/r | n/r | Y Advice [G] | n/r | n/r | missing (P2); Buying receipt exists |
| 2 | Gate / dock arrival entry | - | n/r | n/r | n/r | - | LR creation [G] | n/r | n/r | missing (P2) |
| 3 | Scan receiving vs expected | n/r | Y [S3] | n/r | Y mobile [D1] | - | Y GRN Received/Damaged/Short/Excess [G] | n/r | Y [U1] | planned (transfers) |
| 4 | Putaway rules / strategies | Y product, category, package [O14] | Y storage type, section, bin type sequence [S5] | Y preferred bin, putaway [N3] | Y location directives [D2] | - | n/r | n/r | Y putaway picklist [U1] | missing (P1-1) |
| 5 | Putaway task + confirm by scan | n/r | Y warehouse task/order [S3][S4] | Y bin putaway [N2] | Y work [D1] | - | n/r | n/r | Y [U1] | missing (P1-1) |
| 6 | Storage capacity / mix rules | Y storage category: empty only, same product, mixed [O14] | Y bin types [S5] | n/r | n/r | - | n/r | n/r | n/r | missing (P2) |
| 7 | Chaotic storage | n/r | n/r | n/r | n/r | n/r | n/r | n/r | Y (apparel, any bin) [I2] | missing (P1-1) |
| 8 | Removal strategy (FIFO / FEFO / closest / least packages) | Y [O13] | Y stock removal strategies [S2] | n/r | Y directives [D2] | - | n/r | n/r | Y FIFO/FEFO [I1] | N/A for pick (apparel: FIFO by lot, P3) |
| 9 | Allocation / reservation | Y reservation method [O15] | Y [S2] | n/r | Y hierarchy [D6] | - | RESERVE stock point [G] | n/r | Y Fulfillable/Unfulfillable [U3] | missing (later phase) |
| 10 | Order routing / splitting | n/r | n/r | n/r | n/r | n/r | n/r | n/r | Y minimise shipments / distance, cluster mapping [I4] | missing (P3) |
| 11 | Batch picking | Y [O3] | Y [S1] | n/r | Y [D3] | - | n/r | n/r | Y picklist [U2] | missing (P2) |
| 12 | Wave picking | Y [O4] | Y wave by route/area/product [S1] | n/r | Y wave templates, queries, methods [D3][D4] | - | n/r | n/r | n/r | missing (P3) |
| 13 | Picklist doc + receive at pack station | n/r | Y warehouse order [S3] | n/r | Y work header [D1] | - | n/r | n/r | Y create / receive / close [U2][U3] | missing (P1-2) |
| 14 | Guided pick path / zone picking | n/r | Y [S2] | n/r | Y work breaks by max lines/time [D1] | - | n/r | n/r | Y guided [I2] | missing (P3) |
| 15 | Pack: scan-to-pack, multi-box slip | 3-step route has Pack [O3] | n/r | n/r | Y containerize [D4] | Y package slip, qty to pack [Z4] | PACKET stock point [G] | n/r | Y mandatory SKU scan, multi-box slip [U2][U4] | missing (P2) |
| 16 | Shipment / carrier / tracking | n/r | n/r | n/r | n/r | Y manual or carrier, label, delivered [Z5] | n/r | n/r | Y manifest by AWB scan [U3] | missing (P2) |
| 17 | Manifest (carrier handover list) | n/r | n/r | n/r | n/r | - | n/r | n/r | Y create, load by scan or bulk, close [U3] | missing (P2) |
| 18 | Returns grading + restock | n/r | n/r | n/r | n/r | n/r | GRT [G] | n/r | Y RTO/CIR, return routing [U5][U6], grade [I2] | missing (P2) |
| 19 | Cycle count (bin, zone) | Y by location [O5] | Y [S7] | Y [N2] | Y work type [D1] | Y [Z3] | Y [G] | n/r | Y continuous [I1] | planned |
| 20 | Handheld / mobile app | Y Barcode app (named) [O3] | Y | n/r | Y mobile on-hand + work [D9][D1] | Y mobile counts [Z3] | Zwing handheld [G] | n/r | Y scan-based [I1] | missing UI (P1-3) |
| 21 | Work templates / task queue | n/r | Y warehouse process type [S4] | n/r | Y work templates, pools [D1] | - | n/r | n/r | n/r | missing (P2) |
| 22 | Labels / barcodes (SKU, bin, carton) | n/r | n/r | n/r | n/r | Y barcode scan on lines [Z2] | Y GS1 generate [G] | n/r | Y piece serial label [I1] | undecided (P1-4) |
| 23 | Real-time channel inventory sync | n/r | n/r | n/r | n/r | n/r | n/r | n/r | Y every 30 s, no buffer [I1] | ENZI keeps 2-unit buffer (7.4), later phase |
| 24 | Yard / dock appointments | n/r | n/r | n/r | n/r | n/r | n/r | n/r | n/r | N/A |
| 25 | Operator productivity monitoring | n/r | n/r | n/r | n/r | n/r | n/r | n/r | Y [I1] | N/A |

---------------------------------------------------------------------
## 4. Screenshot index (warehouse)
---------------------------------------------------------------------
Folder `G:\enzi-erp-backoffice\sources\benchmark\img\warehouse\` (10 files, gitignored, from vendor docs/CDN; internal reference only). All were viewed except where marked.

| File | Shows | Pattern worth borrowing |
|---|---|---|
| `zoho-package-new-page.png` | New Package for SO-00122: package slip no., date, one line with Warehouse, Stock on hand, Ordered, Packed, Quantity to pack, internal notes | Table with Ordered / Packed / To pack makes partial packing (7.7 ship what is available) obvious. |
| `zoho-package-batch-serial-tracking.png` | New package form with SO picker, banner "add all items from the sales order", "Add all Unpacked", +/- qty stepper, Stock on hand under qty, **Select Serial Number(s)** warning link | One-click "Add all unpacked"; inline warning when tracking info is missing. |
| `zoho-shipped-package.png` | Package PKG-00039 with Shipped ribbon, status chip, shipment no., carrier, ship-to, "Mark as Delivered" primary button | Shipment header card with status chip and the next action as the primary button. |
| `zoho-ship-package-popup.png` | Ship package pop-up (by filename; not opened) | Modal for carrier + tracking. |
| `odoo-quality-check-form.png` | Quality check record: Pass / Fail buttons top-left, status trail To do > Passed > Failed, product, control point, team, instructions note | Two big Pass/Fail buttons plus a visible instruction line: model for the QC release screen and handheld QC. |
| `odoo-quality-check-popup.png` | QC pop-up during an operation (by filename; not opened) | QC step inline inside receiving. |
| `increff-routing-1.png` | Dialog "Update Routing Algorithm" with radio MINIMIZE DISTANCE / MINIMIZE SHIPMENTS | One radio per client for routing logic; small and clear. |
| `increff-routing-2.png` | Cluster Settings tiles: Clusters, Cluster Definition, Area Cluster Mapping | Icon tile admin home for setup screens. |
| `increff-routing-3.png` | Flow diagram "Online Order Flow, Fulfill from Store": web store > OMS (validate, decide location, decide transporter) > WH/store confirms, picks, packs, prints invoice > 3PL | Swim-lane diagram of the order journey; store can reject and OMS re-routes. Good for a founder explainer. |
| `increff-routing-5.png` | Area Cluster Mapping: tab "Find Serviceable Clusters for Pincode", client select, pattern field, result table Priority and Cluster Name | Pincode serviceability lookup with priority order. |

---------------------------------------------------------------------
## 5. Recommended additions for ENZI (warehouse)
---------------------------------------------------------------------
Roles: founder, sourcing, designer, qc, finance, warehouse, store, auditor. Movement fields as ADR-032.

### P1 (demo or required by ENZI answers)

**P1-1 Putaway with bin suggestion (chaotic storage)** (6.3; SAP tasks [S3][S5], Odoo putaway rules and storage categories [O14], Increff chaotic storage [I2])
- Screen `/stock/receiving/putaway`: list of "Awaiting putaway" pieces (stock in a staging/receiving zone, state ready or awaiting-inspection); for each SKU a suggested bin, chosen by: bin already holding the same style-colour (keep sizes together) then nearest empty bin in the zone. Worker accepts or types another bin; confirm by scanning bin then SKU.
- Statuses: To put away, Put away. Roles: warehouse (Bhiwandi) only; store can putaway into backroom bins.
- Ledger: paired `bin-move` movements (see inventory.md P1-2) from staging bin to rack bin; no state change. Held/rejected stock may only move to held/rejected zones. No rule engine: one hard-coded suggestion function, YAGNI.
- Decision for the user: chaotic (any bin) vs fixed pick-face per style. Recommend chaotic with same-style grouping.

**P1-2 Transfer pick list at Bhiwandi** (9.3; Unicommerce picklist [U2], Odoo batch picking [O3], Ginesys Advice > Packet [G])
- Screen `/stock/transfers/<id>/pick`: lines sorted by bin path (zone, rack, bin); per line SKU, qty, bin; "Picked" qty edited or scanned; "Short pick" per line raises a flag and reduces the transfer qty with reason. Twice-weekly **batch pick**: select several Requested transfers, one combined pick list grouped by bin, then split into cartons per store (Odoo batch semantics, one picker, sort at output).
- Statuses (extends S2.2.2): Requested, Picking, Picked, Dispatched, Received, Received short, Closed.
- Roles: warehouse picks and dispatches (9.3); store receives (8.10).
- Ledger: pick itself writes nothing (stock still at source bin, reserved state for the transfer qty: paired state-change ready to reserved). Dispatch writes transfer-out at source and transfer-in at destination in state on-the-way. Short pick writes a reversal of the reservation.

**P1-3 Handheld screens (scan-first mode)** (8.1 handheld for the floor; D365 mobile [D1][D9], Zoho mobile counts [Z3], Unicommerce scan [U1][U3])
- No new data: a `/m/...` set of mobile layouts for the same actions: Receive transfer (scan carton, scan pieces, auto +1 per scan, difference list), Putaway, Pick, Count. Big scan field, running counter, red banner on wrong SKU, one primary button.
- Roles: warehouse, store. Ledger: same movements as desktop screens. Mark only the four flows above, not an app.

**P1-4 Decide barcode and label scheme now** (6.4 "not decided"; Increff piece-level IDs [I2], Ginesys GS1 [G])
- Decision sheet for the user: (a) SKU-level label (one barcode per style-colour-size, printed on the garment tag) which the plan assumes, (b) bin labels `WH-<zone>-<rack>-<bin>`, (c) carton label = transfer id + carton no. Recommend (a)+(b)+(c); piece-level serials only if returns fraud appears. Screen: `/stock/labels` print SKU and bin labels (PDF).
- Roles: sourcing prints SKU labels at receipt, warehouse prints bin/carton labels. No ledger impact. Needed before handheld work in P1-3 is real.

### P2

- **P2-1 Inbound shipment doc with gate entry** (5.5, 5.8; Ginesys LR and Advice [G], SAP inbound delivery [S3]). `/buying/receipts` already planned; add an arrival step: vehicle/AWB, bill of entry no., documents checklist (invoice, packing list, bill of lading, certificate of origin, bill of entry, insurance, inspection certificate), then receive per carton. Statuses: Expected, Arrived, Receiving, Received, Received short. Roles: warehouse, sourcing, finance. Ledger: receipt movements only on scan.
- **P2-2 Pack station and multi-box** (Unicommerce multi-box pack slip [U4], Zoho package [Z4]). Online orders later phase: scan each piece into an open box; close box prints pack slip; last box closes the order. Packet record has a code, like Ginesys packet [G]. Ledger: state change reserved to packed isn't needed; keep reserved until dispatch.
- **P2-3 Manifest** (Unicommerce create, load by scan, close [U3]). `/stock/manifests`: pick courier, scan AWB or shipment id into list, close = handover; closing writes the dispatch movement for each order. Roles: warehouse. Do after couriers are chosen (9.4).
- **P2-4 Returns inspection screen** (9.8, 9.9; Unicommerce RTO/CIR [U5][U6], Increff grading [I2], Odoo QC form image `odoo-quality-check-form.png`). Scan returned parcel or RMA, then per piece buttons: Resellable (ready, putaway), Rework, Reject, Hold. Failed delivery after 2 attempts returns as RTO with its own reason. Ledger: receipt of kind `return` in state awaiting-inspection, then state-change to ready/rework/rejected/held by the same paired mechanism as QC release; owner = India. Roles: warehouse (online), store (counter returns), qc for held.
- **P2-5 Storage rules per bin** (Odoo storage category [O14]). Bin fields: max pieces, "one style-colour only" flag. Putaway suggestion respects them. Roles: warehouse manager sets.
- **P2-6 Minimal task list** (D365 work [D1], SAP tasks [S4]). "My tasks" for warehouse: due transfers to pick, goods to put away, counts due. Generated from existing documents, no work-template engine.
- **P2-7 Carton scan on transfer receipt** (Ginesys Packet [G]). Carton code scan marks all pieces expected; then pieces counted only for cartons that fail. Reduces store effort.

### P3

- P3-1 Wave picking with release rules (SAP/D365 [S1][D3]) when online volume justifies; batch pick covers the demo.
- P3-2 Order routing and splitting algorithm across warehouse and 4 stores, "minimise shipments" vs "minimise distance" with pincode clusters (Increff [I4], images 1, 2, 5), after ship-from-store is decided (8.5 cross-store returns is "later").
- P3-3 Replenish pick faces from reserve bins (D365 replenish directives [D2]).
- P3-4 Removal strategy per style (FIFO by lot) [O13]. Only if lot-level quality differences matter.
- P3-5 Container/load building, dock doors, yard (D365 [D4]): not needed with one small warehouse.
- P3-6 3PL mode: if 6.2 becomes "3PL", expose the same stock ledger through an API and let the 3PL's WMS (Unicommerce or Increff style) own the bin layer; ENZI keeps ownership and states.

Dropped as N/A: yard management, operator productivity monitoring, FEFO/expiry, cross-docking.

---------------------------------------------------------------------
## 6. Sources
---------------------------------------------------------------------
### 6.1 Pages read (raw copies in `G:\enzi-erp-backoffice\sources\benchmark\raw\`, URL on line 1)
| Key | Page | URL |
|---|---|---|
| S1 | SAP EWM help: Wave (definition) | https://help.sap.com/doc/saphelp_ewm900/9.0/en-US/50/6502416225f023e10000000a155106/content.htm |
| S2 | SAP EWM help: warehouse tasks for stock removal | https://help.sap.com/doc/saphelp_ewm900/9.0/en-US/6c/657c4177f1030de10000000a1550b0/content.htm |
| S3 | SAP EWM help: warehouse tasks for putaway | https://help.sap.com/doc/saphelp_ewm900/9.0/en-US/08/802f418378ef23e10000000a155106/content.htm |
| S4 | SAP Learning: basics of EWM | https://learning.sap.com/courses/basic-customizing-in-sap-s-4hana-ewm/outlining-the-basics-of-sap-ewm |
| S5 | SAP Learning: creating warehouse tasks for putaway | https://learning.sap.com/courses/exploring-business-processes-for-supply-chain-execution-in-sap-s-4hana-cloud-private-edition/creating-warehouse-tasks-for-putaway |
| S7 | SAP Learning: physical inventory | https://learning.sap.com/courses/exploring-foundations-of-physical-inventory-in-sap-s-4hana-cloud-private-edition/preparing-and-planning-for-physical-inventory |
| D1 | D365 work templates and location directives | https://learn.microsoft.com/en-us/dynamics365/supply-chain/warehousing/control-warehouse-location-directives |
| D2 | D365 create location directive | https://learn.microsoft.com/en-us/dynamics365/supply-chain/warehousing/create-location-directive |
| D3 | D365 wave templates | https://learn.microsoft.com/en-us/dynamics365/supply-chain/warehousing/wave-templates |
| D4 | D365 warehouse management overview | https://learn.microsoft.com/en-us/dynamics365/supply-chain/warehousing/warehouse-management-overview |
| D5 | D365 inventory statuses | https://learn.microsoft.com/en-us/dynamics365/supply-chain/inventory/inventory-statuses |
| D6 | D365 reservations in WMS | https://learn.microsoft.com/en-us/dynamics365/supply-chain/warehousing/reservations-in-warehouse-management |
| D9 | D365 on-hand mobile workspace | https://learn.microsoft.com/en-us/dynamics365/supply-chain/inventory/inventory-on-hand-mobile-workspace |
| O3 / O4 / O5 / O13 / O14 / O15 | Odoo batch, wave, cycle counts, removal strategies, putaway rules, operation types | see inventory.md section 6.1 |
| N2 / N3 | NetSuite inventory overview, advanced bin | see inventory.md section 6.1 |
| Z2 / Z3 | Zoho transfer orders, stock counts | see inventory.md section 6.1 |
| Z4 | Zoho Inventory packages (earlier saved) | https://www.zoho.com/us/inventory/help/sales-orders/packages.html |
| Z5 | Zoho Inventory shipments (earlier saved) | https://www.zoho.com/us/inventory/help/sales-orders/shipments.html |
| U1 | Unicommerce putaway picklist item | https://support.unicommerce.com/index.php/knowledge-base/putaway-picklist-item-new-ux/ |
| U2 | Unicommerce picklist with SKU traceability | https://support.unicommerce.com/index.php/knowledge-base/order-processing-through-picklist-with-sku-traceability/ |
| U3 | Unicommerce picklist with item traceability, manifest | https://support.unicommerce.com/index.php/knowledge-base/order-processing-through-picklist-with-item-traceability/ |
| U4 | Uniware training document (multi-box pack slip) | https://support.unicommerce.com/wp-content/uploads/2025/03/Uniware-Training-Document.doc.pdf |
| U5 | Unicommerce returns (earlier saved) | https://services.unicommerce.com/how-it-works/returns |
| U6 | Unicommerce return routing at facility, cross channel (earlier saved) | https://support.unicommerce.com/index.php/knowledge-base/return-routing-at-facility-cross-channel/ |
| I1 | Increff WMS | https://www.increff.com/solution/warehouse-management-system |
| I2 | Increff fashion WMS essentials | https://www.increff.com/blog/fashion-warehouse-management-system-essentials |
| I3 | Increff fashion and apparel | https://www.increff.com/industry/fashion-apparel |
| I4 | Increff splitting, routing and order fulfilment (earlier saved) | https://support.increff.com/support/solutions/articles/36000407255-splitting-routing-and-order-fulfillment |
| G | Ginesys inventory baseline | `G:\enzi-erp-backoffice\sources\ginesys\inventory\features.md` |

### 6.2 Not accessed
- Search/read rate-limited after 14 searches; curl page fetch refused; Shopify help 403.
- Not read: Lightspeed and Shopify POS stock transfers, LS Central warehouse/inventory pages, Apparel Magic and WFX (size-grid ERPs), Odoo barcode app page, D365 dock/yard and returns pages, SAP EWM returns and storage-control pages, NetSuite WMS (mobile) pages.
- Two screenshots were fetched by filename and not opened (marked in section 4). Zero Odoo, SAP, NetSuite or D365 warehouse screens saved: docs image paths could not be listed.
