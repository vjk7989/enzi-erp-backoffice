# Production / manufacturing benchmark: what leading ERPs and apparel suites offer, and what ENZI should add

Compiled 2026-12-10. Research only, no app code. Feeds the Production module (Selvedge B3 "Manufacturing", B2 "Quality control"; after Phase 2 "Stock", per ADR-014/032).
ENZI context: ENZI designers write tech packs in-house (2.11). Garments are made by overseas factories on CMT / job work, with fabric supplied by ENZI, by the factory, or mixed per factory and product (1.4, 4.1). Subcontracting by the factory is not allowed (4.4). Progress is updated by ENZI staff from factory reports (4.5). Nothing ships without a final-inspection pass (4.6). AQL 4.0, defects minor/major/critical (3.2, 3.3). Re-inspection after rework by the QC manager (3.8). Sample must be approved by designer and founder before bulk (2.6). Answers cited as "4.5" = discovery question 4.5.

Reading key. Y = documented in a page read. "k" = general product knowledge, no page read (do not rely on it). "-" = not offered or not documented in the page read. n/r = not read.

## 1. Sub-module map (production)

```
MAKE
├─ 1 Tech pack / specs (designer)
│  ├─ 1.1 Style master: cover, season, colourways, version     [A1]
│  ├─ 1.2 Flat sketches, point-of-measure chart + grading, tolerances   [A1]
│  ├─ 1.3 Construction notes (seams, stitch density, finishing)  [A1]
│  ├─ 1.4 Cost sheet (materials + CMT + target FOB)              [A1][G]
│  └─ 1.5 Revision log and approval (what changed, who approved) [A1][O5 ECO]
├─ 2 Bill of materials (BOM)
│  ├─ 2.1 Garment BOM: fabric, trims, thread, labels, hang tags, per size/colour   [A1][O1]
│  ├─ 2.2 Multi-level / sub-assemblies (collar, cuff, body)       [G][O1][D3]
│  ├─ 2.3 Consumption per garment (norm), waste %                 ENZI 4.2 undecided
│  ├─ 2.4 BOM versions and approval                               [D3][O5]
│  └─ 2.5 Overview with cost roll-up                              [O1 overview]
├─ 3 Sampling
│  ├─ 3.1 Stages: proto/fit sample, size set, pre-production (PP), top-of-production (TOP), shipment sample   [A1 k][G]
│  ├─ 3.2 Rounds (new round = new sample), comments, measurements vs spec
│  └─ 3.3 Approval gate before bulk: designer AND founder          ENZI 2.6; Buying already has Sample
├─ 4 Production planning and orders
│  ├─ 4.1 Production plan with size ratio, make-to-order / stock   [G]
│  ├─ 4.2 Production order / job order (CMT) to a factory          [G][D1][O2]
│  ├─ 4.3 Raw-material requirement and purchase for the lot        [G]
│  └─ 4.4 Subcontract / job-work order (vendor performs the step)  [O6][O7][S1][D4][D5]   ENZI: factory only; factory-subcontracting forbidden
├─ 5 Material issue to factory
│  ├─ 5.1 Issue of fabric and trims (planned vs issued)            [G][O7 resupply][S1]
│  ├─ 5.2 Material at vendor (stock of material provided to vendor)  [S1]
│  ├─ 5.3 Consumption report and adjustment after receipt          [S1][D2]
│  └─ 5.4 Leftover fabric                                         ENZI 4.3 undecided
├─ 6 WIP stages and shop-floor reporting
│  ├─ 6.1 Stage list: marker, spread, cut, bundle, sew, inspect, iron/finish, final inspect, pack, carton   [G flow chart]
│  ├─ 6.2 Stage movement with qty good / scrap per stage           [G][D2][O2]
│  ├─ 6.3 Work orders / jobs per operation, start/stop, tablet view  [O2][D2]
│  └─ 6.4 Late reason, dashboard, notify, penalty                  ENZI 4.7
├─ 7 Quality (QC)
│  ├─ 7.1 Inspection plan: where (mill, incoming at factory, inline, final, warehouse), points, triggers   [O3] ENZI 3.1
│  ├─ 7.2 Check types: instructions, pass/fail, measure with tolerance, take a picture   [O3]
│  ├─ 7.3 AQL sampling: level, sample size, accept/reject numbers, critical/major/minor limits   [A4]
│  ├─ 7.4 Inspection record with evidence photos and measurements   [O4] ENZI 3.5
│  ├─ 7.5 Outcome: pass, fail -> send back to supplier, rework, (concession later)   ENZI 3.7, 3.9
│  ├─ 7.6 Rework and mandatory re-inspection                        ENZI 3.8
│  └─ 7.7 Quality alert / corrective action                         [O4][A2 BlueCherry]
├─ 8 Finished goods release
│  ├─ 8.1 Release only passed units; hard gate before shipment      ENZI 3.6, 4.6
│  ├─ 8.2 Product receipt at factory = stock enters awaiting-inspection / ready   [D1 product receipt, quality assessment]
│  └─ 8.3 Ship from factory (International logistics module)
├─ 9 Costing and yield
│  ├─ 9.1 Standard vs actual cost (material + CMT rate)             [D1 ended step][D4 backflush][G]
│  ├─ 9.2 Yield: good / planned, wastage, fabric consumption, marker efficiency   [G][A5 k]
│  └─ 9.3 Landed cost of finished goods                             [G] (finance/International logistics)
└─ 10 Factory performance
   ├─ 10.1 On-time rate, delay reasons, penalties                   ENZI 4.7
   ├─ 10.2 Defect rate, AQL pass rate, rework rate                  [A2]
   └─ 10.3 Weekly supplier performance report                       ENZI 11.9
```

## 2. Main flows

### 2.1 Style to released garments (merged from Ginesys doc flow, Odoo/D365 order lifecycle, apparel suites and ENZI answers)

```mermaid
flowchart TD
  A[Designer: style + tech pack v1, BOM, cost sheet] --> B[Founder reviews, tech pack approved]
  B --> C[Sample request to factory via Buying: proto / fit]
  C --> D[Sample received, designer + founder approve; new round = new sample]
  D --> E[PP sample approved = bulk gate]
  E --> F[Buying: CMT purchase order, line flagged needsSample]
  F --> G[Production order created for PO line, BOM exploded, size ratio]
  G --> H[Material issue: fabric / trims to factory, stock on-the-way then at factory]
  H --> I[Stages reported by ENZI staff: cut, sew, finish, pack]
  I --> J[Inline QC at factory, AQL, evidence]
  J --> K{Pass?}
  K -- fail --> L[Rework or send back] --> M[Re-inspection by QC manager]
  M --> K
  K -- pass --> N[Final QC pass: release]
  N --> O[Ship from factory: documents, legs, costs]
  O --> P[Receive at warehouse: awaiting-inspection -> ready]
```
Order lifecycle in D365: Created, Estimated, Scheduled, Released, Prepared/Picked, Started, Report progress, Reported as finished, Quality assessment, Put away, Ended (actual cost replaces estimate) [D1]. Odoo MO: work orders per BOM operation, To Do -> In Progress -> Done with time tracking; Shop Floor tablet module; MO "Mark as Done" registers products into inventory [O2]. SAP fashion subcontracting: order the end product with the components listed in the PO, post components to "stock of material provided to vendor", vendor delivers, consumption is posted and adjusted if the vendor reports a different quantity, vendor invoices for the service [S1]. Odoo resupply subcontracting creates both a resupply transfer for components and a receipt for the finished product when the PO is confirmed [O7].

### 2.2 Inspection and release

```mermaid
flowchart LR
  Q1[Inspection planned: type, factory, PO line, AQL level] --> Q2[Inspector: sample size from AQL table, photos, measures vs tolerance, defects minor/major/critical]
  Q2 --> Q3{Defects <= accept number AND no critical over limit?}
  Q3 -- yes --> Q4[Passed -> qc or founder releases]
  Q3 -- no --> Q5[Failed]
  Q5 --> Q6[Send back to supplier / rework]
  Q6 --> Q7[Re-inspection by QC manager mandatory]
  Q7 --> Q3
  Q4 --> Q8[Unlock shipment; ledger awaiting-inspection -> ready]
```
QIMA's AQL calculator takes lot size, inspection level (e.g. General Level II) and separate AQL values for critical, major and minor defects, returning sample size and accept/reject points under ISO 2859 / ANSI Z1.4 [A4]. ENZI will set the limits later (3.3); store AQL level and limits as inspection-plan config, not code.

## 3. Feature matrix

| # | Feature | Odoo (Mfg, Subcon., Quality, PLM) | SAP PP | NetSuite | D365 production control | Apparel suites (BlueCherry, ApparelMagic) | Ginesys | ENZI |
|---|---|---|---|---|---|---|---|---|
| 1 | Tech pack / style spec with flats, measurements, grading | - | k | - | - | Y PLM [A2][A3]; tech pack content spec [A1] | - (sample + cost sheet only [G]) | needed (designer, 2.11) |
| 2 | Spec revision log + approval | Y ECO versions, approvals tab, apply changes [O5] | k | - | Y BOM version approval, case management [D3] | Y PLM k | - | needed |
| 3 | Garment BOM (fabric, trims, labels) | Y components + operations [O1] | k | k | Y BOM + versions + lines [D3] | Y [A2] | Y multi-level, groups, alternates [G] | needed |
| 4 | BOM cost roll-up | Y BoM Overview [O1] | k | k | k | Y costing [A2] | Y cost sheet later [G] | later (cost sheet P2) |
| 5 | Sampling stages and rounds | - | k | - | - | Y PLM k | Y sample making, consumption learning [G] | needed (Buying sample + stage) |
| 6 | Approval gate before bulk | - | - | - | - | Y k | - | needed (2.6, exists in Buying) |
| 7 | Production plan with size ratio | Y MO planning k | k | Y what-if / planning [N1] | Y schedule [D1] | Y [A3] | Y MTO / MTS, size ratio [G] | later (50-100 styles) |
| 8 | Production order / job order | Y MO [O2] | k | Y work order k | Y production order [D1] | Y [A3] | Y job orders to jobbers [G] | needed (CMT order tied to PO line) |
| 9 | Material requirement and purchase for the lot | Y k | k | Y | Y [D1] | Y | Y [G] | needed (links to Buying requisition) |
| 10 | Material issue to vendor (resupply) | Y resupply [O7] | Y stock of material provided to vendor [S1] | Y k | Y material supply for subcontracted ops [D4] | k | Y manual or auto per BoM [G] | needed (4.1) |
| 11 | Subcontract / job-work order | Y basic + resupply + dropship [O6][O7] | Y subcontract PO [S1][S2] | Y outsourced k | Y [D4]; BC subcontracting worksheet, subcontractor prices [D5] | Y k | Y [G] | needed as CMT order; factory subcontracting N/A (4.4) |
| 12 | Subcontractor price / process cost rate | Y vendor pricelist [O6] | k | k | Y subcontractor prices [D5] | k | Y process cost rates [G] | needed (CMT rate on PO line) |
| 13 | WIP stages with qty movement | Y work orders per operation [O2] | k | Y shop floor [N1] | Y jobs, report progress, scrap [D2] | Y live production tracking [A2] | Y stage tracking dyeing..packing [G] | needed (cut, sew, finish, pack) |
| 14 | Shop-floor / tablet job screen | Y Shop Floor [O2] | k | Y mobile shop floor [N1] | Y production floor execution: All/Active/My jobs, start, report good/scrap [D2] | k | Android k | later (ENZI staff enter from reports, 4.5) |
| 15 | Report good and scrap quantity | Y k | k | k | Y [D2] | Y | Y | needed |
| 16 | Quality control points by operation | Y QCP triggers on operations [O3] | k | Y quality and compliance [N1] | Y quality order on receipt [D1] | Y quality audit management [A2] | - | needed (plan per factory/stage) |
| 17 | Check types: pass/fail, measure, picture, instructions | Y [O3] | k | - | k | k | - | needed |
| 18 | AQL sampling (level, sample size, defect classes) | - | k | - | - | n/r | - | needed (3.2, 3.3); calculator pattern [A4] |
| 19 | Inspection record with photos and measurements | Y check form + popup [O4] | k | - | k | Y standardised inspections [A2] | - | needed (3.5) |
| 20 | Quality alert / corrective action | Y Quality Alert button [O4] | k | k | k | Y corrective action [A2] | - | needed (attention item) |
| 21 | Rework and re-inspection | k | k | k | k | k | - | needed (3.8) |
| 22 | Release / hold of finished goods by quality result | k | k | Y traceability [N1] | Y quality order updates inventory status [D1] | k | - | needed (4.6 hard gate) |
| 23 | Standard vs actual costing | Y k | k | Y | Y ended step: actual replaces estimate; backflush for subcontract [D1][D4] | Y | Y WIP valuation later [G] | later (finance) |
| 24 | Fabric consumption, wastage, marker efficiency | - | - | - | - | n/r | Y consumption learning [G] | later (norms undecided, 4.2) |
| 25 | Vendor / factory portal | - | k | - | Y vendor collaboration (see procurement) | Y vendor portal [A3] | - | later |
| 26 | Factory performance scorecard | - | k | - | k | Y vendor management agent [A2] | - | needed (weekly report 11.9) |
| 27 | Late handling: reason, penalty, notify | - | - | - | - | n/r | - | needed (4.7) |
| 28 | Lot / serial traceability | Y [O2] | k | Y [N1] | Y batch/serial in floor execution [D2] | k | Y batch | later (SKU-level at launch) |

## 4. Screenshot index

All paths under `G:\enzi-erp-backoffice\sources\benchmark\img\production\` (gitignored). Source pages in section 6.

| File | Shows | Pattern worth borrowing |
|---|---|---|
| `odoo-bom-form.png` | BoM form: product, quantity, components tab, operations tab | Component lines with quantity per unit; one BOM per style/size group |
| `odoo-bom-overview-cost.png` | BoM Overview tree: components and operations with quantity, total cost, unit cost at the bottom | Cost roll-up tree for the tech-pack cost sheet |
| `odoo-work-order-in-process.png` | Work order card on an MO: operation in progress with timer and instructions | Per-stage card with start/pause/done; ENZI stage row can copy the states |
| `odoo-shop-floor.png` | Manufacturing order header: Produce All / Plan / Start / Unreserve / Cancel, status pill "New" | Action row in the header; status pill beside the number |
| `odoo-quality-check-form.png` | Quality check record: product, type, result buttons | Check form with Pass / Fail and notes |
| `odoo-quality-check-popup.png` | "Check table legs" popup, instruction text, notes box, Validate / Discard, counter 1/1 | Step-by-step inspector prompt with counter; fits tablet QC |
| `odoo-eco-form.png` | Engineering change order form: type, apply on, stage bar, approvals | Spec change as a document with stages and approvals |
| `odoo-eco-bom-changes.png` | ECO tab "BoM Changes": Update/Add rows with quantity deltas | Diff table of what changed between tech-pack/BOM versions |
| `d365-pfe-all-jobs.png` | Production floor execution "All jobs": job ID, order, operation, product, required/started/completed/scrap/remaining, plus a job-details panel with 46% progress ring | Stage table with required / completed / scrap / remaining columns and a progress ring; large side buttons |
| `d365-pfe-start-job.png` | Start job dialog | Confirm dialog when a stage is started and who is on it |

10 production images (25 images in total across both modules).

## 5. Recommended scope for ENZI (production)

Roles: founder, sourcing, designer, qc, finance, warehouse, store, auditor. Production staff who key factory reports (4.5) are `sourcing` staff.

Links to Buying: a production order is created from a confirmed PO line (CMT PO). PO status "in-production" is set when the production order starts; PO "shipped" is set by release + shipment. The existing Sample entity (requested -> received -> designer-approved -> approved | rejected) gets a `stage` field and a `techPackVersion`; the needsSample gate on PO lines is the "bulk gate". Receipts (GRN) already carry a QC state: ledger states on receipt are awaiting-inspection -> ready | rejected | rework.

Links to the Stock ledger (states on-the-way, awaiting-inspection, ready, reserved, held, rejected, rework): material issue creates movements raw-material ready (warehouse) -> on-the-way -> at factory (location type `factory`, owner stays ENZI; for factory-bought fabric no issue movement). Finished garments are not stock until they pass final inspection; on arrival they enter awaiting-inspection at the warehouse and become ready after incoming QC (existing Buying receipt flow). Rejected or reworked lots use rejected/rework/held states. Never edit a past movement.

### P1 (demo-critical or required by ENZI answers)

1. **Tech pack and BOM** `/make/styles/[id]`: tabs Spec (cover, flats upload, point-of-measure table with tolerance per measurement, 3.4), Fabric and trims (BOM lines: material from Buying materials, qty per garment, unit, waste %), Cost sheet (materials + CMT rate + target price), Versions. Statuses: draft -> in-review -> approved -> superseded (new version = copy). Roles: designer edits, founder approves, sourcing reads, qc reads POM. Rule: a style without an approved tech pack cannot be put on a PO.
2. **Sample stage in Buying sample** (not a new module): add `stage` (proto, fit, size-set, pp, top) and `techPackVersion`. Gate stays as is: designer AND founder approve (2.6).
3. **Production orders** `/make/orders`: list with stage chips and WIP by stage (counts per stage). Detail with Stepper: planned -> materials-issued -> cutting -> stitching -> finishing -> packing -> final-inspection -> released -> shipped; side status on-hold. Per-stage qty in / good / rejected table, filled by sourcing staff from factory reports (4.5). Size ratio table per order. Each order links to its PO line and factory.
4. **Material issue** inside the order: planned (BOM x qty) vs issued vs consumed; issue document creates stock movements; flag "fabric supplied by: ENZI / factory / mixed" per order (1.4, 4.1). Leftover fabric (4.3) left as a note field until decided.
5. **Late handling**: expected stage date; overdue marks order late; record reason, show on dashboard, notify the sourcing lead, penalty amount field on the order (4.7). Needs-attention item owner = sourcing lead.
6. **Inspections** `/quality/inspections`: types mill, incoming-at-factory, inline, final, warehouse (3.1). Statuses: planned -> in-progress -> passed | failed -> (rework -> re-inspection) -> released. Form (tablet-first): sample size computed from AQL level, defects by class (minor/major/critical) with photo each, measurements vs tolerance (pass/fail per point), evidence required (3.5), summary result. Limits per plan are config (3.3 set later; seed AQL 4.0).
   - Roles: qc inspects and releases; founder can release (3.6, "either of them"); factory-side inspectors per-visit are users with role qc and external flag (3.10, 10.3).
   - Failure outcomes: send back to supplier (default, 3.7), rework (requires re-inspection by qc manager, 3.8). Concession on failed goods: not offered (3.9 undecided).
7. **Release gate**: shipment creation in International logistics refuses a production order without a passed final inspection (4.6). Release writes ledger/receipt state.
8. **Factory scorecard** `/make/factories`: on-time %, defect rate, AQL pass rate, rework rate, late orders; feeds weekly supplier performance report (11.9). Reuses Buying supplier performance.

### P2

- Quality alerts and corrective-action tasks with owner and deadline (Odoo quality alert [O4], BlueCherry corrective action [A2]); inspection plan templates per factory and stage (Odoo QCP triggers [O3]).
- Standard vs actual fabric consumption per order and wastage % (Ginesys sample consumption learning [G]); fill norms once 4.2 is decided.
- Cost sheet roll-up to actual cost; landed cost allocation (freight by weight, duty by value, 5.6) with finance.
- Production plan by size ratio and season with raw-material requirement feeding Buying requisitions (Ginesys production plan [G]).
- Spec change comparison view (ECO diff pattern [O5]) between tech-pack versions.
- Factory-facing vendor portal for stage updates and photos [A3].

### P3

- Marker efficiency and cut planning (spread/cut/bundle tickets) [A5 k]; bundle tracking.
- Lot/piece traceability across fabric roll -> garment.
- Shop-floor tablet job screens per operator (D365 floor execution [D2], Odoo Shop Floor [O2]).
- MES/IoT, kanban, capacity scheduling [D1]: not relevant, factories are third-party.
- Concession-on-failed-goods workflow (3.9) if ENZI decides to allow it.

### YAGNI notes

- No subcontracting workflow inside the factory (4.4). The Odoo/SAP/D365 subcontract models are used only as the template for ENZI->factory CMT with material supply.
- No internal work centres, shop-floor timers, or capacity planning: factories are external and ENZI staff key progress.
- No BOM versions beyond the tech-pack version (one number, supersede on change).
- No standard-cost engine at launch; cost sheet is a table.

## 6. Sources

Raw copies in `G:\enzi-erp-backoffice\sources\benchmark\raw\`, URL on line 1. Fetched 2026-12-10. After about 10 queries `agent-reach web search` returned RATE_LIMITED (about an hour), so remaining public pages were fetched with `curl` (and r.jina.ai for one JS page), no login.

| ID | Page | Raw file |
|---|---|---|
| O1 | Odoo 20 Bill of materials | [odoo-bom.md](../../sources/benchmark/raw/odoo-bom.md) |
| O2 | Odoo 20 Manufacturing orders and work orders | [odoo-mo-wo.md](../../sources/benchmark/raw/odoo-mo-wo.md) |
| O3 | Odoo 20 Quality control points | [odoo-quality-points.md](../../sources/benchmark/raw/odoo-quality-points.md) |
| O4 | Odoo 20 Quality checks | [odoo-quality-checks.md](../../sources/benchmark/raw/odoo-quality-checks.md) |
| O5 | Odoo 17 Engineering change orders (PLM) | [odoo-plm-eco.md](../../sources/benchmark/raw/odoo-plm-eco.md) |
| O6 | Odoo 20 Basic subcontracting (reused from procurement task) | [odoo-subcontracting-basic.md](../../sources/benchmark/raw/odoo-subcontracting-basic.md) |
| O7 | Odoo 20 Resupply subcontracting (reused) | [odoo-subcontracting-resupply.md](../../sources/benchmark/raw/odoo-subcontracting-resupply.md) |
| S1 | SAP Learning: Explaining subcontracting (S/4HANA for fashion) (reused) | [sap-fashion-subcontracting.md](../../sources/benchmark/raw/sap-fashion-subcontracting.md) |
| S2 | SAP subcontracting (reused, thin) | [sap-subcontracting.md](../../sources/benchmark/raw/sap-subcontracting.md) |
| N1 | NetSuite Manufacturing ERP industry page | [netsuite-mfg2.md](../../sources/benchmark/raw/netsuite-mfg2.md) |
| D1 | D365 Production process overview | [d365-production-process.md](../../sources/benchmark/raw/d365-production-process.md) |
| D2 | D365 Production floor execution interface | [d365-floor-execution.md](../../sources/benchmark/raw/d365-floor-execution.md) |
| D3 | D365 Bills of materials and formulas | [d365-bom.md](../../sources/benchmark/raw/d365-bom.md) |
| D4 | D365 Manage subcontracting work in production | [d365-subcontract-production.md](../../sources/benchmark/raw/d365-subcontract-production.md) |
| D5 | D365 Business Central Subcontracting overview | [d365-bc-subcontracting.md](../../sources/benchmark/raw/d365-bc-subcontracting.md) |
| A1 | Tech pack guide (what it includes, when, revision log) | [tg-techpack.md](../../sources/benchmark/raw/tg-techpack.md) |
| A2 | BlueCherry (Fashion supply chain, PLM, quality audit, production agent) | [bluecherry.md](../../sources/benchmark/raw/bluecherry.md) |
| A3 | ApparelMagic home (feature menu: PLM, Manufacturing and Production, Vendor Portal) | [apparelmagic.md](../../sources/benchmark/raw/apparelmagic.md) |
| A4 | QIMA AQL (ISO 2859) calculator page | [aql-qima.md](../../sources/benchmark/raw/aql-qima.md) |
| A5 | garmentsmerchandising.com marker efficiency (fetched page is a blog index, no usable content) | [tg-marker.md](../../sources/benchmark/raw/tg-marker.md) |
| G | Ginesys features.md section 5 and doc-flow chart (reused) | `G:\enzi-erp-backoffice\sources\ginesys\features.md` |

Not accessed or thin:
- WFX and Centric PLM: vendor sites did not return usable content (WFX domain guesses failed; Centric pages returned 404 or cookie text). Not in the matrix except via the general apparel-suite column; use as a later follow-up with the user's help for correct URLs.
- SAP PP production order docs (help.sap.com and learning.sap.com guesses returned 404): SAP PP column is "k" except subcontracting [S1][S2].
- NetSuite work order / routing / outsourced manufacturing help pages (404 or JS): only the marketing industry page was read.
- ApparelMagic Manufacturing and Production sub-page: only the home menu read. Marker efficiency formula: not sourced (page above is a blog index).
- Odoo Quality "alert" and "team" pages, Odoo Subcontracting dropship: not read.
- Screenshots of apparel suites (BlueCherry, ApparelMagic, Ginesys): none are public in the pages read.
