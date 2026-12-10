# Procurement gap audit: Ginesys One vs the ENZI console

Audit date 2026-12-10. Our own analysis. It compares what Ginesys One documents for procurement with what the ENZI code does today.

How it was done
- Ginesys side: `sources/ginesys/features.md` section 1 and `sources/ginesys/raw/*.md`, plus 27 further pages saved in `sources/ginesys/procurement/raw/*.md` (gitignored). Each saved file starts with its source URL.
- Our side: code only (`apps/web/src/modules/buying/**`, `apps/web/app/(console)/buying/**`, `packages/domain/src/procurement/**`, `access.ts`, `masters.ts`). Paths below are relative to `packages/domain/src` (domain) or `apps/web/src/modules/buying` (web) unless written in full. Tests, plans and ADRs were not counted as evidence.
- Status meanings: Built = works end to end in the code; Partial = only part of the feature exists; Missing = no code found; N/A = does not apply to ENZI (apparel brand buying fabric and trims, INR plus imports, one buying team).
- Priority: P1 = needed to beat Ginesys in the client demo; P2 = soon after; P3 = later; N/A.
- Honesty note: the Ginesys PO add/edit/print help page could not be retrieved (login-walled or not indexed; searched with 10+ queries). PO fields below come from the Order overview page, the PO tolerance blog, the Indent guide, release notes and the product page. The Service Order, PO Cancellation, Purchase Credit Note and Approval Workflow user-guide pages are also login-walled; their rows rest on index pages and release-note mentions.

## Source key

| Key | URL |
|---|---|
| ORD | https://ginesysone.atlassian.net/wiki/spaces/PUB/pages/28889817 |
| IDX | https://ginesysone.atlassian.net/wiki/spaces/PUB/pages/28825020/Procurement |
| SETUP | https://ginesysone.atlassian.net/wiki/spaces/PUB/pages/28852754/Setting+Up+the+Ginesys+Procurement |
| OPS | https://ginesysone.atlassian.net/wiki/spaces/PUB/pages/28852396/Managing+Operations+Procurement+in+Ginesys+Web |
| GRC | https://ginesysone.atlassian.net/wiki/spaces/PUB/pages/28863473 |
| GIO | https://ginesysone.atlassian.net/wiki/spaces/PUB/pages/28887470 |
| GRT | https://ginesys.atlassian.net/wiki/spaces/PUB/pages/1756561738/Adding+Editing+Deleting+Printing+GRT+Goods+Return+Challan+in+Ginesys+Web |
| INV | https://ginesysone.atlassian.net/wiki/spaces/PUB/pages/28887278 |
| PI | https://ginesysone.atlassian.net/wiki/spaces/PUB/pages/28887309 |
| SI | https://ginesys.atlassian.net/wiki/spaces/PUB/pages/2962489396/Adding+Editing+Deleting+Printing+Service+Invoice+Against+Document+in+Web |
| IND | https://ginesysone.atlassian.net/wiki/spaces/PUB/pages/1546321929/Purchase+Indent+-+User+Guide |
| VEN | https://ginesys.atlassian.net/wiki/spaces/PUB/pages/248479926/How+To+Add+or+Create+Vendors |
| PC | https://ginesys.atlassian.net/wiki/spaces/PUB/pages/251756549/How+To%3A+Manage+the+Price+Chart+Master+in+Ginesys+HO |
| MR | https://ginesysone.atlassian.net/wiki/spaces/PUB/pages/28853141 |
| LBL | https://ginesys.atlassian.net/wiki/label/PUB/ordering (lists the PO Cancellation page, title only) |
| TOL | https://www.ginesys.in/blog/tolerance-can-now-be-defined-in-purchase-order |
| MULTI | https://www.ginesys.in/blog/purchase-order-creation-for-multiple-sites-is-automated |
| PROD | https://www.ginesys.in/products/retail-erp/procurement-management |
| FLOW | https://www.ginesys.in/blog/how-retailers-can-efficiently-manage-purchase-flow-modern-retail-ecosystem |
| NEW-FORMS | https://www.ginesys.in/blog/multiple-new-forms-of-procurement-module-migrated-to-ginesys-web |
| PRT-MULTI | https://www.ginesys.in/blog/goods-from-multiple-invoices-are-now-allowed-in-single-purchase-return-debit-note |
| CNDN | https://www.ginesys.in/blog/release-purchase-debit-note-or-credit-note-now-allowed-without-specifying-vendors-cndn-details |
| GST-DN | https://www.ginesys.in/blog/demystifying-gst-purchase-return-debit-notes-and-sales-return-credit-notes-with-ginesys-retail-erp |
| GRN-ADHOC | https://www.ginesys.in/blog/grn-adhoc-web |
| LR | https://www.ginesys.in/blog/lr-partial-receive-is-now-allowed-from-lr-workbench |
| VPERF | https://www.ginesys.in/blog/how-can-you-drive-better-vendor-performance-with-erp-and-wms |
| RN-12.8.2 | https://ginesysone.atlassian.net/wiki/spaces/PUB/pages/28937520/Release+Note+12.8.2 (PO Excel import with Date From and Validity Period; material type per article) |
| RN-12.15.10 | https://ginesysone.atlassian.net/wiki/spaces/PUB/pages/28970351/Release+Note+12.15.10 (Incoming Logistic Status, PO Tracking, Open Goods Return, Purchase Return Register) |
| RN-12.25.0 | https://ginesysone.atlassian.net/wiki/spaces/PUB/pages/190185776/Release+Note+12.25.0 (PO Tracking Detail register, Approver Master) |
| RN-12.26.5 | https://ginesysone.atlassian.net/wiki/spaces/PUB/pages/393052172/Release+Note+12.26.5 (original vs amended PO quantity, Service Debit Note) |
| RN-12.32.2 | https://ginesysone.atlassian.net/wiki/spaces/PUB/pages/972193793/Release+Note+12.32.2 (Cancel Purchase Order screen) |
| RN-12.34.1 | https://ginesysone.atlassian.net/wiki/spaces/PUB/pages/1111654421/Release+Note+12.34.1 (Cancel Purchase Order with 1000+ lines) |
| RN-12.27.2 | https://ginesysone.atlassian.net/wiki/spaces/PUB/pages/440172718/Release+Note+12.27.2 (Approver Master and site assignment) |

## 1. Feature table

### 1a. Masters and setup

| # | Ginesys feature | Source | Our status | Where in our code / what is missing | Priority | Notes |
|---|---|---|---|---|---|---|
| 1 | Vendor master (ID, name, alias, class, owner) | VEN, SETUP | Partial | `domain/masters.ts:42-55` (name, kind, country, currency, paymentTerms, contacts, status, rating); form `web/suppliers/supplier-form.tsx:94-129`. No alias, no manual vendor code, no owner. | P2 | Ours adds a 1-5 rating and an on-hold state Ginesys vendor docs do not show. |
| 2 | Vendor class: supplier, agent, jobber, transporter | VEN | Partial | `masters.ts:41` kinds mill, factory, trims, forwarder, packaging. Forwarder is close to transporter. No agent, no jobber. | P3 | Kinds are textile-specific, which suits ENZI better than Ginesys retail classes. |
| 3 | Billing and shipping address tabs, several contacts and phones | VEN | Partial | `masters.ts:36-40,50` stores a contact array, but `supplier-form.tsx:123-129` edits one contact only. No address at all. | P2 | Needed on a printed PO. |
| 4 | Vendor procurement settings (tax region, tax group, trade group, purchase term, purchase form) | VEN, SETUP | Partial | Only free-text `paymentTerms` (`masters.ts:47`). No tax group, trade group or tax region. | P2 | GST place-of-supply drives CGST/SGST/IGST, see row 38. |
| 5 | Vendor order settings: PO currency, deliver-within days, buffer days, PO value limit | VEN | Partial | Currency: built (`masters.ts:46`, PO form pre-fills it, `web/purchase-orders/po-form.tsx:262-273`). Delivery days, buffer days and value limit: missing. | P2 | The value limit is the hook for PO approval, row 33. |
| 6 | Vendor price settings: price chart or rule (MRP minus x percent) | VEN, PC | Missing | No price chart or default-rate entity anywhere in `domain/procurement/**`. Contracts (`domain/procurement/contract.ts`) have a total value only, no rates. | P1 | Ginesys markets price charts as the way to speed up regular buying (PROD). See top-10 item 2. |
| 7 | Price Chart master: vendor-wise, item-wise rate from a start date | PC, PROD | Missing | Same as row 6. The PO line rate is typed by hand (`po-form.tsx:500`). `Material.preferredSupplierId` exists (`masters.ts:73`) but carries no rate. | P1 | |
| 8 | Vendor payment settings: cash discount within N days | VEN | Missing | Not found. | P3 | |
| 9 | Vendor item-creation pricing (RSP/WSP markup) | VEN | Not applicable to ENZI | ENZI buys materials, not retail-priced finished goods. | N/A | |
| 10 | Vendor logistics flags (gate entry, bale-wise qty, shipment tracking) | VEN, LR | Missing | No gate entry, LR or bale fields. PO has a `shipped` status only (`domain/procurement/purchase-order.ts:9`). | P3 | |
| 11 | Vendor credit/sales tab (vendor that is also a customer) | VEN | Not applicable to ENZI | | N/A | |
| 12 | Vendor TDS tagging (section, rate exceptions) | VEN, PI, RN-12.32.2 | Missing | No TDS anywhere in domain or web. | P2 | India-specific. Needed once the client asks how payables are computed. |
| 13 | Bulk Excel import of vendors, GST update import | PROD, IDX | Missing | No file import code in `apps/web/src`. Only CSV export on reports (`web/reports/csv.ts:15`). | P2 | Useful for onboarding the client's real supplier list. |
| 14 | Margin Rule master and per-vendor allocation | MR | Not applicable to ENZI | Retail MRP/margin check on receipt. ENZI receives materials, not priced stock. | N/A | |
| 15 | Assign organization site to vendor | IDX | Missing | Suppliers are global. Two buying companies exist (`web/masters.ts` companies) but no supplier-to-company link. | P3 | |
| 16 | Charge master and invoice overheads (freight, insurance, duty, discounts) | SETUP, ORD, INV | Partial | PO carries four fixed charge fields (`purchase-order.ts:49-55`, form `po-form.tsx:94-97,126`) added to the total (`purchase-order.ts:98`). No charge master, no discount charge, and none on receipt or invoice. | P1 | See landed cost, row 31. |
| 17 | Terms and Trade Group masters | SETUP | Partial | Payment terms are free text on supplier and PO (`purchase-order.ts:72`). No master. | P3 | A short list of standard terms would remove typos at no cost. |
| 18 | Services master and service contracts | SETUP | Partial | Contracts exist: `domain/procurement/contract.ts:1-109`, screens under `app/(console)/buying/contracts/*`. They record title, supplier, dates, value and terms; no service catalogue and no orders raised against them. | P3 | |
| 19 | Numbering schemes per document and site | SETUP | Partial | `nextNumber(prefix, existing)` at `masters.ts:99-104`, prefix per document type (for example `return-note.ts` `PREFIX`). No per-site or per-company scheme and no admin screen. | P3 | |

### 1b. Indent and requisition

| # | Ginesys feature | Source | Our status | Where in our code / what is missing | Priority | Notes |
|---|---|---|---|---|---|---|
| 20 | Purchase Indent: pre-PO request at article level | IND | Built | `domain/procurement/requisition.ts:36-128`; screens `web/requisitions/*`, `app/(console)/buying/requisitions/*`. Lines are material or free text with unit. | P1 (done) | Ours allows free-text lines, so an unlisted material can be requested. |
| 21 | Indent lifecycle: draft, approval, approved, PO created, withdrawn, rejected | IND | Built | Statuses draft, submitted, approved, rejected, withdrawn, converted (`requisition.ts:38-45`); transitions at `requisition.ts:76-117`. Reject needs a reason. Creator or founder submits/withdraws (`access.ts:56-58`). | P1 (done) | Ginesys has a Reverted state we lack. Minor. |
| 22 | Indent to PO conversion (auto or manual "Create Order") | IND | Built | `web/purchase-orders/prefill.ts:46` `prefillFromRequisition`; requisition becomes `converted`. | P1 (done) | Manual only; no auto-create on approval. |
| 23 | Multi-level approval hierarchy for indents (Entities, Hierarchies, Rules, Priority set) | IND, RN-12.25.0 | Partial | One approval step by role (`requisition.approve`, `access.ts:57`). No levels, no value rule, no approver master. | P2 | |
| 24 | Indent attachments, images, voice notes; mobile indent app | IND | Missing | No upload anywhere. | P3 | Photos of a swatch on a requisition are a plausible fashion-specific ask. |
| 25 | Article Category Mix master (allowed size/colour per article) | IND | Not applicable to ENZI | Retail size-colour matrix. | N/A | |
| 26 | Purchase planning: suggested quantity from stock, safety stock, demand | FLOW | Missing | No reorder level, safety stock or suggestion logic (search of domain found none). | P2 | |
| 27 | Request for quotation and quote comparison | not documented by Ginesys | See section 2 | | | |

### 1c. Ordering

| # | Ginesys feature | Source | Our status | Where in our code / what is missing | Priority | Notes |
|---|---|---|---|---|---|---|
| 28 | Purchase Order header (site, vendor, type, currency, terms, agent, transporter, delivery dates, remarks) | ORD, PROD | Partial | `purchase-order.ts:60-81`: company, supplier, deliverTo, currency, fxRate, paymentTerms, purpose, owner, orderDate, notes. No agent, transporter, PO-level delivery date or purchase type. | P2 | Agent and transporter matter less for ENZI. |
| 29 | PO lines: item, qty, rate, tax, discount, delivery date, remark | ORD, PROD | Partial | `purchase-order.ts:35-46`: material, qty, uom, rate, taxPct, tolerancePct, dueDate. Missing: line discount, line remark. | P1 | Discount is on the Ginesys product page; add `discountPct`. |
| 30 | Per-item tolerance percent for excess receipt | TOL | Built | `tolerancePct` (`purchase-order.ts:42`), limit `lineMaxReceivable` (`:136`), enforced in the receipt form (`web/receipts/receipt-form.tsx:145`) and by `withinTolerance` (`:143`). | P1 (done) | Same rule as Ginesys (110 on 100 at 10 percent). Ginesys also mentions short tolerance; we handle shortfall by an attention item and a claim instead. |
| 31 | Multi-currency PO, imported-goods charges, true-up at invoice | ORD, SETUP | Partial | Multi-currency: built, `fxRate` per PO, `latestRateToInr` (`purchase-order.ts:104`), INR total `poTotals` (`:95-101`). Charges on PO: built. True-up at invoice and landed cost per unit: missing (invoice has qty and rate only, `domain/procurement/supplier-invoice.ts:11-40`). | P1 | See top-10 item 6. |
| 32 | PO status flow (draft, open, partly received, closed, cancelled) | ORD (statuses inferred) | Built | 9 statuses incl. sent, confirmed, in-production, shipped (`purchase-order.ts:5-15`); transitions `NEXT` (`:193-203`); stepper in `web/purchase-orders/po-detail.tsx`. | P1 (done) | Richer than Ginesys, which documents no statuses. |
| 33 | PO approval before release (Approval Workflow, value rules, approver master) | IND, RN-12.25.0, RN-12.27.2, FLOW | Missing | PO has no pending-approval state and no value threshold. Only role gates (`po.raise`, `po.transition`, `po.changePrice`, `access.ts:44-46`). Founder-only price change after sending is a partial control. | P1 | See top-10 item 1. |
| 34 | PO value limit per vendor / user profile checks | VEN, IDX | Missing | No limit check in `purchase-order.ts`. | P2 | Comes with row 33. |
| 35 | Edit rules after creation (qty, rate, dates editable; vendor, site locked) | IND, ORD | Built | `isEditable` (`purchase-order.ts:191`), `canEditPrice` (`:186`); form disables price fields (`po-form.tsx:250,344`). | P1 (done) | |
| 36 | PO amendment with original vs amended quantity visible | RN-12.26.5 | Partial | Edits are logged in `history` (`purchase-order.ts:57-58,229`), but the original quantity is not kept as a field, so the list cannot show "ordered 100, amended 120". | P2 | |
| 37 | PO Cancellation (own document; cancelled qty releases pending qty) | LBL, RN-12.32.2, RN-12.34.1 | Partial | Whole-order cancel from draft, sent, confirmed (`purchase-order.ts:194-196`), and "cancel the remainder" closes a part-received PO (`web/purchase-orders/po-detail.tsx:174-186`). No cancel reason field, no cancelled quantity per line, no separate document. | P1 | See top-10 item 4. |
| 38 | Tax on PO (GST) | PROD, ORD | Partial | Single `taxPct` per line (`purchase-order.ts:41,93`). No CGST/SGST/IGST split, no place of supply, HSN is on the material only (`masters.ts:72`). | P2 | Fine for a demo; raise when a real GST invoice is discussed. |
| 39 | Excel import to create POs, for many sites at once | MULTI, RN-12.8.2 | Missing | No import. | P2 | |
| 40 | Service Order and Service Order cancellation | OPS, SI | Missing | No service order document. | P3 | Only if ENZI orders job-work. |
| 41 | Duplicate / copy a PO | not documented | Built (extra) | `web/purchase-orders/po-detail.tsx:145-164`; also line copy `po-form.tsx:522`. | P3 | |
| 42 | Vendor-portal sync (Supplymint) | PROD | Missing | No supplier-facing access. "Sent" and "Confirmed" are marked by staff (`purchase-order.ts:220-227`). | P3 | |
| 43 | PO print and PDF | ORD, GRC, PI | Missing | No print or PDF code in `web/**` (searched `print`, `pdf`). | P1 | See top-10 item 3. |
| 44 | Attachments on documents (PDF, JPG) | GRC, PI | Missing | No file upload in `web/**` or `app/**`. | P1 | See top-10 item 7. |
| 45 | User-defined fields on PO and items | IND, ORD | Missing | None. | P3 | |
| 46 | Sample-gated ordering | not documented | See section 2 | | | |

### 1d. Goods in

| # | Ginesys feature | Source | Our status | Where in our code / what is missing | Priority | Notes |
|---|---|---|---|---|---|---|
| 47 | Goods receipt against a PO (only PO items, tolerance enforced) | GRC, GIO, PROD | Built | `domain/procurement/receipt.ts:45-110` `receiptLinesFromPo`, `receiptProblems`, `postReceipt`; screens `web/receipts/*`. Updates PO line `receivedQty` and PO status (`purchase-order.ts:174`). | P1 (done) | |
| 48 | Adhoc receipt (no PO) and mixed receipt | GRC, GRN-ADHOC | Missing | Receipt form requires a PO (`web/receipts/receipt-form.tsx:62-105`). | P2 | A walk-in delivery without a PO is a real fabric-trade case. |
| 49 | Receipt header: vendor, type, currency and exchange rate, date, stock point | GRC | Partial | Receipt has PO, location, received date, receiver, notes (`receipt.ts:28-42`). Currency and rate come from the PO, not editable. | P3 | |
| 50 | Item entry: barcode scan, search, import, create item inline | GRC, PROD | Missing | Lines are prefilled from the PO only. No scan or inline material create. | P3 | Fabric rolls rarely scan like retail SKUs. |
| 51 | Batch / serial capture on receipt | GRC, inv docs | Missing | Receipt line has qty and qc only (`receipt.ts:19-26`). No roll or lot number, shade or batch. | P2 | Roll/lot numbers are a normal fabric requirement. |
| 52 | Inventory effect of receipt (stock updated; finance untouched) | GRC | Partial | Posting updates the PO only (`receipt.ts:82-110`). No stock ledger or stock-on-hand module in `buying`; the Stock area exists in navigation (`access.ts:29`). | P1 | Confirm with the stock owner how receipts should feed stock. |
| 53 | Inbound quality check on receipt | none (Ginesys has no inbound QC) | See section 2 | | | |
| 54 | Auto-create Purchase Invoice from receipt | GRC | Missing | Invoice is entered manually against a PO, then matched (`web/invoices/invoice-form.tsx`). | P2 | The three-way match makes up for it. |
| 55 | Logistics block, gate entry, LR with partial receive | GRC, LR, RN-12.15.10 | Missing | None. | P3 | |
| 56 | Side panel: document summary, vendor stats (received-not-invoiced, outstanding, last invoice) | GRC | Partial | Supplier detail shows orders, on-time %, short %, year spend (`web/suppliers/supplier-detail.tsx:84-85`); the PO has an ordered/received/invoiced summary. No outstanding-payable figure. | P2 | |
| 57 | Print receipt, print barcodes | GRC | Missing | See row 43. | P2 | |

### 1e. Returns

| # | Ginesys feature | Source | Our status | Where in our code / what is missing | Priority | Notes |
|---|---|---|---|---|---|---|
| 58 | Goods Return Challan against a receipt or adhoc | GRT | Partial | Return type `goods-return` with receipt link (`domain/procurement/return-note.ts:8-10,34-52`). Limited to what the receipt delivered (`:88-101`). No adhoc return; no stock reduction found. | P2 | |
| 59 | Rule: non-consignment return only after invoice exists | GRT | Missing | `invoiceId` is optional (`return-note.ts:43`). No rule. | P3 | Not needed for the demo. |
| 60 | Release action on GRT, then locked | GRT | Partial | Return lifecycle is raised, acknowledged, settled (`return-note.ts:19`), with settle rules at `:158-167`. Raise and settle are separate rights (`access.ts:50-51`). | P2 | Different model: supplier acknowledgement instead of a release. |
| 61 | Purchase Return (financial document for a goods return) | INV, NEW-FORMS | Partial | Return notes carry lines, tax and totals (`return-note.ts:60-74`) but are not netted against any payable. | P1 | See top-10 item 6. |
| 62 | Goods from multiple invoices in one return / debit note | PRT-MULTI | Missing | A note links one PO and one optional invoice (`return-note.ts:40-43`). | P3 | |
| 63 | Release a debit/credit note without vendor CN/DN details | CNDN | Not applicable to ENZI | Ours has no vendor-side note numbers to be optional. | N/A | |

### 1f. Invoicing

| # | Ginesys feature | Source | Our status | Where in our code / what is missing | Priority | Notes |
|---|---|---|---|---|---|---|
| 64 | Purchase Invoice pulling receipts, overheads, charges | PI, INV | Partial | Supplier invoice has supplier ref, dates, lines of qty and rate (`supplier-invoice.ts:22-40`). No charges, no tax lines, no discount. | P1 | |
| 65 | Invoice states: un-posted, released, revert | PI | Built (different model) | draft, matched, difference, approved, paid, on-hold (`supplier-invoice.ts:8`); `transitionInvoice` (`:164`) and `releaseInvoice` (`:203`) return an on-hold invoice to its earlier state. | P1 (done) | |
| 66 | Document adjustment against advances and debit notes | PI, INV | Missing | Return notes and invoices are separate lists; `ReturnNote.invoiceId` is a pointer only. | P1 | See top-10 item 6. |
| 67 | GST charges and TDS on goods (194Q) | PI, GST-DN | Missing | No tax split, no TDS. | P2 | |
| 68 | Service Invoice (against document, adhoc) | SI | Missing | None. | P3 | |
| 69 | Debit Note and Credit Note | INV, GST-DN | Partial | Types `debit-note`, `credit-note-request`, `goods-return` (`return-note.ts:8-17`); status raised, acknowledged, settled. No GST note format and no ledger effect. | P1 | |
| 70 | Cash discount on early payment, AP voucher | INV | Missing | Invoice reaches `paid` as a status flag only (`web/invoices/invoice-detail.tsx:56,102`). No payment record, voucher or bank detail. | P2 | Finance area is a separate part of the console. |
| 71 | Consignment purchase / consignment invoice | GRC, INV | Not applicable to ENZI | | N/A | |

### 1g. Approvals

| # | Ginesys feature | Source | Our status | Where in our code / what is missing | Priority | Notes |
|---|---|---|---|---|---|---|
| 72 | Approval workflow engine (entities, hierarchies, rules, priority) | IND, RN-12.25.0 | Partial | Fixed role gates, not configurable (`access.ts:43-68`). Two-step sample approval and invoice approval are hard-coded. | P1 | See row 33. |
| 73 | Approver master and site assignment | RN-12.25.0, RN-12.27.2 | Partial | The role matrix is edited in code; the Roles page shows it (`web/settings/roles-page.tsx`). No per-person approver with limits. | P2 | |
| 74 | Inbox for approvals, bell/email/push alerts | IND | Partial | Today and Needs attention list what waits on each person (`domain/activity.ts:32-41`, `web/attention/needs-attention.tsx`, `app/(console)/today/page.tsx`). No email, push or bell. | P2 | |
| 75 | Reject needs a remark; withdraw with reason | IND | Built | Requisition reject needs a reason (`requisition.ts:104`); sample rejection stores a reason (`sample.ts:35`); invoice approval of a difference needs a note (`supplier-invoice.ts:185`). | P1 (done) | |
| 76 | Audit trail of create/edit | IND | Partial | Every document has a `history` list (PO `purchase-order.ts:57,80`; receipt, invoice, return, sample). Field-level edit history is not kept. | P3 | |

### 1h. Reports

| # | Ginesys feature | Source | Our status | Where in our code / what is missing | Priority | Notes |
|---|---|---|---|---|---|---|
| 77 | Purchase Order Status report | IDX | Built | `web/reports/aggregate.ts:45-60` `poStatusSummary`; shown in `reports-page.tsx` (option "Purchase order status", `:42`). CSV export (`:206`). | P1 (done) | |
| 78 | Purchase Order Tracking (detail and summary: ordered, received, cancelled, pending) | IDX, RN-12.15.10, RN-12.25.0 | Partial | We have status summary and a late-orders report (`aggregate.ts:62-80`). No ordered/received/cancelled/pending by line, and no cancelled qty exists to report on. | P1 | See top-10 item 5. |
| 79 | GRC Register | IDX | Built | Report "Receipts" (`reports-page.tsx:44`, receipts register in `aggregate.ts`). | P1 (done) | |
| 80 | Invoice Register | IDX | Built | Report "Supplier invoices" (`reports-page.tsx:45`). | P1 (done) | |
| 81 | Return Register; Open Goods Return (debit note pending) | IDX, RN-12.15.10 | Missing | Reports list has no returns report (`reports-page.tsx:41-48`: status, late, receipts, invoices, performance, spend). | P1 | See top-10 item 5. |
| 82 | Service Register | IDX | Missing | No service documents. | P3 | |
| 83 | Incoming Logistic Status (gate entry to GRC) | RN-12.15.10 | Missing | | P3 | |
| 84 | Report builder / data sources / scheduled report | RN-12.25.0 | Missing | Reports are six fixed views with date and company filters and CSV download. | P3 | |
| 85 | Vendor performance analytics | VPERF | Partial | `domain/procurement/supplier-performance.ts`: orders, on-time %, short %, spend; report "Supplier performance" and supplier detail. No quality or price-variance measure. | P2 | Ginesys documents none of this as a built-in report; we are ahead, see section 2. |

### 1i. Cross-cutting

| # | Ginesys feature | Source | Our status | Where in our code / what is missing | Priority | Notes |
|---|---|---|---|---|---|---|
| 86 | Role-based rights per document (Add, Modify, Delete, Release, Revert, Print, Create Order) | IDX, IND | Built (different model) | 22 actions in one matrix (`access.ts:43-68`), `can(user, key)` (`:86`); 7 roles (`:15-23`). No separate Print or Delete rights. | P1 (done) | |
| 87 | Barcode scanning on every screen | PROD | Not applicable to ENZI | Materials are ordered in metres, kilos and rolls. | N/A | |
| 88 | Excel import and export | PROD | Partial | Export: CSV per report (`web/reports/csv.ts`). Import: none. | P2 | |
| 89 | Multi-site documents (owner site) | IDX | Partial | A PO has `companyId` and `deliverToId` (`purchase-order.ts:66-68`). Documents are not scoped to a site; roles see all. | P3 | |
| 90 | Mobile access | IND, PROD | Missing | Web console only (responsive layout not audited). | P3 | |
| 91 | Delivery schedule per order line (several dates) | ORD (services) | Partial | One `dueDate` per PO line (`purchase-order.ts:43`). Late tracking works on it (`:162`). | P3 | |

## 2. What we have that Ginesys does not document

Each item was checked in the code. "Ginesys has no equivalent" means none of the 27+ pages read describes one; it is not proof that Ginesys lacks it everywhere.

| Feature | Verified where | What it does |
|---|---|---|
| Sample gate on ordering | `domain/procurement/purchase-order.ts:210-218` `sampleGateBlocks`; used on confirm at `web/purchase-orders/po-detail.tsx:126-134`; material flag `needsSample` at `masters.ts:72-73`; sample module `domain/procurement/sample.ts` | A PO line for a flagged material cannot be confirmed until an approved sample exists for that material. |
| Two-step sample approval (designer, then founder), rounds and rejection reasons | `sample.ts:14-35`, `access.ts:52-55` | Round numbers, reject reason, new round after rejection. |
| Supplier contracts with a 60-day expiry reminder and renewal chain | `domain/procurement/contract.ts:4,44-50` (`EXPIRING_DAYS = 60`, `contractStatus`), renew links at `:20-23`; attention kind `contract-expiring` at `domain/activity.ts:37` | Contract goes expiring at 60 days or fewer, shows on Needs attention, renewal creates the next period. |
| Three-way match by line | `domain/procurement/supplier-invoice.ts:92-125` `matchInvoice` | Compares PO rate, received qty and billed qty/rate per line, nets qty already billed on other invoices, shows the difference with and without tax; approving a difference needs a written note (`:185`). Ginesys has no match step in what we read. |
| Combined debit note and credit-note request with one shared claim | `domain/procurement/return-note.ts:75-101` (`sameClaim`, `claimed`, `availableQty`) | A shortfall can be claimed only once across debit note and credit-note request; a goods return is counted separately; caps are enforced (`:120-140`). |
| Claims prefilled from the delivery shortfall | `return-note.ts:105` `prefillLines` | Shortfall comes from ordered minus received. |
| Request for quotation, quote comparison, award to PO | `domain/procurement/quote-request.ts` (`compareQuotes`, `awardRfq`), `web/quotes/compare.tsx`, `prefillFromQuote` at `web/purchase-orders/prefill.ts:24` | Ginesys documents no RFQ; indent goes straight to PO. |
| Inbound QC state per receipt line | `domain/procurement/receipt.ts:16-17` (awaiting-inspection, passed, held, rejected) | Ginesys has no inbound QC. QC role added (`access.ts:19`). Note: the state is stored but nothing was found that blocks stock or invoicing on it. |
| RBAC matrix page | `web/settings/roles-page.tsx`, `app/(console)/settings/roles/page.tsx`, matrix in `access.ts:43-68` | One readable role-by-action table; a single `can()` call for every screen. |
| User management with last-founder safeguards | `access.ts:99-122` (`deactivateProblem`, `roleChangeProblem`) | Cannot switch off yourself or the last active founder. |
| Today and Needs attention | `app/(console)/today/page.tsx`, `app/(console)/needs-attention/page.tsx`, `domain/activity.ts:32-41` | Eight attention kinds: short delivery, late PO, quotes to award, sample awaiting, invoice difference, contract expiring, requisition awaiting, return unacknowledged; person-scoped, founder and auditor see all (`access.ts:64`). |
| Supplier hold with a stated reason that warns on PO | `masters.ts:51-53`; `web/purchase-orders/po-form.tsx:256-258,295` | Picking a held supplier shows the reason. |
| Late / short / over delivery detection | `purchase-order.ts:162-171` `isLate`, `attentionKind` | Drives Today and the PO list "Late" filter. |
| Supplier performance (on-time %, short %, spend) | `domain/procurement/supplier-performance.ts` | Per supplier and as a report. |
| Founder-only price change after send | `purchase-order.ts:186-188`, `access.ts:46` | A control Ginesys documents only through generic Modify rights. |
| Duplicate PO | `web/purchase-orders/po-detail.tsx:145-164` | One-click copy into a new draft. |

## 3. Summary

Counts are over the 91 table rows. Rows 27, 46 and 53 are not Ginesys features (they point to section 2), so they are counted separately.

| Status | Count |
|---|---|
| Built (incl. "Built, different model" and our extras) | 14 |
| Partial | 33 |
| Missing | 34 |
| Not applicable to ENZI | 7 |
| See section 2 (our extras, no Ginesys feature) | 3 |

Priority split of the 88 Ginesys rows: P1 = 30 (13 already done, 17 open gaps), P2 = 26, P3 = 25, N/A = 7.

### Top 10 P1 gaps (all open ones, ordered by demo impact)

1. **PO approval by value** (rows 33, 34, 72). Add a `pending-approval` PO status plus one threshold setting; above it, `po.transition` to "sent" needs a second role (founder or finance). Reuse the Needs attention list as the inbox.
2. **Price chart / agreed rate** (rows 6, 7). Add a small `rates` entity (supplier, material, rate, valid from); prefill the PO line rate and flag a typed rate that differs from it.
3. **PO print / PDF and send** (row 43). A print-styled PO view (supplier address, lines, tax, charges, terms) with a browser print button; "Sent" then means something to the supplier.
4. **PO cancellation with reason and cancelled quantity** (row 37). Capture a reason on cancel, store `cancelledQty` per line on "cancel the remainder", and show original vs amended quantity (row 36).
5. **Procurement registers** (rows 78, 81). Add two reports to `reports-page.tsx`: PO tracking (ordered, received, cancelled, pending per line) and a returns register with open debit notes pending.
6. **Charges, landed cost and note netting on invoice** (rows 16, 31, 61, 64, 66, 69). Extend `SupplierInvoice` with charge and tax lines, show landed cost per material, and net settled debit or credit notes against the invoice's payable.
7. **Attachments** (row 44). Allow a file on PO, receipt and supplier invoice (delivery challan photo, supplier PDF), stored in the local repository for the demo.
8. **PO line discount** (row 29). Add `discountPct` to `PoLineSchema` and fold it into `lineSubtotal`; shown on the form, detail and print.
9. **Receipt feeds stock** (row 52). On `postReceipt` write a stock movement (or at least expose posted receipt lines to the Stock module) and honour the QC state so a rejected line does not count as stock.
10. **Configurable approval rules** (row 72). Move the hard-coded approval steps (requisition, sample, invoice) behind one small rules table in Settings so the client can see approvals configured, not coded.

(The 13 P1 rows marked "done" are not repeated. Open P1 rows not in this top 10: 16, 61 and 69 are folded into item 6; 29 is item 8; 64 and 66 are item 6.)

### What could not be verified
- The Ginesys PO add/edit/print/approval page, PO Cancellation page, Service Order page and Purchase Credit Note page (all login-walled or unindexed). Rows 28-29, 33, 37, 40, 69 rest on overview and release-note text.
- Whether a posted receipt or goods return changes stock (no stock module in the Buying code; not checked outside it).
- Whether QC state "held" or "rejected" blocks anything downstream.
- Mobile layout quality.
- Test coverage was not used as evidence; no tests were run.
