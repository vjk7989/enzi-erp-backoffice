# Procurement benchmark for ENZI Buying (2026-12-10)

Research only. No app code changed. Raw pages: `sources/benchmark/raw/` and screenshots `sources/benchmark/img/procurement/` (both gitignored).
Scope: what other ERPs, retail ERPs and CRMs do in procurement, what ENZI Buying has, and what to add for an apparel D2C brand.

**Evidence level.**
- Read from official docs/help: Odoo, SAP (Learning + Ariba), NetSuite, Dynamics 365 SCM, Zoho Inventory/Books.
- Read from our own earlier notes: Ginesys (`sources/ginesys/features.md`), Perfex Purchase (`sources/codecanyon/shortlist.md` + screenshots).
- **Not verified:** Coupa, Procurify, LS Central, BlueCherry/WFX/Apparel Magic, Zoho CRM purchase orders, Logic ERP, Candela. Their sites blocked automated access (403 / JS-only) and the search tool was rate-limited. No matrix cell relies on them. Re-check before any client claim.

Source keys like `[OD-BO]` are listed in section 7.

---

## 1. Sub-module map (what a full procurement suite contains) and ENZI status

```
Procurement
├─ Supplier lifecycle
│  ├─ Supplier master, classes (supplier / agent / jobber / transporter)      ENZI ✓ (suppliers)  [GX]
│  ├─ Onboarding / qualification / documents                                   ENZI ✗ (contracts only)
│  ├─ Vendor portal (bids, PO confirm, dispatch)                               ENZI ✗  [D-VC][GX][PX]
│  └─ Scorecard / performance                                                  ENZI ✓ (supplier-performance.ts, weekly report)
├─ Demand
│  ├─ Requisition / indent + approval                                          ENZI ✓ (draft→submitted→approved|rejected→converted)
│  ├─ Reorder rules / suggested purchases                                      ENZI ✗ (Phase 2 Inventory)
│  └─ Catalogues / punch-out                                                   ENZI ✗ (not needed for fabric/trim buying)
├─ Sourcing
│  ├─ RFQ to several suppliers, quote entry                                    ENZI ✓
│  ├─ Compare grid / scoring                                                   ENZI ✓ grid in ₹; ✗ scoring, terms columns
│  ├─ Award per line / split by % or qty                                       ENZI ✗ (whole quote to one supplier only)
│  ├─ Counter-offer / revise round, validity, deadline                         ENZI partial (validUntil stored; no rounds)
│  └─ Sample gate (apparel)                                                    ENZI ✓ (rare in generic ERPs)
├─ Agreements
│  ├─ Contracts with expiry reminder                                           ENZI ✓ (60 days)
│  ├─ Blanket / framework agreement + release orders                           ENZI ✗  [OD-BO][NS-BPO][D-AGR][SAP-AGR]
│  ├─ Vendor price list (tiers, lead time, validity)                           ENZI partial (material has price; no per-supplier list)
│  └─ PO templates (saved order / repeat RFQ / print layout)                   ENZI ✗  (Duplicate action only)  [OD-TPL][ZI-TPL]
├─ Order
│  ├─ PO create, lifecycle, tolerance, multi-currency, charges                 ENZI ✓
│  ├─ PO approval workflow (amount / level / delegate / reject)                ENZI ✗  [OD-APP][ZI-APP][NS-APR][D-APP][SAP-REL][GX]
│  ├─ PO amendment with versions + re-approval + resend to vendor              ENZI partial (activity history, founder price edit; no versions)  [D-CM]
│  ├─ Print / PDF / email PO, layout templates                                 ENZI ✗  [ZI-TPL][ZB-PO][GX]
│  ├─ Subcontract / job-work / work order (components sent to vendor)          ENZI ✗  [SAP-SUB][OD-SUB][GX jobber]
│  └─ Budgets and commitment control                                           ENZI ✗
├─ Receive and pay
│  ├─ GRN against PO, tolerance, short/late/wrong handling                     ENZI ✓
│  ├─ QC on receipt                                                            ENZI ✗ here (Quality module, later)
│  ├─ Supplier invoice, 2/3-way match, bill control policy                     ENZI ✓ 3-way  [OD-CB]
│  ├─ Landed cost (freight, duty, insurance)                                   ENZI ✗ here (Stock/Shipping, later; PO charges exist)
│  ├─ Returns, debit note, credit-note request                                 ENZI ✓
│  └─ Payment run / prepare bank list                                          ENZI ✗ here (Money module)
└─ Insight
   ├─ Reports, Today/attention, late POs                                       ENZI ✓
   ├─ Price history, last/best price, variance alert                           ENZI ✗
   └─ Spend analytics (by supplier/category/period)                            ENZI partial (reports + CSV)
```

## 2. Flow diagrams

Current ENZI flow (verified in `packages/domain/src/procurement/*`):

```mermaid
flowchart LR
  REQ[Requisition] --> RFQ[Quote request] --> CMP[Compare grid in INR] --> AWD[Award: ONE supplier, all lines]
  AWD --> SMP{Sample gate}
  SMP --> PO[PO draft, sent, confirmed, in-production, shipped, partly-received, received, closed]
  PO --> GRN[Receipt] --> INV[Supplier invoice 3-way match] --> RET[Return / DN / CNR]
```

Recommended flow with the additions (new parts marked +):

```mermaid
flowchart LR
  REQ[Requisition] --> RFQ[Quote request +rounds +validity]
  RFQ --> CMP[Compare +last price +terms]
  CMP --> AWD[Award +per line/split]
  TPL[+PO template approved] --> PO
  AWD --> PO[PO draft]
  PO --> APR{+Approval by rules}
  APR -- reject/return --> PO
  APR --> SEND[Sent +printable PDF]
  SEND --> CONF[Confirmed] --> GRN[Receipt] --> INV[Invoice 3-way]
  PO -. kind=job-work .-> WO[+Work order: release, issue materials]
  WO -. components consumed .-> GRN
  SEND -. founder change .-> REV[+Revision N, re-approval, resend]
```

---

## 3. Feature matrix

Legend: ✓ yes, partial, ✗ no, n/c = not checked in the pages read (not claimed). Source keys in section 7.

### 3a. Work orders / job work / subcontracting
| Feature | Odoo | SAP S/4 | NetSuite | D365 | Zoho | Ginesys | Perfex | ENZI today |
|---|---|---|---|---|---|---|---|---|
| Subcontract / job-work order | ✓ [OD-SUB] | ✓ subcontract PO [SAP-SUB] | n/c | n/c | ✗ | ✓ vendor class Jobber [GX] | ✗ | ✗ (verified: no work-order type in `purchase-order.ts`) |
| Components sent to vendor, tracked at vendor | ✓ BoM, resupply, stock moves [OD-SUB] | ✓ "material provided to vendor" stock, consumption posting [SAP-SUB] | n/c | n/c | ✗ | partial (indent/PO only) | ✗ | ✗ |
| Consumption adjustment after receipt | n/c | ✓ [SAP-SUB] | n/c | n/c | ✗ | n/c | ✗ | ✗ |
| Component stock per vendor view | n/c | ✓ Subcontracting cockpit [SAP-SUB] | n/c | n/c | ✗ | n/c | ✗ | ✗ |

### 3b. PO templates and agreements
| Feature | Odoo | SAP | NetSuite | D365 | Zoho | Ginesys | Perfex | ENZI |
|---|---|---|---|---|---|---|---|---|
| Saved template to raise repeat orders (vendor optional) | ✓ Purchase template, "New Quotation" from it [OD-TPL] | partial (contracts) | n/c | n/c | ✗ (templates = layouts) | n/c | ✗ | ✗ |
| Approve a template before use | ✗ | n/c | n/c | n/c | ✗ | n/c | ✗ | ✗ |
| Browse all templates | ✓ Purchase Agreements list [OD-TPL] | ✓ outline agreement lists [SAP-AGR] | n/c | ✓ [D-AGR] | ✓ templates page [ZI-TPL] | n/c | ✗ | ✗ |
| Blanket / framework with releases | ✓ [OD-BO] | ✓ contract + scheduling agreement with release docs [SAP-AGR] | ✓ price/qty/period, scheduled releases [NS-BPO] | ✓ purchase agreement, effective/closed [D-AGR] | ✗ | ✗ | ✗ | ✗ (contracts are legal docs only) |
| Printable PO layout templates | ✗ (email template only) | n/c | n/c | n/c | ✓ colour, font, header/footer, background [ZI-TPL] | ✓ report templates [GX] | ✓ PDF [PX] | ✗ |

### 3c. Approvals
| Feature | Odoo | SAP | NetSuite | D365 | Zoho | Ginesys | Perfex | ENZI |
|---|---|---|---|---|---|---|---|---|
| PO approval by amount | ✓ one minimum amount, status "To Approve" [OD-APP] | ✓ release strategy / flexible workflow [SAP-REL] | ✓ purchase limit per approver [NS-APR] | ✓ workflow with conditions [D-APP] | ✓ [ZI-APP] | ✓ rules [GX] | ✓ configurable workflow [PX] | ✗ (requisition and invoice approval only) |
| Multi-level | ✗ | ✓ | ✓ supervisor chain | ✓ | ✓ up to 10 levels | ✓ hierarchies | ✓ | ✗ |
| Rules by category/supplier/company | ✗ | ✓ | n/c | ✓ | ✓ custom approvals | ✓ rule priority set | n/c | ✗ |
| Reject with reason / reverse | ✗ | ✓ release, refuse, reverse [SAP-REL] | n/c | ✓ Rejected status [D-APP] | n/c | ✓ reject needs remark, withdraw, revert [GX] | n/c | n/c |
| Self-approval control | n/c | n/c | n/c | n/c | ✓ preference [ZI-APP] | n/c | n/c | n/c |
| Re-approval after change | ✗ | n/c | n/c | ✓ Request change returns to Draft, reapproval rule [D-CM][D-APP] | n/c | ✓ revert restarts at level 1 [GX] | n/c | ✗ (founder-only edit instead) |
| Bulk approve | n/c | ✓ collective release [SAP-REL] | ✓ 25 at a time [NS-APR] | n/c | n/c | partial (inbox) | n/c | ✗ |

### 3d. RFQ, quotations, price comparison
| Feature | Odoo | SAP / Ariba | NetSuite | D365 | Zoho | Ginesys | Perfex | ENZI |
|---|---|---|---|---|---|---|---|---|
| RFQ to several suppliers | ✓ alternatives [OD-TND] | ✓ [SAP-ARB] | ✓ [NS-RFQ] | ✓ [D-RFQO] | ✗ | ✗ | ✓ [PX] | ✓ |
| Compare grid | ✓ alternatives view [OD-TND] | ✓ overview + item view [SAP-ARB] | ✓ Awards subtab + compare popup (incoterm, payment terms, min purchase) [NS-RFQ] | ✓ side by side, net amount, deviation days [D-RFQ] | ✗ | ✗ | ✓ side by side [PX] | ✓ grid in ₹, lowest per line and total |
| Weighted scoring / ranking | ✗ | n/c | partial (rate tiers) [NS-RFQ] | ✓ scoring criteria, rank [D-RFQ] | ✗ | ✗ | ✗ | ✗ |
| Award per line | ✓ [OD-TND] | ✓ [SAP-ARB] | ✓ per item/vendor, contracts created [NS-RFQ] | ✓ accept/reject/return per bid or line [D-RFQ] | ✗ | ✗ | partial [PX] | ✗ (verified: `awardRfq` needs one quote covering every line) |
| Split award (% or qty) | n/c | ✓ [SAP-ARB] | n/c | n/c | ✗ | ✗ | ✗ | ✗ |
| Counter-offer / return bid | n/c | n/c | n/c | ✓ return bid, vendor recall before expiry [D-RFQ] | ✗ | ✗ | ✗ | ✗ |
| Quote validity / deadline | ✓ order deadline, "late" [OD-RFQ] | n/c | ✓ bid close date [NS-RFQ] | ✓ expiration [D-RFQ] | n/a | n/a | n/c | partial (`validUntil` stored) |
| Vendor enters own bid (portal) | ✗ (email) | n/c | n/c | ✓ vendor bidding workspace [D-RFQ] | ✗ | ✓ via Supplymint [GX] | ✓ [PX] | ✗ |
| Last / best price, history | ✗ in pages read | ✓ historic price toggle [SAP-ARB] | n/c | n/c | ✗ | n/c | partial [PX] | ✗ |
| Vendor price list (tiers, lead time) | ✓ [OD-PL] | n/c | ✓ rate tiers [NS-RFQ] | partial (agreement prices) [D-AGR] | ✗ | ✗ | ✓ vendor items [PX] | ✗ |

### 3e. PO control and documents
| Feature | Odoo | SAP | NetSuite | D365 | Zoho | Ginesys | Perfex | ENZI |
|---|---|---|---|---|---|---|---|---|
| PO statuses | RFQ, To Approve, PO [OD-APP] | n/c | n/c | Draft / In review / Rejected / Approved / Confirmed / Finalized, plus In external review [D-APP] | n/c (list has status filter [ZB-PO]) | Draft, Open, Partly received, Closed [GX] | n/c | ✓ 8 statuses, richer than most read |
| Amendment with versions/change history | n/c | n/c | n/c | ✓ change management, Request change [D-CM] | n/c | partial (locked fields) [GX] | n/c | partial (activity log only) |
| Print/PDF/email PO | ✓ email RFQ template [OD-RFQ] | n/c | n/c | n/c | ✓ download PDF, print, attach files [ZB-PO] | ✓ [GX] | ✓ [PX] | ✗ |
| Per-line receipt tolerance | n/c | n/c | n/c | n/c | n/c | ✓ [GX] | n/c | ✓ |
| Bill control policy (ordered vs received) | ✓ [OD-CB] | n/c | n/c | n/c | partial (convert PO to bill [ZB-PO]) | ✓ [GX] | n/c | ✓ 3-way match |
| Budget / commitment check | n/c | n/c | n/c | n/c | ✗ | ✗ (PO value limit per vendor) [GX] | ✗ | ✗ |
| Multi-company / subsidiary rule | n/c | n/c | ✓ OneWorld subsidiary match [NS-BPO] | n/c | n/c | ✓ [GX] | n/c | ✓ (Singapore pays) |
| Credit / debit notes | n/c | n/c | n/c | n/c | ✓ vendor credits (from docs index) | ✓ GRT/PRT [GX] | ✓ debit note [PX] | ✓ |

Not verified (general knowledge only, not cited as fact): Coupa and Procurify are approval-chain, catalogue and budget first suites; LS Central is retail replenishment-driven purchasing; BlueCherry/WFX/Apparel Magic model PO plus cut-and-sew/contractor orders.

---

## 4. The five named features: patterns and ENZI designs

Roles: founder, sourcing, designer, qc, finance, warehouse, store, auditor. Auditor is read-only everywhere. Store never sees buying prices.

### 4.1 Work orders (job work / subcontracting) — "releasing work orders"

**How the best do it.**
- **SAP:** the finished item is ordered as a subcontract PO. The components the vendor needs are listed on the PO and issued to a "material provided to vendor" stock. The vendor delivers the product and component consumption is posted. A larger or smaller actual use needs an adjustment. A cockpit shows component stock per vendor. [SAP-SUB]
- **Odoo:** a subcontracting BoM plus the subcontractor as vendor. Components are resupplied to the subcontractor location. Receiving the PO consumes them. [OD-SUB]
- **Ginesys:** vendor class "Jobber (outsourced production)" and a Service Order document. [GX]

**Common pattern.** A work order is a PO with a component list. It has an issue step (materials leave to the vendor), a receive step (goods come back and components are consumed), a vendor-held balance, and a close with variance.

**ENZI design: "Work order" = PO with `kind: "job-work"`** (reuses PO, receipts, invoice 3-way match, tolerance, history).
- Screens:
  - `/buying/work-orders` list (filters: status, jobber, due, "materials at vendor").
  - `/buying/work-orders/new` (jobber, style/output item, qty, job rate per piece, due date, components table).
  - `/buying/work-orders/[id]` detail: stepper, Outputs table (ordered/received/rejected), Materials table (planned/issued/consumed/returned/at vendor), Issue-materials action, history.
- Statuses: `draft → pending-approval (if rule) → released → materials-issued → in-progress → part-received → received → closed`, plus `cancelled`. "Release" = send to the jobber; the moment it becomes a commitment. The printable work order and a material challan are produced at release/issue.
- Who:
  - sourcing creates and releases.
  - founder approves above the rule threshold and alone changes the job rate after release (same rule as PO price).
  - designer attaches the tech pack and approves the sample (existing gate applies to the output).
  - warehouse records "materials issued" (until Phase 2 Inventory makes it a stock movement).
  - qc inspects on receipt (Quality module, later).
  - finance matches the jobber invoice against job charge, receipts and consumption.
- Fit with ENZI answers: discovery 1.4 says fabric buying differs by factory or product. Fabric bought by ENZI and sent to a factory = work order; factory buys fabric and sells garments = normal PO.
- Plugs in: Award may produce a work order instead of a PO (choice on award). Receipts post finished qty and consumption (default planned, editable, variance shown, reason above x%). The short/late/wrong decision card is reused.
- Out of scope now: costing roll-up and stock moves (Phase 2).

### 4.2 PO templates — create, approve, browse, raise a PO

**How the best do it.**
- **Odoo "Purchase template"** (an agreement type): saved lines and quantities, vendor optional. A **New Quotation** button on the template creates a pre-filled RFQ and a smart button lists all orders raised from it. [OD-TPL]
- **Blanket orders** (Odoo, NetSuite, D365, SAP) are a different thing: fixed price/quantity for a period, with releases. [OD-BO][NS-BPO][D-AGR][SAP-AGR]
- **Zoho:** "templates" are printable layouts (colours, fonts, header/footer) with a list page and "new template". [ZI-TPL]
- No source read has an approval step on the template itself, so "approve templates" is an ENZI control, justified because a template freezes prices and terms.

**Common pattern.** Three separate ideas that must not be mixed: (a) reusable order content, (b) standing agreement with releases, (c) print layout. The user's ask (create, approve, browse, raise a PO) is (a).

**ENZI design: "Order template" (a), not agreement (b) and not layout (c).**
- Screens:
  - `/buying/templates` list (name, supplier or "any", lines, last price date, status, times used, last used).
  - `/buying/templates/new` (reuse the `po-form` lines editor: name, supplier optional, currency, terms, tolerance, lines with qty and rate).
  - `/buying/templates/[id]` detail with "Raise a PO" primary button, "Raised from this template" list, history.
  - On the PO list and form: "Start from template" picker.
- Statuses: `draft → pending-approval → approved → archived`. Editing an approved template returns it to draft. Only `approved` can raise a PO.
- Who: sourcing creates and submits; founder approves (founder owns price); finance and designer can view; auditor read-only; store, warehouse, qc no access.
- Raising a PO: creates a normal draft PO through the existing `prefill.ts` path (the "Duplicate" action already does this), stores `templateId`, writes history "Raised from template X". Normal PO approval rules still apply (a template never bypasses approval above the threshold). Warn when the template rate is older than N days or differs from the material's current price.
- Later (P3): blanket agreement with releases, reusing the Contracts master.

### 4.3 Approval workflows

**How the best do it.**
- **Zoho:** per-module None / Simple / Multi-level (up to 10 levels), with a preference to let approvers approve their own transactions. [ZI-APP]
- **NetSuite:** approval limits per employee plus supervisor chain; bulk approve 25 at a time. [NS-APR]
- **SAP:** release procedure blocks print/send until released; release, refuse, or reverse; collective release; flexible workflow as the modern option. [SAP-REL]
- **D365:** six approval statuses; "Request change" returns an approved order to Draft; a reapproval rule lists the fields whose change needs another approval. [D-APP][D-CM]
- **Ginesys** (closest to our market): Entities (enable per document), Hierarchies, Rules (e.g. value), Rule Priority Set. Reject needs a remark, creator can withdraw, revert after approval restarts at level 1. Inbox with alerts. [GX]
- **Odoo:** single threshold and a "To Approve" state. Simplest. [OD-APP]

**Common pattern.** A rule picks a route by value (sometimes supplier/category/company). A route is ordered levels. Actions: submit, approve, reject (reason), return, withdraw. Edits after approval trigger re-approval. Everything is logged.

**ENZI design: one small approval engine for PO, template and work order (later invoice).**
- Settings `/buying/settings/approvals` (founder only): per document type a switch, then ordered rules `{min value ₹, optional supplier / material category / company}`, each with up to 3 levels, each level a role (founder, finance, sourcing manager). Foreign POs use the ₹ total (fx rate already on the PO).
- Seed default: up to ₹X auto-approved; above → founder; above ₹Y → founder + finance. X and Y must come from the client (discovery 2.8 gives raise/change roles, no thresholds).
- PO status additions: `draft → pending-approval → approved | rejected | returned → sent ...`. Sending is blocked until `approved`.
- Actions: Submit, Approve (remark optional), Reject (reason required), Return for changes (restarts at level 1), Withdraw (creator). Self-approval blocked unless the founder is the only approver.
- Delegation: founder delegates approval to finance for a date range. An `access-delegation` test exists in the domain, so extend that concept instead of building a second one.
- Re-approval after send: a founder change of price or quantity beyond tolerance % returns the PO to `pending-approval` and creates revision N+1 (P2, see 5).
- Where it shows: "Waiting for your approval" in Today/Needs attention, a nav count badge, and the approval timeline in the PO HistoryTimeline. Auditor reads all of it.
- Who: sourcing submits; founder/finance approve per rule; designer, qc, warehouse, store none.

### 4.4 Price comparison

**How the best do it.**
- **Ariba:** Bid comparison overview and item view with price filters and a "show historic price" overlay. [SAP-ARB]
- **NetSuite:** the Awards tab chooses what to show (lowest average rate, per-tier rate) and a compare popup adds incoterm, payment terms, minimum purchase and total purchase discount. The page notes the lowest rate may lose to better terms. [NS-RFQ]
- **D365:** scoring criteria, rank, and "deviation" in days against the requested date. [D-RFQ]
- **Odoo:** vendor pricelists hold price, min qty and lead time per vendor/product. [OD-PL]

**Common pattern.** Compare on more than unit price (total landed, terms, lead time, MOQ), against history, with a per-supplier price list.

**ENZI design: three layers, derived from data we already store (no new store in P1).**
1. **Compare grid upgrade** (`quotes/compare.tsx`): rows for delivery-date deviation, payment terms, MOQ, quote validity, currency and ₹ total; badges "lowest" and "fastest"; "last paid ₹" and "% vs last paid" under each line (from received POs).
2. **Price check on PO lines:** chip "₹X vs last paid ₹Y (+Z%)", amber above a threshold setting.
3. **Material price history** (P2): a tab on the material page, per supplier: date, PO, qty, rate; best, last, average. Feeds a "Price variance" report and a Today alert.
- Who: sourcing, founder, finance see ₹ and history. Designer sees the grid, with commercial values hidden if the client prefers (decide with client). Store, warehouse, qc none. Auditor read-only.

### 4.5 Multiple quotations for the same purchase

**How the best do it.**
- **Odoo:** "Alternatives" tab: create an alternative RFQ for another vendor with products copied, or link an existing RFQ, then compare and confirm one. [OD-TND]
- **D365:** send to several vendors; vendor enters bid in a portal; score, rank; accept, reject or return a bid; vendors can recall before expiry. [D-RFQ][D-RFQO]
- **NetSuite:** bid close date, then an Awards tab; awarding per item/vendor creates purchase contracts. [NS-RFQ]
- **Ariba:** split award by percentage or quantity per item. [SAP-ARB]

**Common pattern.** One request, N supplier responses, comparison, award per line (optionally split), awards create POs or contracts.

**ENZI today (verified):** quote request to many suppliers, `validUntil` per quote, compare grid with lowest per line and lowest total; `awardRfq` awards one supplier whose quote covers every line.

**ENZI design: extend the existing quote request, no new document.**
- Per-line award: each line gets a radio per supplier (default = lowest). "Award" creates one draft PO per awarded supplier, linked back to the request (history "from quote request QR-xxx").
- Validity: expired quotes show an "expired" badge and need a note to be awarded. Add a request-level response deadline with a "late" flag, using the same reminder style as contracts.
- Reject reason per losing quote; optional attachment (supplier quote PDF).
- "Why this supplier" panel on PO detail: the competing quotes (supplier, price, delivery) from the originating request.
- P2: split award (two supplier quantities summing to the line qty) and counter-offer rounds (`round` on the quote, round 1 stays visible in the grid).
- Statuses unchanged: `draft → sent → quotes-in → awarded | cancelled`; "awarded" now means all lines allocated. Awards above the approval threshold go through 4.3.
- Who: sourcing runs and awards; founder awards above threshold or overrides; designer comments on fabric quality (sample linkage); finance view; auditor read-only.

---

## 5. Other additions, ranked

P1 = would visibly matter in a client demo, or is required by ENZI's own answers (discovery §1, §2, §4). P2 = real value after P1. P3 = later or not needed for D2C apparel.

| # | Addition | Rank | One-line rationale |
|---|---|---|---|
| 1 | PO approval workflow (4.3) | P1 | Discovery 2.8 sets who raises and who changes price; approval by value is the first thing a client asks about and every product has it. |
| 2 | Printable/PDF PO and work order with ENZI layout, email-ready | P1 | A PO nobody can send is not a PO; Zoho and Ginesys print. Demo-visible. |
| 3 | Work orders / job work (4.1) | P1 | Discovery 1.4: fabric is sometimes bought by ENZI and sent to the factory; standard apparel pattern (SAP, Odoo, Ginesys jobber). |
| 4 | PO templates (4.2) | P1 | User named it; cheap because Duplicate and prefill exist. |
| 5 | Per-line award + validity enforcement (4.5) | P1 | Whole-quote award is the most visible gap in a quote demo; user named multiple quotations. |
| 6 | Price check: last paid / variance chip + compare columns (4.4) | P1 | Cheap, derived from existing data, very demo-visible. |
| 7 | PO revisions: version number, change summary, re-approval, "revised PO" resend | P2 | Founder-only price change exists; D365 ties change to re-approval. Needs print (2). |
| 8 | Material price history tab + price variance report | P2 | Layer 3 of 4.4; also supports transfer-pricing discussions (discovery 1.5). |
| 9 | Split award and counter-offer rounds | P2 | Useful once supplier count grows; first collection is 50-100 styles. |
| 10 | Vendor price list per supplier (tiers, lead time, MOQ) | P2 | Feeds the compare grid and PO defaults (Odoo, NetSuite). |
| 11 | Supplier onboarding checklist (documents, bank, tax IDs, payment terms) | P2 | "Suppliers not yet chosen" (2.5); finance needs bank/tax data before the first payment. |
| 12 | Budget per season/collection with commitment check at PO approval | P2 | Controls first-collection buying. Only if the client confirms a budget exists. |
| 13 | Bulk approve and approval inbox | P2 | NetSuite, SAP and Ginesys have it; small once the engine exists. |
| 14 | Landed cost allocation to receipts (freight, duty, insurance) | P2 | Discovery §5 splits who pays freight and duty; belongs with Stock/Shipping but PO charges exist. |
| 15 | Blanket/framework agreement with releases | P3 | Standard in ERPs, but ENZI buys per collection, not on recurring call-offs. |
| 16 | Vendor portal (bids, PO confirm, dispatch) | P3 | Big build, needs external auth; ENZI has few suppliers. Emailed PDF covers it. |
| 17 | Weighted bid scoring | P3 | D365/Ariba feature for formal tenders; overkill at ENZI scale. |
| 18 | Catalogues / punch-out | P3 | For indirect spend marketplaces; irrelevant to fabric/trim buying. |
| 19 | Reorder suggestions / auto-PO | P3 | Needs stock levels (Phase 2 Inventory). |
| 20 | Spend cube / advanced analytics | P3 | Existing reports + CSV suffice now. |

Already covered by ENZI at or above the products read: PO lifecycle and statuses, short/late/wrong decision card, receipt tolerance, 3-way match, returns/DN/CNR, sample gate, contracts with 60-day reminder, supplier performance, FX in ₹.

Suggested P1 build order: (2) print/PDF, (1) approval engine, (4) templates (needs approval), (3) work orders (needs print and approval), then (5) and (6) in the quote screens. One sub-task each, with Opus edge tests.

---

## 6. Screenshot index (24 files in `sources/benchmark/img/procurement/`)

| File | Shows |
|---|---|
| odoo-rfq-dashboard.png | Odoo RFQ dashboard with orders by status and late filter |
| odoo-vendor-pricelist-product-config.png | Odoo product purchase tab with vendor pricelist lines |
| odoo-blanket-new-agreement.png | Odoo new blanket order form with products and prices |
| odoo-blanket-new-quotation.png | Odoo RFQ prefilled from a blanket order |
| odoo-blanket-rfq-smart-button.png | Smart button listing orders raised from the agreement |
| odoo-blanket-product-replenishment.png | Product form with replenishment agreement link |
| odoo-template-rfq-smart-button.png | Smart button on a purchase template listing RFQs |
| odoo-subcontract-resupply-diagram.png | Resupply subcontracting workflow diagram |
| odoo-subcontract-resupply-bom.png | Subcontracting BoM with components |
| odoo-subcontract-resupply-moves.png | Stock move history for resupply subcontracting |
| odoo-po-approval-settings.png | Odoo Purchase setting "Purchase Order Approval" with minimum amount |
| odoo-po-approval-user-rights.png | Odoo user access rights for the Purchase app |
| odoo-po-approval-to-approve.png | Odoo PO in "To Approve" state after confirm |
| zoho-inventory-templates-list.png | Zoho Inventory PDF templates page |
| zoho-inventory-template-new.png | Zoho new-template dialog |
| zoho-inventory-template-options.png | Zoho template options menu |
| zoho-inventory-template-customize-panel.png | Zoho template customisation panel (fonts, colours, header/footer) |
| d365-rfq-process.jpg | D365 RFQ process diagram |
| sap-ariba-bid-analysis.png | Ariba bid analysis section of a sourcing event |
| sap-ariba-bid-comparison-overview.png | Ariba bid comparison overview |
| sap-ariba-bid-comparison-item-view.png | Ariba item view: price chart per supplier, filters, historic price toggle (viewed) |
| sap-ariba-split-awards.png | Ariba split award by entire item, percentage or quantity across suppliers (viewed) |
| sap-fashion-subcontracting-1.png | SAP fashion subcontract PO to vendor, components list, subcontracting cockpit (viewed) |
| sap-fashion-subcontracting-2.png | SAP fashion subcontracting, second lesson image (not opened) |

Also in the repo already: `sources/codecanyon/img/perfex-*.png` (Perfex purchase request, quotation compare, PO, contract, debit note, rate log). NetSuite, D365 (except one diagram), Zoho Books and Ginesys pages read had no public step screenshots.

## 7. Sources

Raw copies in `sources/benchmark/raw/<file>`; first line of each = URL.

| Key | Page |
|---|---|
| OD-RFQ | https://www.odoo.com/documentation/18.0/applications/inventory_and_mrp/purchase/manage_deals/rfq.html (`odoo-rfq.md`) |
| OD-BO | https://www.odoo.com/documentation/18.0/applications/inventory_and_mrp/purchase/manage_deals/blanket_orders.html (`odoo-blanket-agreements.md`) |
| OD-TPL | https://www.odoo.com/documentation/18.0/applications/inventory_and_mrp/purchase/manage_deals/purchase_templates.html (`odoo-po-templates.md`) |
| OD-TND | https://thoughtlogik.com/docs/odoo-knowledge-base/purchase/odoo-18-2/overview-2/call-for-tenders/ (`odoo-call-for-tenders.md`) |
| OD-APP | https://www.cybrosys.com/blog/how-to-manage-purchase-order-approvals-in-odoo-18 (`odoo-po-approval-cybrosys.md`) |
| OD-PL | https://www.odoo.com/documentation/18.0/applications/inventory_and_mrp/purchase/products/pricelist.html (`odoo-vendor-pricelist.md`) |
| OD-CB | https://www.odoo.com/documentation/saas-18.3/applications/inventory_and_mrp/purchase/manage_deals/control_bills.html (`odoo-control-bills.md`) |
| OD-SUB | https://www.odoo.com/documentation/20.0/applications/inventory_and_mrp/manufacturing/subcontracting/subcontracting_resupply.html and `.../subcontracting_basic.html` (`odoo-subcontracting-resupply.md`, `odoo-subcontracting-basic.md`) |
| SAP-REL | https://learning.sap.com/courses/exploring-operational-procurement-in-sap-s-4hana/processing-release-procedures-for-purchase-orders_b4d10eab-5570-4b08-b90f-e236ddddb2ae (`sap-release-po.md`) |
| SAP-SUB | https://learning.sap.com/courses/exploring-fashion-functions-and-business-processes-in-sap-s-4hana-for-fashion-and-vertical-business/explaining-subcontracting_ec22e0c0-eb18-4996-8d21-3c345d6916ef (`sap-fashion-subcontracting.md`) |
| SAP-ARB | https://learning.sap.com/courses/project-monitoring-and-event-administration-within-sap-ariba-guided-sourcing/using-bid-analysis-to-award-guided-sourcing-events (`sap-ariba-bid-award.md`) |
| SAP-AGR | https://learning.sap.com/courses/sap-s-4hana-contract-management/outlining-purchasing-agreements-in-sap-s-4hana (`sap-agreements.md`; course outline only: contracts, scheduling agreements with/without release documentation) |
| NS-APR | https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_N2395258.html (`netsuite-po-approval-routing.md`) |
| NS-BPO | https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_4077867135.html (`netsuite-blanket-po.md`) |
| NS-RFQ | https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_4213373490.html (`netsuite-rfq-award.md`) |
| D-RFQ | https://learn.microsoft.com/en-us/dynamics365/supply-chain/procurement/tasks/enter-compare-rfq-bids-award-contracts (`d365-rfq-compare-award.md`) |
| D-RFQO | https://learn.microsoft.com/en-us/dynamics365/supply-chain/procurement/request-quotations (`d365-rfq-overview.md`) |
| D-AGR | https://learn.microsoft.com/en-us/dynamics365/supply-chain/procurement/purchase-agreements (`d365-purchase-agreements.md`) |
| D-APP | https://learn.microsoft.com/en-us/dynamics365/supply-chain/procurement/purchase-order-approval-confirmation (`d365-po-approval-confirmation.md`) |
| D-CM | https://www.d365insider.com/d365-scm-purchase-order-change-management-approvals/ (`d365-change-management.md`) |
| D-VC | https://learn.microsoft.com/en-us/dynamics365/supply-chain/procurement/vendor-collaboration-work-external-vendors (`d365-vendor-collaboration.md`) |
| ZI-APP | https://www.zoho.com/us/inventory/help/transaction-approval-new-flow/configure-approvals.html (`zoho-inventory-approvals.md`) |
| ZI-TPL | https://www.zoho.com/us/inventory/help/settings/templates.html (`zoho-inventory-templates.md`) |
| ZB-PO | https://www.zoho.com/us/books/help/purchase-order/ (`zoho-books-po.md`, overview/index only) |
| GX | `sources/ginesys/features.md` (our earlier read of Ginesys help) |
| PX | `sources/codecanyon/shortlist.md` and `sources/codecanyon/img/perfex-*.png` |
| ENZI | `docs/plan.md` Procurement scope; `packages/domain/src/procurement/{purchase-order,quote-request}.ts`; `apps/web/src/modules/buying/**` |

Fetched but not used in the matrix: `lscentral-product.md`, `bluecherry-home.md` (marketing pages, no procurement detail), `zoho-crm-purchase-orders.md` (empty, JS-rendered), `odoo-rfq.md` Odoo vendor/other pages beyond the keys above.
