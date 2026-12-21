# Warehouse / WMS census: what leading products offer, and what ENZI has

Compiled 2026-12-12. Research only, no app code changed.
Companion to `docs/benchmark/warehouse.md` (earlier research). That file's "Not accessed" list was the priority here.
Raw pages: `G:\enzi-erp-backoffice\sources\benchmark\census-raw\warehouse\` (URL on line 1, gitignored, about 2 MB, 180 files).

Product codes used in the tables:
GIN Ginesys WMS, ODO Odoo Inventory + Barcode, ERP ERPNext, SAP SAP EWM, D365 Dynamics 365 Warehouse Management,
ZOH Zoho Inventory, UNI Unicommerce Uniware, INC Increff WMS, VIN Vinculum Vin WMS, NS NetSuite WMS, MAN Manhattan Active Warehouse.

Limits of this census (read first):
- Videos: none transcribed. The YouTube channel of `agent-reach` was rate-limited for the whole session (about 55 min cool-down). 8 Unicommerce video IDs and 4 Ginesys attachment video names are listed in section 5 only.
- Firecrawl was refused (VPN/proxy). I used plain `curl` with a browser user agent and `agent-reach web read` (it too was rate-limited after the first 30 reads).
- Blocked (403): sap.com, netsuite.com, zoho.com/in help for returns. I did not use web archives to get around them.
- SAP EWM: the sub-module list comes from SAP Learning course lessons plus earlier SAP help pages, not from the product help tree.
- Vinculum has no public docs; its list comes from marketing pages only.
- Manhattan: product page only (feature names, no menus).

---------------------------------------------------------------------
## 1. Per product: module > sub-modules, as the product names them
---------------------------------------------------------------------

### 1.1 Ginesys WMS (ENZI's reference)
Base URL for wiki ids: `https://ginesysone.atlassian.net/wiki/spaces/PUB/pages/<id>`. Product page: `https://www.ginesys.in/products/retail-erp/warehouse-management` (G1).
- **WMS > Setup** (28847411 overview)
  - Bin Master: bin sequence no., "Packing Bin" virtual bin since 12.8.0 (28848033); Bin Master Excel import/export (28955185)
  - Bin Group Master: tree up to 6 levels (28915225)
  - Bin Assortment: items tagged to a bin (28913730)
  - Bin capacity and bin-to-category assignment; Bin merge / demerge (G1)
- **WMS > Transactions** (28847418)
  - Put Away: add/edit/print, post inventory (28857428)
  - Take Away: to move stock out of bins for delivery or return (28857314)
  - Bin Adjustment: redistribute items between bins (28857404)
  - Stock Reservation (28856966); Delivery Challan against Reservation (28871385) or Order (28870080)
  - Pick List: for a batch of orders (28857244); Confirm Pick List: who and when captured since 12.8.0 (28856985)
  - Pack, invoice, ship with transporter options (G1)
- **WMS Mobile app (Android scanners)** (28880290): Put Away (28880249), Take Away (28880360), Confirm Pick List, manual or auto save (28880369), Bin Count (28880446)
- **Bin Audit Plan**: scope, owner per bin, report-only or correct stock, live status, handheld count (1370095628, 1378811949); stock audit with inventory lock (G1)
- **Registers**: Reservation Register (28965229), Pick Pack Status (28916935), Pick List Confirm History (28965392), Bin wise Item Stock Summary (28916908), Barcode Print Log (28965155)
- **Labels**: Print Barcode Label (28908581)
- **Inbound (ERP side, earlier research)**: GRC Goods Receive Challan (28863473), Advice > Packet > Transfer > GRN, LR entry: `sources/ginesys/inventory/features.md`
- **Integration**: webhooks and APIs for pick list, take away, bin inventory (1037631544, 1606418434, 1606385697)

### 1.2 Odoo Inventory + Barcode
Base: `https://www.odoo.com/documentation/17.0/applications/inventory_and_mrp/` (menu tree read from `inventory.html`; wave, cluster, putaway pages from 18.0).
- **Warehouses and storage > Inventory management**: Warehouses, Locations, Inventory adjustments, Cycle counts (`inventory/warehouses_storage/inventory_management/cycle_counts.html`), Scrap inventory, Reception report
- **Replenishment**: Replenish on order (MTO), Reordering rules, Replenishment report, Lead times, Inter-warehouse replenishment
- **Reporting**: Stock report, Locations dashboard, Moves history dashboard, Inventory aging report
- **Shipping and receiving > Inbound and outbound flows**: Routes and push/pull rules, one-step / two-step / three-step receipt, two-step / three-step delivery, Putaway rules (`.../daily_operations/putaway.html`), Storage categories, Cross-dock, Consignment, Dropshipping
- **Delivery methods**: third-party carriers (Shiprocket, DHL, FedEx, UPS and more), Print shipping labels, Multi-package shipments, Zebra labels, cancel a shipping request
- **Reservation methods**: at confirmation, manual, before scheduled date
- **Picking methods**: Batch picking, Cluster picking (18.0 page), Process wave transfers
- **Removal strategies**: FIFO, LIFO, FEFO, closest location, least packages
- **Product tracking**: lots, serial numbers, expiration dates, packages
- **Barcode** (`barcode.html`): Setup (scanner, activate), Daily operations: adjustments, receipts and deliveries, transfers, default nomenclature, GS1 nomenclature
- **Quality**: control points, alerts, checks (instructions, pass/fail, measure, picture), failure locations

### 1.3 ERPNext
Base: `https://docs.frappe.io/erpnext/user/manual/en/<slug>` (menu tree from `stock`).
- **Stock > Setup**: Warehouse (tree, transit, rejected), Stock Settings, Opening Stock
- **Features**: Purchase Receipt, Delivery Note (partial deliveries, from Pick List), Stock Entry (material transfer, goods in transit), Stock Reservation, Pick List, Putaway Rule (capacity, direct vs combined), Packing Slip, Shipment (parcels, carrier), Delivery Trip (route optimise), Shipping Rule, Quality Inspection, Stock Reconciliation (barcode count), Auto Creation of Material Request, Landed Cost Voucher, Serial and Batch, Product Bundle, Disassembly Order, Stock Closing Entry, Projected Quantity
- **Help**: Track Items Using Barcode, Return Rejected Items, Purchase Return (`purchase-return`)
- **Reports**: Stock Ledger, Stock Level, Quick Stock Balance, Closing Stock Balance, Serial and Batch Traceability

### 1.4 SAP EWM
Base: `https://learning.sap.com/courses/basic-customizing-in-sap-s-4hana-ewm/outlining-the-basics-of-sap-ewm` (course lesson list) plus the three help pages in `docs/benchmark/warehouse.md` (S1 to S5).
- **Structure and master data**: warehouse, availability groups, storage type / section / bin, staging areas and work centers, warehouse product master, packaging specifications, warehouse process types
- **Inbound**: transportation unit and checkpoint, goods receipt, direct putaway, putaway rules, capacity check, inbound quality management, internal routing
- **Outbound**: outbound planning (route, wave, bin), stock removal strategies, picking optimisation, packing, staging, load management, exception handling
- **Storage control**: process-oriented, layout-oriented
- **Work**: warehouse tasks and warehouse orders
- **Inventory operations**: posting changes, stock transfers, ad hoc movements, replenishment / rearrangement, kit-to-stock
- **Physical inventory**: procedures, counts
- **General**: resource and labour management, cross docking, yard management, RF / RFID / pick-by-voice, EHS and compliance

### 1.5 Dynamics 365 Warehouse Management
Base: `https://learn.microsoft.com/en-us/dynamics365/supply-chain/warehousing/<slug>` (tree from `toc.json`, saved as `d365-toc-warehouse.md`).
- **Inbound**: inbound loads (`inbound-load-handling`), ASN import, despatch advice, unannounced sales returns (`sales-returns-unannounced`), putaway by container type, location product mixing, putaway clusters, quality check (`quality-check`)
- **Outbound**: release to warehouse, partial release and shipment, wave creation and processing (`wave-processing`), shipment consolidation policies, load building, small parcel shipping (`small-parcel-shipping`)
- **Picking and packing**: cluster picking (`set-up-cluster-picking`), over-picking, piece picking, pack containers (`packing-containers`), packing materials and fees, short-picking reallocation, work sequencing, pick line grouping, warehouse slotting (`warehouse-slotting`), outbound sorting, put to wall (`put-to-wall-put-to-store`), workload visualisation
- **Replenishment** (`replenishment`): immediate, min-max, zone threshold, strategies, over location capacity, kanban
- **Across warehouse**: work policies, work classes, workers, cross-docking, cycle counting, partial location counting, work blocking, work split, work pool change
- **Configuration**: warehouse configuration, location directives, work templates, location profile, location status, location stocking limits (`location-stocking-limits`), zones, wave templates, container and license plate labels, GS1 barcodes (`gs1-barcodes`), mobile device disposition codes, mobile app (`install-configure-warehouse-management-app`)
- **Administration**: work exceptions log, process mining of material movement, telemetry
- **WMS-only mode**: external ERP, external shared warehouses, despatch advice for transfers

### 1.6 Zoho Inventory
Base: `https://www.zoho.com/in/inventory/help/<path>`; features page `https://www.zoho.com/in/inventory/features/`.
- **Warehouses**: multi-warehouse, Transfer Orders (`warehouses/transfer-orders.html`), Bin Locations with Zones (`bin-locations/`), Putaways, Move Orders
- **Picklists** (`picklist/`): optional module, preferred bin, create from SO or in bulk, assign picker, item status
- **Packages** (`sales-orders/packages.html`): package slip, qty to pack, Package Geometry
- **Shipments** (`sales-orders/shipments.html`): manual, via carrier, multi-package, mark delivered or undelivered
- **Returns**: RMA / Sales Returns (receive, credit note, refund); Purchase Receives; Purchase Returns
- **Other**: Backorders, Drop Shipments, Delivery Challan, Inventory Adjustments (quantity, value, reasons), Barcode Scanning, Batch and Serial tracking, Reorder points, e-way bill, carrier integrations (Shiprocket, Delhivery, EasyPost)
- **Warehouse Reports** (`reports/warehouse-reports.html`): Warehouse Details, Bin Location Details, Transfer Order Summary and Details, Picklist Summary and Details

### 1.7 Unicommerce Uniware
Base: `https://support.unicommerce.com/index.php/knowledge-base/<slug>/` (categories: Warehouse Management, Order Processing, Outbound Processes, Returns Management, Uniware Mobile App, New Packing Flow, Dashboards and Reports, Procurement).
- **Procurement / inbound**: PO, ASN search, GRN, click-free receiving, expiry capture at GRN or QC, Gatepass (outbound transfer) and its putaway
- **Putaway** (each its own screen): GRN item, picklist item, cancelled item, courier-returned item, received returns, gatepass item, reverse-pickup item, shelf transfer; by handheld
- **Warehouse set-up**: Shelves, create shelf code, shelf capacity and auto putaway split %, ageing-based shelf, FIFO, volumetric weight, layout overview
- **Inventory**: Inventory Reservation, Inventory adjustment, Cycle count (item traceability, `cycle-count-initiate-inventory-auditing-procedure-via-uniware`), Kitting / de-kitting, bundles
- **Order processing**: verify orders, Shipments table, set priority, Picklist (create manual or auto, receive, close; `what-is-a-picklist`), picking types: zone and batch (`types-of-warehouse-order-picking-processes`), picker management, batching and handheld picking
- **New packing flow**: staging and bundling, pigeonhole staging and invoicing shelf, enforced shipment and bundle sorting, shipment item processing page, quick pack, shortcut keys and focus mode, gift wrap, multi-EAN scanning, box scanning, box pack slips (`how-to-create-box-pack-slips...`), package types, outbound QC by image scan, zero-click print
- **Dispatch**: Courier allocation (Fastlane), Manifest (`what-is-a-manifest...`), Quick Dispatch, force dispatch in bulk, shipping package timeline
- **Returns**: types RTO and CIR (`type-of-returns`), reverse pickup, courier returns, customer returns, return manifest, unidentified package handling, inbound QC by image scan, return routing at facility, putaway of returns, auto putaway of returnables
- **Routing**: proximity-based facility allocation, auto order routing for unfulfillable items, facility grouping
- **Mobile app**: order processing via app, inventory management via app, camera barcode scanning
- **Dashboards and reports**: Fulfillment, Inventory, Return, Sales, Payments dashboards; picklist report, putaway export, transaction ledger, reverse pickup export, scheduled reports
- **Videos** (pages found, not transcribed): see section 5.

### 1.8 Increff WMS (and OMS)
Base: `https://www.increff.com/solution/warehouse-management-system`, `https://www.increff.com/solution/order-management-system`, `https://support.increff.com/support/solutions/articles/<id>`.
- **Advanced inventory management**: serial code per item (scan-based), no wall-to-wall audits (continuous count), FIFO and FEFO, unit-of-measure bulk break, virtual bundles and kitting
- **E-commerce fulfilment**: dynamic wave picking by channel or ship time, guided picking (visual and audio), scan-based packing with packing lists and labels
- **Returns management**: gate entry, GRN, multi-step QC, photo and video capture, restock / vendor return / quarantine, intake at any warehouse, visual proof at dispatch
- **UI**: modules for receiving, putaway, picking, packing, dispatch, returns, audit; role-based access; handheld set-up (`36000091866`)
- **Bulk / wholesale features; Cross-docking**
- **Analytics (Assure reports, `36000218201`)**: Control Tower, Dashboard, inward GRN reports, outward B2B / B2C reports, manifest report, productivity report, gate entry report, return order report, QC reject reasons, Bin Locations report, Not Putaway report
- **QC fail reasons list** (`36000229616`); channel-wise returns (`36000237699`, `36000238197`)
- **OMS**: smart routing (minimise distance or shipments), splitting, clusters, allocation and replenishment planning (new season, interstore, dark store)

### 1.9 Vinculum Vin WMS
Base: `https://www.vinculumgroup.com/use-cases/b2b-warehousing-b2c-fulfillment/brands/` (marketing only).
- Inventory serialization; inbound and outbound rules; warehouse setup (zones, bins, lots, receipt validation, putaway rules); real-time inventory (view, move, adjust, stock take); soft block inventory per channel; multi-client, multi-company; 50+ last-mile integrations; 3PL billing and contract; reverse logistics for vendor and customer; automated replenishment from daily orders; multiple order allocation; Android and Windows handhelds; reports (GRN, manifest, pick-pack, invoice, 30+)
- **Vin OMS / OMNI** (`https://www.vinculumgroup.com/`): BOPIS, BORIS, ship-from-store, endless aisle

### 1.10 Oracle NetSuite WMS
Base: `https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/<section>` (book `book_156356229851`, tree saved as `netsuite-wms-toc.md`).
- **Setup**: roles and permissions, locations with bins, item process families and groups, inventory statuses, pick decomposition units, item aliases, order types, UCC code, adjustment reasons, carrier service levels, wave criteria templates, pick strategies (`section_1551132634`), putaway strategies (`section_4436271568`), bin blocking for picking, mobile app set-up, bar codes (composite, GS1, HIBC), mobile printing, shipping integration, EDI
- **Mobile device basics**: bins on the app, inventory status, multiple UOM, mobile transactions
- **Inbound**: receiving orders (also by scan), receiving with landed cost, inbound shipment orders, item receipts (deferred posting, reverse), item putaway (strategies, staging at receiving), putaway with carts
- **Inventory processing**: transfers (bin, warehouse, cart), inventory search, inventory counts (manual, calculated, cycle count plans, recount, approve), work order picking, vendor-return picking, replenishment (plans, scheduled bin replenishment, primary bins, carts), change inventory status
- **Outbound**: release orders to warehouse, pick task decomposition, wave transactions (`section_1548078883`), wave release schedule, pick task assignment, pick ticket printing, picking (single order, multiple orders, bulk, zone, partial and zero picks, expired items), packing (packing lists, cartons and pallets), shipping (WMS ship manifest records, shipping integration, ASNs)
- **Other**: consigned inventory

### 1.11 Manhattan Active Warehouse
Base: `https://www.manh.com/solutions/supply-chain-execution/warehouse-management` (feature names only).
- Optimize: dynamic work release, optimized slotting, dynamic replenishment, pick path / task / cubing optimisation
- Orchestrate: unified distribution control, order streaming and shipment orchestration, embedded WES (automation), AI agents (wave coordinator, shipping supervisor, associate)
- Execute: multi-channel fulfilment, inbound flow management (appointments, gate and yard, receive, sort, audit, ASN, cross-dock), outbound flow management (packing, staging, loading)
- Sibling products: Labor Management, Slotting Optimization, Yard Management

---------------------------------------------------------------------
## 2. Union list (de-duplicated, functional names)
---------------------------------------------------------------------
Group letters: I inbound, S storage and putaway, O outbound planning, P picking, K packing, H shipping, R returns, C counts, Z replenishment and transfers, M handheld and labour, L labels, D reports, X other.

| ID | Sub-module | Products |
|---|---|---|
| I-01 | Advance shipping notice / inbound load / expected-receipt document | GIN SAP D365 UNI NS MAN |
| I-02 | Gate entry / arrival record (vehicle, LR/AWB, documents) | GIN SAP INC MAN |
| I-03 | Yard and dock appointments, trailer check-in | SAP MAN |
| I-04 | Receive against PO / GRN with scan | GIN ODO ERP SAP D365 ZOH UNI INC VIN NS MAN |
| I-05 | Receipt discrepancy: short, damaged, excess, carrier claim | GIN D365 UNI INC |
| I-06 | Landed cost at receipt | ODO ERP NS |
| I-07 | Inbound quality inspection (pass, fail, hold) | ODO ERP SAP D365 UNI INC |
| I-08 | Inventory status: quarantine, blocked, rejected zone | ODO ERP D365 NS INC |
| I-09 | Cross-dock / flow-through | ODO SAP D365 INC MAN |
| I-10 | Receiving area / staging, multi-step receipt | ODO SAP D365 NS |
| S-01 | Putaway task list / queue | GIN SAP D365 NS UNI ZOH INC VIN MAN |
| S-02 | Putaway rules / strategy | ODO ERP SAP D365 NS UNI VIN MAN |
| S-03 | Bin suggestion: same item together, within capacity | ODO ERP SAP D365 UNI GIN |
| S-04 | Putaway confirmed by scanning bin then item | GIN UNI NS D365 INC |
| S-05 | Putaway of returns, cancelled and courier-returned items | UNI INC |
| S-06 | Putaway with carts (several tasks per trip) | NS |
| S-07 | Location hierarchy: warehouse, zone, rack, bin | GIN ODO ERP SAP D365 ZOH UNI INC VIN NS MAN |
| S-08 | Bin capacity limit | GIN ODO ERP SAP D365 UNI |
| S-09 | Bin mixing rule / storage category / bin type | ODO SAP D365 GIN |
| S-10 | Bin sequence / pick path order | GIN SAP D365 NS MAN |
| S-11 | Bin blocking / lock for picking or counting | GIN SAP D365 NS |
| S-12 | Bin merge / demerge / consolidation | GIN D365 |
| S-13 | Bin-to-bin move / relocation | GIN ODO ERP SAP D365 ZOH UNI NS MAN |
| S-14 | Fixed pick face / preferred bin per SKU | GIN ZOH SAP D365 NS MAN |
| S-15 | Slotting optimisation | D365 MAN |
| S-16 | Handling units / license plates / pallets | SAP D365 ODO NS |
| S-17 | Staging bin for picked-not-packed stock | GIN UNI SAP NS |
| S-18 | Lot / batch tracking in bins | ODO ERP SAP D365 ZOH UNI NS |
| O-01 | Stock reservation / allocation to order | GIN ODO ERP SAP D365 ZOH UNI VIN NS |
| O-02 | Channel-wise inventory block or buffer | UNI INC VIN |
| O-03 | Order routing / split across warehouses and stores | UNI INC VIN MAN |
| O-04 | Partial shipment / backorder (ship what is available) | ODO ERP D365 ZOH UNI INC NS |
| O-05 | Wave planning and release (templates, schedule) | ODO SAP D365 NS INC MAN |
| O-06 | Order priority / SLA / courier cut-off | UNI INC MAN |
| O-07 | Release to warehouse / order verification step | SAP D365 UNI NS |
| O-08 | Shipment consolidation | D365 MAN |
| P-01 | Pick list for one order or shipment | GIN ODO ERP SAP D365 ZOH UNI INC VIN NS MAN |
| P-02 | Batch picking (many orders, one picker) | GIN ODO D365 UNI NS INC |
| P-03 | Wave picking | ODO SAP D365 NS INC MAN |
| P-04 | Cluster picking (several orders on one cart) | ODO D365 NS |
| P-05 | Zone picking | SAP D365 UNI NS MAN |
| P-06 | Bulk picking (pick total, sort afterwards) | ODO UNI NS INC |
| P-07 | Guided pick path (bin order) | GIN SAP D365 NS INC MAN |
| P-08 | Pick confirmed by scan (bin, SKU, qty) | GIN ODO SAP D365 ZOH UNI INC VIN NS MAN |
| P-09 | Short pick with reason and handling | SAP D365 UNI NS |
| P-10 | Over-pick | D365 |
| P-11 | Assign picklist to picker, picker productivity | GIN ZOH UNI NS D365 SAP INC MAN |
| P-12 | Removal strategy (FIFO, FEFO, closest) | GIN ODO ERP SAP D365 UNI NS INC |
| P-13 | Pick for production / work orders | ODO ERP SAP NS |
| P-14 | Block picking of expired stock | UNI NS INC |
| K-01 | Pack station, scan-to-pack | GIN ODO ERP D365 ZOH UNI INC VIN NS MAN |
| K-02 | Multi-box shipments and box pack slips | ODO D365 ZOH UNI NS |
| K-03 | Package types, weight, dimensions, volumetric weight | ODO ERP SAP D365 ZOH UNI |
| K-04 | Cartonisation / cubing suggestion | D365 MAN |
| K-05 | Outbound QC at pack (checks, image scan) | UNI INC |
| K-06 | Sorting: put wall, pigeonhole, staging shelf | D365 UNI SAP |
| K-07 | Invoice print at pack | GIN ZOH UNI INC VIN NS |
| K-08 | Packing slip / packing list print | ODO ERP ZOH UNI D365 NS |
| K-09 | Gift wrap / gift message | UNI |
| K-10 | Serial / IMEI capture | ODO ERP D365 UNI INC NS VIN |
| K-11 | Photo or video proof at dispatch and at return | INC UNI |
| H-01 | Manifest / courier handover by scan | GIN UNI INC VIN NS |
| H-02 | Quick dispatch (scan to ship, no manifest) | UNI |
| H-03 | Carrier integration: AWB, label, tracking sync | GIN ODO ERP D365 ZOH UNI INC VIN NS |
| H-04 | Automatic courier allocation rules | UNI INC D365 |
| H-05 | Shipment status to delivered, undelivered, attempts | ODO ERP D365 ZOH UNI INC VIN |
| H-06 | Load building, dock door, trailer loading | SAP D365 MAN |
| H-07 | Own-fleet delivery trips, route optimisation | ERP |
| H-08 | E-way bill at dispatch | GIN ZOH UNI |
| H-09 | Delivery challan (non-sale movement document) | GIN ODO ERP ZOH |
| H-10 | Outbound ASN to a B2B customer | SAP NS MAN |
| R-01 | Customer return (RMA) intake and receipt | GIN ODO ERP ZOH UNI INC VIN NS D365 |
| R-02 | RTO vs customer-initiated return | UNI INC VIN |
| R-03 | Reverse pickup booking | UNI VIN |
| R-04 | Return manifest (courier returns received by scan) | UNI |
| R-05 | Unidentified / unannounced return | UNI INC D365 |
| R-06 | Return inspection, grading, disposition (restock, rework, vendor, quarantine) | ODO ERP D365 UNI INC |
| R-07 | Return putaway | UNI INC |
| R-08 | Return routing to another facility | UNI INC |
| R-09 | Return to supplier / vendor return | GIN ODO ERP ZOH D365 NS INC |
| C-01 | Cycle / section count plan (scope zone or bin, due date) | GIN ODO ERP SAP D365 UNI NS INC |
| C-02 | Recurring count schedule (weekly, quarterly) | SAP D365 NS ODO |
| C-03 | Blind handheld count | GIN ERP D365 UNI NS |
| C-04 | Variance review, approve, recount | GIN SAP D365 UNI NS |
| C-05 | Freeze / lock stock during a count | GIN SAP D365 |
| C-06 | Inventory adjustment with reason codes | GIN ODO ERP SAP D365 ZOH UNI NS |
| Z-01 | Pick-face replenishment from reserve bins | SAP D365 NS MAN VIN |
| Z-02 | Min/max restock suggestions | ODO ERP ZOH D365 UNI INC VIN NS MAN |
| Z-03 | Allocation planning: new season, new store, interstore | INC MAN |
| Z-04 | Transfer order warehouse to store (dispatch, receive) | GIN ODO ERP SAP D365 ZOH UNI NS VIN |
| Z-05 | In-transit stock tracking | GIN ODO ERP ZOH D365 |
| Z-06 | Carton / packet scan at transfer receipt | GIN D365 NS |
| M-01 | Handheld / mobile scanning app | GIN ODO SAP D365 ZOH UNI INC VIN NS MAN |
| M-02 | Camera barcode scanning on a phone | ODO UNI ZOH ERP |
| M-03 | Work / task queue | D365 SAP NS UNI INC |
| M-04 | Work templates, work classes, pools | D365 SAP |
| M-05 | Configurable mobile screens | D365 NS SAP |
| M-06 | Voice, RFID, automation (WES) | SAP INC MAN D365 |
| M-07 | Role-based warehouse permissions | GIN NS UNI INC D365 |
| L-01 | SKU barcode label print | GIN ODO ERP D365 ZOH UNI INC VIN NS |
| L-02 | Bin / location label | GIN D365 SAP UNI NS |
| L-03 | Carton / container / pallet label | D365 SAP NS ODO |
| L-04 | GS1 / barcode nomenclature support | GIN ODO D365 NS MAN |
| L-05 | Carrier shipping label (AWB label) | ODO ZOH UNI INC VIN NS D365 |
| L-06 | Barcode print log / history | GIN UNI |
| L-07 | Label printer set-up, zero-click print | UNI NS D365 ODO |
| L-08 | Several barcodes / aliases per SKU | UNI NS ODO ERP |
| D-01 | Warehouse overview dashboard | UNI INC ODO D365 SAP MAN |
| D-02 | Bin-wise stock and occupancy report | GIN ZOH ODO INC ERP |
| D-03 | Putaway backlog / not-putaway report | INC UNI |
| D-04 | Pick history / picklist register | GIN ZOH UNI |
| D-05 | Reservation register | GIN UNI |
| D-06 | Manifest report by courier | INC VIN UNI |
| D-07 | Inbound / GRN register | GIN INC VIN UNI ZOH |
| D-08 | Operator productivity report | INC UNI MAN SAP GIN |
| D-09 | Stock ledger / movement report | GIN ODO ERP ZOH UNI D365 |
| D-10 | Pick-pack status tracker | GIN UNI INC |
| D-11 | Scheduled reports, bulk import and export | GIN ZOH ERP UNI INC |
| D-12 | Control tower / fulfilment SLA metrics | INC UNI MAN |
| D-13 | Warehouse API, webhooks, WMS-only mode, 3PL link | GIN D365 UNI VIN NS INC |
| X-01 | Kitting, bundles, de-kitting | ODO ERP SAP UNI INC |
| X-02 | 3PL billing and contract management | VIN INC |
| X-03 | Multi-client warehouse | VIN INC MAN |
| X-04 | Consignment stock | ODO NS |
| X-05 | Drop shipping | ODO ZOH |
| X-06 | Ship from store, BOPIS, endless aisle | VIN INC UNI D365 MAN |
| X-07 | Unit-of-measure bulk break (case, carton, each) | INC SAP NS D365 ODO ZOH |

Counts: 127 union rows.

---------------------------------------------------------------------
## 3. ENZI match (verified against code, not only the plan)
---------------------------------------------------------------------
Paths: console routes `apps/web/app/(console)/...`, handheld `apps/web/app/(handheld)/m/...`, modules `apps/web/src/modules/...`, domain `packages/domain/src/...`.
Also checked: the wave 3 worktree. Tasks, overview and reports are already on main (`warehouse/tasks`, `warehouse/page.tsx`, `warehouse/reports`).
"Disc" = `sources/discovery-answers.md` section.

| ID | Status | Evidence / what is missing |
|---|---|---|
| I-01 | Partial | `/warehouse/arrivals` gate entry per PO; no supplier ASN, no expected cartons list. Plan Phase 4 "ASN beyond the gate checklist" is out of scope. |
| I-02 | Built | `/warehouse/arrivals` (+new, view); `domain/warehouse/arrival.ts`; 5.5 documents checklist, missing-documents warning. |
| I-03 | Out of scope | One small warehouse. Plan Phase 4 Out of scope (yard/dock); benchmark "Dropped as N/A". No discovery answer asks for it. |
| I-04 | Partial | Desktop receipt built: `/buying/receipts` (links arrival). Scan receiving exists only for transfers (`/m/receive`); no handheld receipt against a PO. |
| I-05 | Built | `domain/procurement/receipt.ts` damagedQty, CLAIM_STATUSES, attachments; transfers received-short + resolve (`stock/transfer.ts`). Disc 5.8. |
| I-06 | Missing | No landed cost in Buying or Warehouse (grep). Not in any discovery answer. |
| I-07 | Built | `/stock/inspection` (release, hold); AQL sampling waits for Making phase. |
| I-08 | Built | Ledger states held, rejected, rework, awaiting-inspection; returns zone (ADR-035 #3); `domain/warehouse/putaway.ts`. |
| I-09 | Out of scope | Benchmark "Dropped as N/A: cross-docking". Transfers go twice a week (Disc 9.3). |
| I-10 | Built | Unbinned pieces = receiving area (ADR-035 #2); `putawayQueue`. |
| S-01 | Built | `/warehouse/putaway`; `putawayQueue`. |
| S-02 | Built | One fixed `suggestBins` function by design (ADR-035 #3). No rule engine. |
| S-03 | Built | `suggestBins`: same style-colour with room, then first empty bin; respects maxPieces. |
| S-04 | Built | `/m/putaway` (scan SKU, suggested bin, scan bin, qty); `planPutaway`. |
| S-05 | Built | Returns and inspected stock land unbinned and join the one putaway queue (plan Out of scope: separate returns queue). |
| S-06 | Missing | One task at a time on `/m/putaway`. |
| S-07 | Built | `/stock/locations` zones, racks, bins (codes `A-01-03`); Disc 6.3. |
| S-08 | Partial | `maxPieces` per bin (`/stock/locations`, `masters.ts`). Pieces only; no weight or volume limit. |
| S-09 | Partial | `oneStyleColour` flag only. No bin types or storage categories. |
| S-10 | Built | `domain/warehouse/pick.ts` `pickPath` by zone, rack, bin. |
| S-11 | Missing | No bin block flag. Count freezes expected quantities only. |
| S-12 | Partial | `/stock/moves` moves pieces bin to bin; no merge-bins action. |
| S-13 | Built | `/stock/moves` (paired bin-move). |
| S-14 | Missing | Chaotic storage chosen (ADR-035 #3, plan open question 3). No preferred or fixed pick bin. |
| S-15 | Missing | No slotting. Benchmark P3. |
| S-16 | Partial | Cartons per transfer (`TR-000004-C1`) only. No pallets or license plates. |
| S-17 | Partial | Picked pieces stay reserved in the source bin (ledger refType). No staging bin. |
| S-18 | Built | Ledger rows per bin x lot; putaway, picks and counts handle lots (ADR-035 addendum 1). |
| O-01 | Built | Reserved at payment (Disc 7.3); `/selling/orders`; ADR-035 #2. |
| O-02 | Built | Last 2 units kept back online (Disc 7.4); `sales/order.ts`, `stock/ledger.ts`. |
| O-03 | Out of scope | Plan Phase 4 Out of scope (routing, splitting). Single ship-from node until Disc 6.1 (TBD) and 8.5 (later) are answered. |
| O-04 | Built | Disc 7.7. `/selling/shipments` fulfil panel ships what is free; rest later. |
| O-05 | Out of scope | Plan Phase 4 Out of scope (wave picking, P3). |
| O-06 | Missing | No priority, SLA or cut-off on shipments. Plan open question 8 (cut-off time) is open. |
| O-07 | Built | "Start picking" creates one shipment per selected order (`/warehouse/order-picks`). |
| O-08 | Out of scope | Orders are 1 to 3 pieces (plan Phase 4 rationale). |
| P-01 | Built | `/warehouse/order-picks`; pick list print in `selling/shipments/fulfil-panel.tsx`. |
| P-02 | Built | `/warehouse/transfer-batches` (Tue/Fri), one combined list; online combined list. Disc 9.3. |
| P-03 | Out of scope | Plan Phase 4 Out of scope (wave picking). |
| P-04 | Missing | Not built. Cartons sorted per store at the output of a batch (similar goal). |
| P-05 | Missing | One picker, one warehouse. Pick path sorts by zone. |
| P-06 | Built | Combined batch pick list then cartons per store (`transfer-batches`, `cartons.tsx`). |
| P-07 | Built | `pickPath`; `/m/pick` shows next row in bin order. |
| P-08 | Built | `/m/pick`: scan bin then SKU (`warehouse/scan.ts`). |
| P-09 | Built | `PickShort` with reason, lower 4-week seller loses first (Disc 9.2), raises a bin-count task (`warehouse/pick-shorts`). |
| P-10 | Missing | Not built. Rare in apparel. |
| P-11 | Out of scope | ADR-035 #8: no task engine or assignment; benchmark "N/A: productivity". Tasks are derived per role (`/warehouse/tasks`). |
| P-12 | Out of scope | Plan Phase 4 Out of scope (FIFO by lot). Pick takes binned stock in path order. |
| P-13 | Later phase | Phase 5 Production (material issue). |
| P-14 | Out of scope | Apparel, no expiry; benchmark "Dropped as N/A: FEFO/expiry". |
| K-01 | Partial | Pack per row via `packShipment` on `/warehouse/order-picks`. No pack station, no scan per piece. Plan Out of scope. |
| K-02 | Out of scope | Plan Phase 4 Out of scope (orders 1 to 3 pieces; courier undecided, Disc 9.4). |
| K-03 | Missing | No package type, weight or dimensions on shipments. Needed once a courier is chosen (Disc 9.4). |
| K-04 | Missing | Benchmark P3. |
| K-05 | Missing | No outbound QC step. |
| K-06 | Missing | Single-piece orders. P3. |
| K-07 | Partial | Tax invoice print: `/selling/tax-invoices` (`tax-invoice-print.tsx`). Not tied to the pack step. |
| K-08 | Missing | Pick list prints; no packing slip for the box. |
| K-09 | Missing | Not asked in discovery. |
| K-10 | Out of scope | Benchmark P1-4: piece-level serials only if return fraud shows up; Disc 6.4 undecided. |
| K-11 | Missing | Receipts accept attachments (5.8 damage photos); nothing at dispatch or on returns. |
| H-01 | Built | `/warehouse/manifests`; `domain/warehouse/manifest.ts`; close ships all or nothing. Couriers are demo. |
| H-02 | Missing | Not built. |
| H-03 | Partial | Demo couriers Delhivery, Blue Dart, DTDC and `DEMO-AWB-` numbers (`manifests/data.ts`). Real APIs wait for Disc 9.4. |
| H-04 | Missing | Courier chosen by hand per manifest. Disc 9.4 undecided. |
| H-05 | Built | `sales/shipment.ts`: out-for-delivery, delivered, undelivered, rto-in-transit, rto-received; MAX_ATTEMPTS 3 (Disc 9.9). |
| H-06 | Out of scope | Plan Phase 4 Out of scope (yard/dock). |
| H-07 | Out of scope | Couriers carry parcels (Disc 9.4). |
| H-08 | Missing | No e-way bill anywhere in code. GST adviser confirms details (Disc 7.10). |
| H-09 | Missing | Transfers have a dispatch document, no GST delivery challan. |
| H-10 | Out of scope | Discovery describes consumer and own-store channels only. |
| R-01 | Built | `/selling/customer-returns` (web, rto, store); Disc 9.5 to 9.8. |
| R-02 | Built | `RETURN_TYPES` web, rto, store (`sales/customer-return.ts`). |
| R-03 | Missing | Customer ships back or brings to store; no reverse pickup booking. Courier undecided. |
| R-04 | Missing | RTO parcels are marked received on the return, no scan list. |
| R-05 | Missing | A return needs its order. |
| R-06 | Built | Inspection ready / rework / rejected per SKU (`Inspection`); Disc 9.8. No "hold" outcome and no reason taxonomy. |
| R-07 | Built | Inspected pieces land unbinned and join `/warehouse/putaway`. |
| R-08 | Built | Web and RTO come back to Bhiwandi, store returns to the store (`customer-return.ts`). |
| R-09 | Built | `/buying/returns`; QC reject outcome. |
| C-01 | Built | `/stock/counts` section or full, zones and bins, due date; Disc 6.6. |
| C-02 | Partial | Counts are created by hand with a due date; no recurring weekly or quarterly plan (`counts/count-form.tsx`). Disc 6.6 asks for it. |
| C-03 | Built | `/m/count` blind counts. |
| C-04 | Built | Statuses submitted, review, recount-requested, approved; head office approves (Disc 6.8). |
| C-05 | Partial | `frozenAt` freezes expected quantities only; moves are not blocked. |
| C-06 | Built | `/stock/adjustments` reasons damaged, found, theft-loss, sample, data-correction; head office only (Disc 6.8). |
| Z-01 | Out of scope | Plan Phase 4 Out of scope (pick-face replenishment; chaotic storage). |
| Z-02 | Built | `/stock/replenishment` min/max per style and size (Disc 9.1). |
| Z-03 | Missing | Opening stock by city demand (Disc 6.5) has no planner screen. |
| Z-04 | Built | `/stock/transfers`; `/m/receive`; Disc 9.3, 8.10. |
| Z-05 | Built | State on-the-way in the ledger. |
| Z-06 | Built | Carton scan on `/m/receive`; carton codes (ADR-035). |
| M-01 | Built | `/m/receive`, `/m/putaway`, `/m/pick`, `/m/count`; keyboard-wedge `ScanField`. Disc 8.1. |
| M-02 | Out of scope | ADR-035 #5: no camera or device API; handhelds are in Disc 8.1. |
| M-03 | Built | `/warehouse/tasks`; `modules/warehouse/tasks/build.ts`; `/m` home shows tasks. |
| M-04 | Out of scope | ADR-035 #8. |
| M-05 | Out of scope | Not needed for one warehouse. |
| M-06 | Out of scope | Benchmark: N/A. |
| M-07 | Built | Area `warehouse` plus per-action RBAC (ADR-035 #1). |
| L-01 | Built | `/warehouse/labels` SKU labels, print page; symbology waits for Disc 6.4. |
| L-02 | Built | Bin labels (same screen). |
| L-03 | Built | Carton labels per transfer. |
| L-04 | Out of scope | Disc 6.4 not decided; ADR-035 #5. |
| L-05 | Missing | No AWB label. Waits for courier (Disc 9.4). |
| L-06 | Missing | Not built; GS1-128 carton labels cut in E6 (ADR-192, FQ2). |
| L-07 | Out of scope | ADR-035 #5: no printer API; print-styled pages. |
| L-08 | Missing | One code per SKU: E6 gives each SKU one GTIN, no supplier barcodes (FQ3). |
| D-01 | Built | `/warehouse` overview tiles (`modules/warehouse/overview`). |
| D-02 | Built | `/warehouse/reports` bin occupancy and rule breaches; `/stock/levels`. |
| D-03 | Built | `/warehouse/reports` put-away backlog by age; attention item `putaway-waiting`. |
| D-04 | Built | `/warehouse/reports` picks register with shorts. |
| D-05 | Missing | No reservation register in Warehouse. |
| D-06 | Built | `/warehouse/reports` manifests by courier. |
| D-07 | Built | `/warehouse/reports` arrivals register with document status; Buying receipts. |
| D-08 | Out of scope | Benchmark "Dropped as N/A: operator productivity". |
| D-09 | Built | `/stock/moves`, `/stock/reports` movements register. |
| D-10 | Built | `/selling/shipments` list with status chips. |
| D-11 | Partial | CSV download on warehouse reports (plan S4.4.3). No scheduled reports, no bulk import. |
| D-12 | Missing | No SLA or turnaround metric. |
| D-13 | Out of scope | 3PL link waits for Disc 6.2 (not decided); plan Phase 4 Out of scope. |
| X-01 | Missing | Not asked in discovery. |
| X-02 | Out of scope | Disc 6.2 not decided; demo uses own staff (ADR-035 #6). |
| X-03 | Out of scope | Same as X-02. |
| X-04 | Out of scope | No discovery answer needs it. |
| X-05 | Out of scope | Stock is held by ENZI; factories ship to India, not to customers (Disc 5.1). |
| X-06 | Later phase | Disc 8.5 "Later"; benchmark P3-2. No phase number assigned yet. |
| X-07 | Out of scope | Whole pieces only (ADR-035 addendum 1). |

Status counts (127 rows): Built 54, Partial 13, Missing 30, Out of scope 28, Later phase 2.

---------------------------------------------------------------------
## 4. Gaps ranked
---------------------------------------------------------------------
Only rows that are Missing or Partial are ranked. "Out of scope" and "Later phase" rows are not gaps.

### P1 (expected by ENZI's answers, or near-universal and needed for a credible demo)
- **I-04 Handheld receipt against a PO or arrival** (scan SKU, count vs expected, damaged, short). All 11 products receive against a PO and most scan it. Disc 8.1 gives the floor a handheld. Today only transfers are scanned.
- **C-02 Recurring count plan.** Disc 6.6 wants weekly section counts and a quarterly full count. SAP, D365, NS, ODO have scheduled plans. ENZI creates each count by hand.
- **K-08 Packing slip print at pack.** ERP, ZOH, UNI, NS, D365, ODO print one. A pick, pack, ship demo ends without the paper that goes in the box.

### P2
- **K-03 Package type, weight, dimensions** (ODO ERP SAP D365 ZOH UNI). Couriers quote on these once Disc 9.4 is answered.
- **L-05 Carrier shipping label** (7 products). Waits for the courier decision.
- **H-08 E-way bill and H-09 GST delivery challan** (GIN ZOH UNI; GIN ZOH ERP ODO). India compliance for store transfers; adviser to confirm (Disc 7.10).
- **P-11 Picker assignment** (8 products). ADR-035 #8 chose none; revisit if more than one picker.
- **I-01 ASN with expected cartons** (GIN SAP D365 UNI NS MAN). Lets receiving compare scan vs expected.
- **O-06 Priority, cut-off, SLA** (UNI INC MAN). Plan open question 8 (courier cut-off).
- **S-14 Preferred or fixed pick bin** (GIN ZOH SAP D365 NS MAN). Plan open question 3; decide with the client.
- **R-06 Return "hold" outcome and QC reason list** (UNI INC D365). INC lists standard fail reasons; ENZI has three outcomes.
- **S-08 / S-09 Capacity by weight, bin types** (ODO SAP D365 GIN). Pieces and one-style flag cover the demo.
- **C-05 Freeze stock during a count** (GIN SAP D365). Prevents moves while counting.
- **K-07 Invoice print at the pack step** (GIN ZOH UNI INC VIN NS). Exists in Selling, not linked.
- **K-01 Scan-to-pack** (10 products). Plan chose no pack station.

### P3
- S-06 putaway carts (NS); S-11 bin blocking (GIN SAP D365 NS); S-12 bin merge (GIN D365); S-15 slotting (D365 MAN); S-16 pallets (SAP D365 ODO NS); S-17 staging bin (GIN UNI SAP NS).
- P-04 cluster picking (ODO D365 NS); P-05 zone picking (SAP D365 UNI NS MAN); P-10 over-pick (D365).
- K-04 cubing (D365 MAN); K-05 outbound QC (UNI INC); K-06 sorting wall (D365 UNI SAP); K-09 gift wrap (UNI); K-11 photo/video proof (INC UNI).
- H-02 quick dispatch (UNI); H-04 auto courier rules (UNI INC D365).
- R-03 reverse pickup (UNI VIN); R-04 return manifest (UNI); R-05 unidentified return (UNI INC D365).
- Z-03 allocation planner (INC MAN); L-06 print log (GIN UNI); L-08 several barcodes per SKU (UNI NS ODO ERP).
- D-05 reservation register (GIN UNI); D-11 scheduled reports (5 products); D-12 SLA dashboard (INC UNI MAN).
- I-06 landed cost (ODO ERP NS); X-01 kitting (ODO ERP SAP UNI INC).

---------------------------------------------------------------------
## 5. Sources
---------------------------------------------------------------------
Raw copies: `sources/benchmark/census-raw/warehouse/<key>.md` (URL on line 1).

### 5.1 Reached
- Ginesys: https://www.ginesys.in/products/retail-erp/warehouse-management (`ginesys-wms`); wiki pages by id `ginesys-<id>.md` for 28847411, 28847418, 28848033, 28856966, 28856985, 28857244, 28857314, 28857404, 28857428, 28870080, 28871385, 28880249, 28880290, 28880360, 28880369, 28880446, 28908581, 28913730, 28915225, 28916328, 28916908, 28916935, 28955185, 28965229, 28965392, 1370095628, 1378811949 (all under https://ginesysone.atlassian.net/wiki/spaces/PUB/pages/<id>; read through the public Confluence REST API).
- Odoo (17.0 and 18.0 docs, `odoo-*`): inventory menu, barcode menu, warehouses and storage, shipping and receiving, daily operations, batch, cluster (18.0), wave (18.0), reordering rules, putaway, cross-dock, cycle counts, scrap, reception report, inter-warehouse, reservation, delivery methods, multi-package, barcode receipts, barcode adjustments, barcode GS1, barcode setup. Base https://www.odoo.com/documentation/17.0/applications/inventory_and_mrp/
- ERPNext (`erpnext-*`): stock menu, warehouse, pick-list, putaway-rule, packing-slip, shipment, delivery-note, delivery-trip, quality-inspection, stock-reconciliation, stock-reservation, stock-entry, purchase-receipt, purchase-return, shipping-rule, auto-creation-of-material-request, how-to-manage-material-transfers-and-goods-in-transit, stock-ledger-report. Base https://docs.frappe.io/erpnext/user/manual/en/
- SAP EWM: https://learning.sap.com/courses/basic-customizing-in-sap-s-4hana-ewm/outlining-the-basics-of-sap-ewm; https://help.sap.com/doc/saphelp_ewm900/9.0/en-US/50/6502416225f023e10000000a155106/content.htm; earlier pages S1 to S7 in `docs/benchmark/warehouse.md`.
- D365 (`d365-*`): https://learn.microsoft.com/en-us/dynamics365/supply-chain/toc.json (warehouse tree) and pages replenishment, set-up-cluster-picking, packing-containers, wave-processing, cycle-counting, inbound-load-handling, sales-returns-unannounced, put-to-wall-put-to-store, small-parcel-shipping, gs1-barcodes, warehouse-slotting, warehouse-work-policies, location-stocking-limits, install-configure-warehouse-management-app, quality-check, outbound-sorting.
- Zoho (`zoho-*`): inventory features, warehouse-management-software, help: picklist, bin-locations, packages, shipments, sales-returns-overview, warehouse-reports, transfer-orders, warehouse-operations, inventory-adjustments, purchase-receive, inventory-reports, backorders, package-geometry, purchase-return-operations, delhivery, batch-tracking. Base https://www.zoho.com/in/inventory/
- Unicommerce (`uc-*`): about 38 knowledge-base pages (picklist, picking types, manifest, shipments, quick pack, quick dispatch, pigeonhole, staging and bundling, package types, batching on handheld, picker management, shelves, shelf capacity, cycle count, inventory reservation, putaway GRN, putaway shelf transfer, putaway returns, gatepass, GRN, RTO, types of returns, reverse logistics, return manifest, unidentified package, image-scan QC in and out, Fastlane, proximity allocation, FIFO, click-free receiving, mobile app order processing, dashboard, inventory dashboard, box pack slips, reorders, layout overview, zero-click print) plus 12 category listings. Base https://support.unicommerce.com/index.php/knowledge-base/
- Increff: https://www.increff.com/solution/warehouse-management-system; https://www.increff.com/solution/order-management-system; https://www.increff.com/blog/fashion-warehouse-management-system-essentials; https://support.increff.com/support/solutions (articles 36000091866 HHD, 36000194059, 36000218201 reports, 36000229616 QC reasons, 36000237699, 36000238196, 36000238197, 36000238214, 36000238501, 36000246424, 36000213651, 36000407255 routing).
- Vinculum: https://www.vinculumgroup.com/; https://www.vinculumgroup.com/use-cases/b2b-warehousing-b2c-fulfillment/brands/; https://www.vinculumgroup.com/use-cases/inventory-order-management/brands/; https://www.vinculumgroup.com/faqs/
- NetSuite (`netsuite-wms-*`): https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/toc.htm (Warehouse Management book) and chapter_156382517509, chapter_156382508723, section_1548078883, section_1541436052, section_1541443233, section_161643765683, section_1541441806, section_163034719923, section_1541442081, section_161894286213, article_6133902954.
- Manhattan: https://www.manh.com/solutions/supply-chain-execution/warehouse-management; https://www.manh.com/en-in/products/warehouse-management
- ENZI internal: `docs/benchmark/warehouse.md`, `sources/discovery-answers.md` 6 and 9 (also 5, 7, 8), `docs/plan.md` Phase 4, ADR-035 and addendum 1, code paths listed in section 3.

### 5.2 Videos
- Transcripts taken: **0**. `agent-reach youtube` returned RATE_LIMITED for the whole session.
- Pages with video found (IDs in `youtube-blocked-list.md`), to transcribe later:
  - Unicommerce: receive a picklist in multiple ways (https://www.youtube.com/watch?v=IJUzGEVKPbw), pack with product barcode scanning (Ejp6bcl6ndk), putaway shelf transfers (CKXW_eZxS18), receive B2C RTO and returns (0LNF1Pqoyp8), create a return manifest (VvUvHEtN9J4), order processing standard delivery (LCsejZzamjw), putaway gatepass bulk/each (AUJcZmHWumc), quality checks while packing (7MYsdle6sdA).
  - Ginesys Confluence attachments (not fetched): "BIN COUNT FULL.mp4", "Putaway (item + set scan).mp4", "Putaway (Batch + Serial).mp4", "Bin Audit Plan Creation and Activation".
- Not searched at all: Odoo, ERPNext, SAP EWM, D365, Zoho, Increff, Vinculum, NetSuite, Manhattan demos.

### 5.3 Not reached
- https://www.sap.com/products/scm/extended-warehouse-management.html (403)
- https://www.netsuite.com/portal/products/erp/warehouse-fulfillment/wms.shtml and `warehouse-fulfillment.shtml` (403)
- Zoho help for sales returns in Indian region and barcode scanning (403 / 404 paths)
- Vinculum product help site (no public docs), Vin WMS product page (404)
- https://help.sap.com/docs/... (JavaScript shell, no text)
- Firecrawl (VPN block); `agent-reach web` (rate-limited after about 30 reads)
- From the earlier "Not accessed" list, still not read: Lightspeed and Shopify POS transfers, LS Central warehouse pages, Apparel Magic and WFX size-grid ERPs (outside WMS core).
