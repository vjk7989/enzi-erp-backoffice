# Finance and Accounting benchmark for ENZI

Date: 2026-12-10. Research only. Raw pages and images are in `sources/benchmark/raw/fin/` and `sources/benchmark/img/finance/` (gitignored, local only).
References like "A1.8" mean `sources/discovery-answers.md` question 1.8. Source tags like [S6] are defined in section 6.

Evidence level: Odoo (India GST, landed cost, bank reconciliation, batch payments, FX, budgets, valuation, intercompany), NetSuite (intercompany, elimination, payment files), Tally (e-invoice, e-way bill) and Ginesys were read from vendor pages. SAP, Dynamics 365, Zoho and Xero were only partly reachable (see "Not reached" in section 6). A cell marked with a dagger (†) comes from general product knowledge, not from a saved page; treat it as unverified.

## 0. What the answers say that drives finance

| Fact | Answer | Consequence |
|---|---|---|
| Two companies plus "one more country" | A1.1 | Ledger is multi-company from day 1; do not hard-code two. |
| Invoice chain Factory → Singapore → India; Singapore never holds goods (paper only) | A1.2, A5.2 | The Singapore sale to India has no physical movement of its own; an event triggers it. |
| Title passes when goods clear Indian customs | A1.3 | Singapore → India invoice trigger = Bill of Entry cleared (section 2.3). |
| Transfer price method set by tax advisers | A1.5 | Price is a configurable rule per supplier/style, not code. |
| Accounting software per company not decided | A1.6 | Open: own ledger, or post to an external one. Section 5 gives a position. |
| Tax settings signed off by Rajapushpa Finance, auditors, Sathguru | A1.7 | A "tax configuration approved" gate before go-live. |
| Supplier invoices converted at the rate on payment date | A1.8 | Realised FX gain/loss at payment; period-end revaluation of open items to confirm with advisers. |
| Singapore pays suppliers; the system prepares the list, the bank portal pays | A1.9, A1.10 | Payment run exports a list/file. No bank API. |
| Singapore pays freight; India pays duty | A5.3 | Landed cost spans two companies; freight and duty bills sit in different ledgers. |
| Freight by weight, duty by value; recoverable import taxes: adviser confirms | A5.6, A5.7 | Allocation per cost element; per-tax "capitalise or recover" flag. |
| Customer invoice and store receipt are standard GST documents | A7.10, A8.6 | GST invoice fields in P1 for India. Adviser confirms details. |
| Prepaid only, no COD; UPI, cards, net banking, wallets | A7.1, A7.6, A9.10 | Gateway settlement reconciliation; no COD reconciliation. |
| Store end of day: count cash vs expected, record differences, send to head office | A8.7 | Store day-close document with cash over/short. |
| Refund is store credit only; no refund fee | A9.5, A9.6 | Store credit is a liability with a ledger of issues and uses. |
| Points liability; expiry 12 months; tax treatment by advisers | A13.5, A13.6, A13.7 | Points liability accrual and expiry release; returns reverse points. |
| Payroll centralised; salaries visible to founder and HR only | A10.2, A10.6 | Finance sees payroll journals in total, not per person. |
| Expenses: travel, hotel, meals, conveyance; manager checks before payroll; overseas receipts at claim-date rate | A10.7, A10.10, A10.11 | Expense claim feeds payroll; FX at claim date. |
| Reports: Monthly P&L pack; invoices kept 8 years | A11.9, A11.7 | Per-company and combined P&L; immutable invoices. |
| Launch July to August 27, four stores | A12.1 | Finance P1 must be small. |

Selvedge onboarding pages 4, 6, 9 [S30]: finance is "posts itself from operations"; essential controls are GST invoices, settlements, landed cost, intercompany invoices; budgets and payroll runs for India and Singapore are the later vision.

## 1. Sub-module map

```
FINANCE & ACCOUNTING
├─ 1  Chart of accounts and ledger set-up
│   ├─ Companies / legal entities (own COA, currency, fiscal year, tax IDs: GSTIN/PAN) [S5][S18]
│   ├─ Account groups and types; control (reconciliation) accounts for AR/AP/stock [S18][S29]
│   ├─ Analytic dimensions: channel, store, brand/style, season, shipment [S7][S19]
│   └─ Fiscal years and periods (open / closed per company) [S14]
├─ 2  Journals and postings
│   ├─ Journal types: sales, purchase, bank, cash, stock valuation, landed cost, payroll, general, intercompany [S2][S6]
│   ├─ Manual journal entries, reversals, recurring entries
│   └─ Auto-posting from Buying, Stock, Selling, POS, Payroll (source link on every entry) [S29]
├─ 3  Accounts payable
│   ├─ Supplier invoices (PO/receipt match, tax lines, charges) [S29]
│   ├─ Debit notes and credit-note requests (against invoice/receipt) [S29]
│   ├─ Advances to suppliers and adjustment against invoices [S29]
│   ├─ Due list, aging, payment scheduling
│   ├─ Payment runs / batches and bank file or list export [S2][S17]
│   └─ Vendor tax: TDS, TCS, GST input, reverse charge [S5]
├─ 4  Accounts receivable
│   ├─ Customer invoices: B2C online (GST invoice), store receipts, intercompany (SG → IN) [S5][S22]
│   ├─ Credit notes (returns) and store-credit issue
│   ├─ Receipts and payment-gateway settlements (UPI, card, net banking, wallet) [S27]
│   └─ Aging and statements (mainly intercompany; B2C is paid at order)
├─ 5  Banking and reconciliation
│   ├─ Bank accounts per company and currency [S9]
│   ├─ Statement import (CSV/OFX/API) and reconciliation models/rules [S3][S4]
│   ├─ Batch payment matching (one bank line ↔ many payments) [S2]
│   ├─ Internal transfers and gateway clearing accounts
│   └─ "To check" queue for unclear lines [S2]
├─ 6  Cash management (store)
│   ├─ Store end-of-day: expected vs counted, over/short, deposit to bank, send to head office (A8.7) [S29]
│   ├─ Petty cash / float per store
│   └─ Cash-in-transit to bank deposit match
├─ 7  Intercompany
│   ├─ Entity pairing and counterpart accounts (IC receivable / IC payable) [S1][S16]
│   ├─ Counterpart documents (paired invoice/bill) auto-generated [S1][S15]
│   ├─ Transfer-price rule (A1.5)
│   ├─ IC reconciliation report (mismatch list) and period-end elimination [S14][S15]
│   └─ Cumulative translation adjustment on consolidation [S14]
├─ 8  Multi-currency and FX
│   ├─ Rate tables (manual / feed), rate rule per use (payment date, claim date) [S9][S10]
│   ├─ Realised FX at settlement [S11]
│   ├─ Unrealised FX revaluation of open items and bank (period end) [S9][S14]
│   └─ Dual amounts on every line (company currency + document currency) [S9]
├─ 9  Landed cost
│   ├─ Cost elements: freight, insurance, customs duty, clearance, other [S6]
│   ├─ Split methods: equal, quantity, value, weight, volume [S6]
│   ├─ Per-shipment landed cost document with posted journal [S6]
│   └─ Bill of Entry capture for import duty [S5]
├─ 10 Inventory valuation / COGS
│   ├─ Costing method per category (AVCO, FIFO, standard) [S12][S13]
│   ├─ Perpetual (automatic) valuation entries on receipt and issue [S12][S13]
│   ├─ COGS at sale (Anglo-Saxon) [S12]
│   └─ Stock-to-ledger reconciliation report [S29]
├─ 11 Tax
│   ├─ GST: HSN, rates, place of supply, GSTIN, input credit, returns data (GSTR-1, 2B) [S5][S22]
│   ├─ e-Invoice (IRN, QR via IRP) [S5][S22][S25]
│   ├─ e-way bill [S5][S23]
│   ├─ TDS / TCS [S5]
│   ├─ Bill of Entry and customs duty [S5]
│   └─ Singapore GST (basic) †
├─ 12 Fixed assets (later)
│   ├─ Asset register, categories, depreciation schedules [S19] †
│   └─ Store fit-out as capitalised asset, disposal
├─ 13 Budgets and cost control
│   ├─ Budget per analytic account/period, actual vs budget variance [S8][S21]
│   └─ Budget control on PO (block or warn) [S21]
├─ 14 Period close
│   ├─ Close checklist: revalue FX, post accruals, eliminate IC, lock period [S14]
│   ├─ Period lock dates per company (hard lock for auditors)
│   └─ Year-end closing entry
├─ 15 Reporting
│   ├─ P&L, balance sheet, trial balance, general ledger, aging [S29]
│   ├─ Cash flow
│   ├─ Consolidation (SG + IN + third entity) with elimination [S14]
│   ├─ Monthly P&L pack (A11.9)
│   └─ Tax reports: GST summary, TDS, HSN summary [S5]
├─ 16 Expenses / allowances
│   ├─ Claim types: travel, hotel, meals, conveyance (A10.7)
│   ├─ Receipt photo; receipt mandatory above a threshold (A10.10)
│   ├─ Manager approval, then goes to payroll (A10.7)
│   └─ Field-visit allowance per trip; founder-only top-up (A10.9)
├─ 17 Payroll interface
│   ├─ Payroll inputs out: attendance/overtime summary, allowances, approved claims
│   ├─ Payroll journal in: gross, deductions, employer cost, net payable by company and cost centre
│   └─ Salary payment list for the bank portal (same engine as supplier payment runs)
└─ 18 Audit trail and controls
    ├─ Immutable posted entries; corrections by reversal [S29]
    ├─ Change log with user and time; downloadable [S29]
    ├─ Segregation of duties: preparer is not approver
    └─ 8-year retention of invoices (A11.7)
```

## 2. Main flows

### 2.1 Procure-to-pay (Singapore books)

```mermaid
flowchart LR
  PO[Purchase order, Buying] --> GRN[Goods receipt, Stock]
  GRN --> INV[Supplier invoice in Finance]
  PO --> INV
  INV --> M{3-way match: PO, receipt, invoice}
  M -- ok --> APR[Approved]
  M -- variance --> HOLD[On hold]
  APR --> RUN[Payment run: list per bank account]
  RUN --> FILE[Export list / file]
  FILE --> PORTAL[Paid in bank portal]
  PORTAL --> REC[Bank statement import and reconciliation]
```

Postings (Singapore; supplier invoice in USD, company currency SGD):
1. Goods receipt, if valued at receipt: Dr Stock (or stock in transit), Cr Goods received not invoiced (GRNI). [S12][S13]
2. Supplier invoice approved: Dr GRNI (and price variance if any), Cr Accounts payable (control account). Tax lines per jurisdiction.
3. Debit note / credit-note request from Buying: Dr Accounts payable, Cr Stock or purchase returns (or price variance). It settles against the invoice.
4. Advance to supplier: Dr Supplier advance, Cr Bank; later adjusted against the invoice (Ginesys "document adjustment" [S29]).
5. Payment: Dr Accounts payable at the invoice-date amount, Cr Bank at the payment-date rate, difference to realised FX gain/loss (A1.8). [S11]

### 2.2 Order-to-cash

Online (prepaid): order paid → Dr Payment-gateway clearing, Cr Revenue (net of GST), Cr GST output. Invoice issued as a standard GST invoice (e-invoice depends on the threshold, adviser confirms, A7.10). Gateway settlement (T+n, net of fees): Dr Bank, Dr Gateway fees, Cr Gateway clearing; each settlement is reconciled to orders. Cost: Dr COGS, Cr Stock at dispatch. [S27][S12]

Store: sale on POS → Dr Cash or Card clearing, Cr Revenue, Cr GST. End of day: counted cash vs expected, difference to "Cash over/short"; deposit to bank → Dr Bank, Cr Cash in transit.

Returns: credit note reverses Revenue and GST output. Refund is store credit: Dr Revenue (returns), Cr Store credit liability. Redemption: Dr Store credit liability against the later sale. Points: on sale Dr Points expense (or revenue deferral, per adviser, A13.6), Cr Points liability; on redemption release the liability; at 12 months expire to income (A13.5); a return reverses earned points (A13.7).

### 2.3 ENZI intercompany chain: Factory → Singapore → India

```mermaid
sequenceDiagram
  participant F as Factory
  participant SG as ENZI Singapore
  participant FW as Forwarder
  participant CU as Indian customs
  participant IN as ENZI India
  F->>SG: Supplier invoice (USD) at shipment
  SG->>F: Pays from SG bank (payment run, bank portal)
  SG->>FW: Pays international freight (SG bill)
  Note over SG,IN: Goods move Factory to India. Never in Singapore.
  CU->>IN: Bill of Entry, duty and IGST paid by India
  Note over CU,IN: Goods clear customs = title passes SG to IN
  SG->>IN: Intercompany invoice at transfer price (trigger: BoE cleared)
  IN->>IN: Landed cost = IC invoice + freight (weight) + duty (value) + clearance
  IN->>SG: Pays IC invoice (rate on payment date)
```

Postings (design proposal; advisers decide the tax treatment):
- SG, at title passing (BoE cleared): Dr IC receivable (India), Cr Intercompany revenue (transfer price); Dr COGS-intercompany, Cr Stock in transit (factory cost + SG-paid freight). SG margin = transfer price minus SG landed cost.
- IN, same event: Dr Stock at IC invoice value in INR, Cr IC payable (Singapore). Duty and clearance paid by India: Dr Stock via landed cost (duty by value); Dr Input IGST if recoverable (A5.7); Cr Bank or customs payable.
- Freight paid by Singapore (A5.3), weight-based: either recharged inside the IC invoice or as a separate IC charge (open question 1). India's landed cost per garment = transfer price + recharged freight (by weight) + duty (by value) + clearance.
- Month-end: IC balances SG vs IN must match in the IC reconciliation report; eliminated on consolidation; FX difference to CTA. [S14][S15]
- Fabric sent to the factory (A1.4): stock held at a subcontractor, not a sale. Linked to Buying subcontracting, not an invoice flow.
- The e-way bill applies to domestic movement (India warehouse → store) above 50,000 INR [S23]; the import leg is covered by the Bill of Entry. Adviser confirms.

### 2.4 Landed cost per garment

Per shipment (one or more POs): elements = freight, insurance, duty (BCD, SWS), IGST (only if not recoverable), clearance, other. Allocation: freight by weight, duty by value, others by value unless set (A5.6). Result: unit landed cost per style-size added to stock value, posted as a landed cost journal. This mirrors Odoo's split methods (equal, quantity, current cost, weight, volume) and a default method per cost element [S6]; Odoo's Bill of Entry wizard captures assessable value, custom duty and GST per line [S5].

### 2.5 Expenses to payroll

Claim (receipt photo) → manager check → finance review (receipt-above-threshold rule) → approved lines feed the payroll input for the period → payroll journal posts expense and payable → salary payment list. Overseas receipts convert at the claim-date rate (A10.11).

## 3. Feature matrix

Legend: Y = offered, P = partial / via add-on, - = not offered or not found, † = unverified (general knowledge). ENZI column: Need (phase from section 5), Later, N/A, judged from the answers. Links point to source tags in section 6.

| Feature | Odoo | SAP FI/CO | NetSuite | D365 Finance | Zoho Books | Tally Prime | Xero | Ginesys | ENZI |
|---|---|---|---|---|---|---|---|---|---|
| Multi-company ledgers | Y [S1] | Y company code [S19] | Y OneWorld [S14] | Y † | P † | Y † | P † | Y org units [S29] | Need P1 (A1.1) |
| Intercompany paired documents | Y [S1] | Y † | Y [S15][S16] | Y † | - | - | - | Y inter-party [S29] | Need P1 |
| IC elimination at consolidation | P † | Y † | Y [S14] | Y † | - | P † | - | - | Need P2 |
| Chart of accounts, journals, vouchers | Y [S2] | Y [S18] | Y † | Y † | Y [S26] | Y [S24] | Y † | Y [S29] | Need P1 |
| Auto-posting from operations | Y [S12] | Y [S18] | Y [S16] | Y † | P [S26] | P † | P † | Y [S29] | Need P1 |
| AP invoices, 3-way match | Y [S2] | Y [S18] | Y † | Y † | Y [S26] | Y † | Y [S28] | Y [S29] | Need P1 |
| Debit / credit notes vs invoices | Y [S2] | Y † | Y † | Y † | Y [S26] | Y † | Y [S28] | Y [S29] | Need P1 |
| Advances, document adjustment | Y † | Y † | Y † | Y † | Y † | Y † | Y † | Y [S29] | Need P1 |
| Payment run / batch and bank file | Y [S2] | Y payment program † [S18] | Y file formats [S17] | Y proposals † | P † | P † | Y batch [S28] | Y bank transfers [S29] | Need P1 as list/CSV (A1.10) |
| Bank file formats (SEPA, ABA, NEFT) | Y regional [S2] | Y † | Y many [S17] | Y † | - | P † | P † | - | Later P2 |
| Customer invoices / receipts | Y [S5] | Y [S18] | Y † | Y † | Y [S25] | Y [S22] | Y † | Y [S29] | Need P1 |
| Gateway settlement reconciliation | P † | P † | P † | P † | Y † | - | Y † | P † | Need P1 (A7.1) |
| Statement import + reconciliation rules | Y [S3][S4] | Y † | Y † | Y † | Y † | Y † | Y auto-match [S27] | Y later [S29] | Need P2 |
| Batch ↔ bank-line single-step match | Y [S2] | Y † | Y † | Y † | - | - | Y † | - | Need P2 |
| Store cash end-of-day | P † | P † | P † | Y retail † | - | - | - | Y [S29] | Need P1 (A8.7) |
| Multi-currency, rate feed | Y [S9] | Y † | Y [S14] | Y † | Y † | Y † | Y † | Y † | Need P1 |
| Realised FX at payment | Y [S11] | Y † | Y † | Y † | Y † | Y † | Y † | Y † | Need P1 (A1.8) |
| Unrealised FX revaluation | Y [S9] | Y † | Y [S14] | Y † | Y † | P † | Y † | - | Need P2 |
| Landed cost, split by weight/value | Y [S6] | Y † | Y † | Y † | - | - | - | P † | Need P1 (A5.6) |
| Customs Bill of Entry capture | Y [S5] | Y † | - | Y † | - | - | - | - | Need P1 |
| Perpetual valuation / COGS | Y [S12][S13] | Y [S18] | Y † | Y † | P † | P † | - | Y [S29] | Need P1 |
| GST (HSN, GSTIN, returns data) | Y [S5] | Y † | P † | Y † | Y [S25] | Y [S22] | - | Y later [S29] | Need P1 invoice fields; P2 returns data |
| e-Invoice (IRN, QR) | Y [S5] | Y † | P † | Y † | Y [S25] | Y [S22] | - | Y † | Need P2 (P1 if adviser says mandatory at launch) |
| e-Way bill | Y [S5] | Y † | - | P † | Y † | Y [S23] | - | Y † | Need P2 |
| TDS / TCS | Y [S5] | Y † | - | Y † | Y † | Y [S24] | - | Y later [S29] | Later P3 |
| Fixed assets | Y † | Y [S19] | Y † | Y † | Y † | Y † | P † | - | Later P3 |
| Budgets and variance | Y [S8] | Y CO [S20] | Y † | Y [S21] | P † | Y † | P † | Y later [S29] | Later P3 |
| Analytic accounting / dimensions | Y [S7] | Y cost centres [S19][S20] | Y † | Y † | P † | P † | P † | P † | Need P2 |
| Period close checklist, lock dates | Y † | Y † | Y [S14] | Y † | Y † | Y † | Y † | - | Need P2 |
| Consolidated reports | P † | Y † | Y [S14] | Y † | - | P † | - | - | Need P2 |
| Monthly P&L pack | P † | P † | Y † | Y † | Y † | Y † | Y † | P † | Need P2 (A11.9); P1 = single-company P&L |
| Expenses / allowances | Y † | Y † | Y † | Y † | Y [S26] | - | Y † | - | Need P1 minimal (A10.7) |
| Payroll interface | Y † | Y † | P † | Y † | P † | Y † | P † | - | Need P2 |
| Audit trail, downloadable | Y † | Y † | Y † | Y † | Y [S26] | Y † | P † | Y later [S29] | Need P1 basic; P2 export |
| Report designer / custom documents | P † | Y † | Y † | Y † | P † | P † | P † | Y later [S29] | Later |
| COD reconciliation | Y † | - | - | - | - | - | - | Y † | N/A (A9.10) |

## 4. Screenshot index

14 images in `sources/benchmark/img/finance/`, all from vendor docs or vendor CDN.

| File | Source | Shows | UI pattern worth borrowing |
|---|---|---|---|
| `odoo-user-interface.png` | [S4] | Bank matching list grouped by statement, "Not Matched" filter, row buttons "Set Partner" and "Set Account" | Inline row actions on each unmatched line; grouping by statement; one filter chip for unmatched. Use for gateway settlement and store deposit matching. |
| `odoo-batch-reconciliation.png` | [S2] | Bank line on the left; right pane lists the batch's journal lines; tabs "Match Existing Entries / Batch Payments / Manual Operations"; buttons "Validate", "To Check", "Bank Fees", "Internal Transfers" | Two-pane reconcile with a "To Check" flag instead of blocking. Fits payment run to bank line (P2). |
| `odoo-boe-wizard.png` | [S5] | Create Bill of Entry: reference, BoE number and date, currency with INR rate, lines with assessable value, custom duty, GST, totals | The ENZI India import form: BoE number/date, rate, per-line assessable value, duty, IGST, totals. Clearing it triggers the IC invoice. |
| `odoo-integrating-landed-costs-checkboxes.png` | [S6] | Landed-cost flag and default split method on a product | Cost element master with a default split method (freight = weight, duty = value). |
| `odoo-integrating-landed-costs-landed-cost-product.png` | [S6] | Landed cost product definition | Same: element is master data, not free text. |
| `odoo-integrating-landed-costs-journal-entry.png` | [S6] | Journal entry produced by a landed cost | Show the posting beside each landed cost document so finance can verify. |
| `odoo-foreign-gains-losses.png` | [S9] | Foreign currency gain/loss lines in a journal entry | Show document-currency and company-currency amounts side by side on each line. |
| `odoo-budget.png` | [S8] | Budget with analytic account, period, planned vs achieved | Plan vs actual in one grid per analytic account and period (P3). |
| `odoo-generate-budgets.png` | [S8] | Wizard that generates budget lines | Generate lines from a prior period instead of keying (P3). |
| `odoo-generate-e-invoice.png` | [S5] | "Send" wizard on a posted invoice with E-Invoicing action | One button on the issued invoice submits to IRP; IRN and status appear on the document (P2). |
| `odoo-e-waybill-invoice-report.png` | [S5] | Printed invoice with IRN, ack number/date and QR | Layout block for IRN and QR on the invoice PDF. |
| `odoo-gst-gstr-1-file.png` | [S5] | GSTR-1 filing view | Return-prep view: period, section totals, export (P3). |
| `xero-ai-bank-rec.png` | [S27] | Marketing graphic of automatic bank matching | Concept only: auto-match when confident, suggest otherwise, switch per bank account. |
| `xero-bill-payment.png` | [S28] | Marketing photo of bill payment | Concept only: bills by due date with "pay selected". Little UI detail. |
| `d365-budgeting-components.jpg`, `d365-budgeting-tools.jpg` | [S21] | Budget plan to budget register flow; budgeting tools | Plan document converts to an approved register entry (draft, approve, lock) (P3). |

Not captured: NetSuite, SAP and Zoho screens.

## 5. Recommended ENZI scope

YAGNI: P1 = demo-critical or required by an answer. P2 = needed for the first real month-end. P3 = later.

Position on A1.6 (software not decided): P1 builds a small double-entry ledger inside ENZI (journal entries with source links, per company). Reason: the answers ask for intercompany, landed cost, valuation and store cash that post themselves, and a ledger is needed to show this. Ledger exports balanced vouchers (CSV) so advisers can import into Tally, Zoho or Xero if they choose (P2). Decide with Rajapushpa finance before the P2 build. We do not build tax filing: GST returns and TDS stay with the advisers' tools until P3.

### Roles

| Role | Can do |
|---|---|
| Founder | Everything. Approves payment runs and manual journals above a limit, tops up allowances (A10.9), sees payroll per person (A10.6). |
| Finance | Prepares and posts: invoices, notes, payment runs, landed cost, intercompany, journals, period close, day-close review. Cannot approve own payment run. |
| Auditor | Read-only on ledgers, documents, change log, reports; export and comment. No post, no unlock. |
| Sourcing | Raises POs, DN/CNR; sees match status and due dates for own suppliers. No bank details, no ledger, no payment runs. |
| Store manager | Day-close for own store only. |
| HR | Payroll inputs and journals; with the founder, the only role that sees per-person salary. |

### P1 (demo-critical, answer-required)

1. **Companies, COA, journals, periods.** Screens: Companies (currency, tax IDs), Chart of accounts (tree, type, control flag), Journals, Periods. Period status: open, closed. Seed templates for SG and IN with the accounts used below.
2. **Auto-posting engine.** Every entry carries `source_type`, `source_id`, company, document currency amount, company-currency amount. Screen: Journal entry, read-only for system entries with a link to the source. Status: draft, posted, reversed.
3. **Supplier invoices (Buying link).** Extend today's `supplier-invoice.ts` (supplier ref, dates, lines) with tax lines, charges and a match result [procurement gap audit rows 64, 66]. Statuses: draft → matched or on hold → approved → in payment run → paid; void by reversal. Match = PO line, receipt line, invoice line within the Buying tolerance.
4. **Debit notes and credit-note requests (Buying link).** Buying's `ReturnNote` (types debit-note, credit-note-request, goods-return; statuses raised, acknowledged, settled) gets a ledger effect: on "settled" post Dr AP, Cr Stock/purchase returns; the note shows as an open credit on the supplier. Screen: "Open credits" on the supplier ledger with "apply to invoice" (document adjustment).
5. **Payment run (bank portal list).** Screen: Payment runs. Select approved invoices by due date and bank account, group by supplier and currency, net off open credits and advances. Statuses: draft → approved (founder) → exported (CSV/XLSX: supplier, bank details, amount, reference) → marked paid (user enters bank reference and date) → reconciled. The system never sends money (A1.10). Marking paid posts the payment and realised FX at the payment-date rate (A1.8).
6. **Intercompany SG → IN.** Screen: Intercompany documents. Event: Bill of Entry cleared in India creates a draft IC invoice in SG and the mirror bill in IN (same lines, price from a transfer-price rule table, A1.5). Statuses: draft → issued → matched (both sides posted) → settled. Accounts: IC receivable/payable, IC revenue/COGS. Odoo and NetSuite pair documents this way [S1][S16].
7. **Bill of Entry and landed cost.** Screen: Shipment cost sheet with cost elements (freight SG-paid, duty IN-paid, clearance, insurance), split method per element (freight by weight, duty by value, others by value) and a preview of unit cost per style-size. Status: draft → allocated → posted to stock value. Tax-line flag "capitalise / recoverable" (A5.7 open). Feeds: Stock (weight per SKU, received qty) and Buying (PO prices).
8. **Inventory valuation and COGS.** One costing method (weighted average) per company; perpetual posting at receipt (GRNI) and at dispatch/sale (COGS). Report: stock valuation with a "stock vs GL" difference line.
9. **Store end-of-day cash.** Screen: Day close per store and date. Fields: expected cash (from POS), counted cash by denomination, difference with reason, deposit slip reference. Statuses: open → counted → submitted → reviewed by finance → posted. Posts over/short and cash in transit (A8.7).
10. **Customer invoices and credit notes (India).** Standard GST invoice and store receipt numbering with HSN and tax split (A7.10, A8.6); immutable once issued; credit note on return. e-Invoice IRN/QR submission is P2 unless the adviser says it is mandatory at launch [S5][S22].
11. **Store credit and points liability.** Screen: Liabilities with two ledgers (issued, used, expired, reversed). Postings per 2.2. Selling issues credit and points; finance sees balances and ageing by expiry month (A13.5).
12. **Gateway settlements.** Screen: Settlements. Import the provider's settlement CSV, match to orders, record fees, post to bank clearing. Status: imported → matched → posted. Provider not chosen (A7.2), so keep the format generic.
13. **P1 reports.** Trial balance, ledger by account, P&L and balance sheet per company, AP aging, IC reconciliation, GRNI, stock vs GL.
14. **Audit trail.** Change log on all finance documents (who, when, before/after); auditor read-only role; posted entries cannot be edited, only reversed.

### P2

- Bank statement import with reconciliation rules; match payment run to a bank line in one step [S2][S3].
- Unrealised FX revaluation at period end; FX difference to CTA on IC [S9][S14].
- Period close checklist (FX, accruals, IC match, lock date) and per-company lock [S14].
- Consolidated P&L and balance sheet with IC elimination; scheduled Monthly P&L pack (A11.9) [S14].
- Analytic dimensions: store, channel, season, brand for P&L by store and channel [S7].
- e-Invoice submit (IRN, QR), e-way bill for domestic transfers, GST data export (HSN summary, GSTR-1 sheet) [S5][S22][S23].
- Expense claims (receipt photo, manager check) flowing into payroll inputs; payroll journal import; salary payment list via the same engine as 5 (A10.7).
- Bank file formats once the banks are known [S17]; voucher export for Tally/Zoho/Xero.

### P3

- TDS/TCS, GST return filing, Singapore GST return.
- Fixed assets (store fit-out) with depreciation.
- Budgets with variance and budget control on POs [S8][S21].
- Report designer, cash-flow statement, recurring entries.

### Links to other modules

| Module | Into Finance | Out of Finance |
|---|---|---|
| Buying | PO, receipt-to-invoice match, DN/CNR, supplier master with bank details and payment terms | Payment status and due dates on PO and supplier pages; open credits |
| Stock | Receipts (qty, weight), dispatches, adjustments, transfers; shipment/BoE data | Valuation; unit landed cost per style-size |
| Selling / POS | Sales, returns, store credit and points events, expected cash, settlements | Day-close result, invoice numbers, receivable status |
| Payroll / HR | Payroll journal | Approved expense claims and allowances |

### Open questions for advisers

1. Transfer-price method, and whether SG freight is recharged inside the IC invoice or as a separate line (A1.5, A5.3).
2. Which import taxes are recoverable (IGST credit); is duty capitalised (A5.7).
3. Invoice date and place of supply for the IC sale when title passes at customs (A1.3).
4. Revaluation of open foreign-currency payables at period end in addition to the payment-date rate (A1.8).
5. Points: revenue deferral vs marketing expense; GST on store credit (A13.6, A9.6).
6. Is e-invoicing mandatory for ENZI India at launch (turnover threshold) (A7.10).
7. Third entity: country, currency, tax regime (A1.1).

## 6. Sources

Local copies are in `sources/benchmark/raw/fin/<file>.md` (URL on the first line).

[S1]: https://www.odoo.com/documentation/17.0/zh_CN/applications/general/companies/multi_company.html "Odoo inter-company rules (search snippet only), raw/fin/odoo-intercompany.md"
[S2]: https://www.odoo.com/documentation/17.0/de/applications/finance/accounting/payments/batch.html "Odoo batch payments, raw/fin/odoo-batch-0.md"
[S3]: https://www.odoo.com/documentation/20.0/applications/finance/accounting/bank/reconciliation_models.html "raw/fin/odoo-bankrec-0.md"
[S4]: https://www.odoo.com/documentation/20.0/applications/finance/accounting/bank/reconciliation.html "raw/fin/odoo-bankrec-1.md"
[S5]: https://www.odoo.com/documentation/20.0/applications/finance/fiscal_localizations/india.html "raw/fin/odoo-india-0.md"
[S6]: https://www.odoo.com/documentation/20.0/applications/inventory_and_mrp/inventory/inventory_valuation/landed_costs.html "raw/fin/odoo-landed-0.md"
[S7]: https://www.odoo.com/documentation/20.0/applications/finance/accounting/reporting/analytic_accounting.html "raw/fin/odoo-budget-0.md"
[S8]: https://www.odoo.com/documentation/20.0/applications/finance/accounting/reporting/budget.html "raw/fin/odoo-budget-1.md"
[S9]: https://www.odoo.com/documentation/20.0/applications/finance/accounting/bank/foreign_currency.html "raw/fin/odoo-fx-0.md"
[S10]: https://www.odoo.com/documentation/saas-18.1/applications/finance/accounting/get_started/multi_currency.html "raw/fin/odoo-fx-1.md"
[S11]: https://www.odoo.com/forum/help-1/how-does-odoo-handle-exchange-rate-differences-on-multi-currency-vendor-bill-payments-322532 "raw/fin/odoo-fx-4.md"
[S12]: https://www.odoo.com/documentation/20.0/applications/finance/accounting/get_started/inventory_valuation.html "raw/fin/odoo-val-0.md"
[S13]: https://www.odoo.com/documentation/18.0/applications/inventory_and_mrp/inventory/product_management/inventory_valuation/inventory_valuation_config.html "raw/fin/odoo-val-1.md"
[S14]: https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_N1498385.html "NetSuite elimination, raw/fin/ns-ic-0.md"
[S15]: https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_N1486393.html "raw/fin/ns-ic-1.md"
[S16]: https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/bridgehead_N1501665.html "raw/fin/ns-ic-3.md"
[S17]: https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/article_0810121938.html "raw/fin/ns-pay-3.md"
[S18]: https://learning.sap.com/courses/executing-basic-erp-processes-with-sap-s-4hana/outlining-financial-and-management-accounting "raw/fin/sap-2.md"
[S19]: https://academictutorials.com/articles/sap-s4hana-finance-fico "third-party summary, raw/fin/sap-3.md"
[S20]: https://learning.sap.com/courses/outlining-cost-management-and-profitability-analysis/describing-the-architecture-of-management-accounting_b5586eba-adf6-43dd-9555-c7542b93c1d9 "raw/fin/sap-4.md"
[S21]: https://learn.microsoft.com/en-us/dynamics365/finance/budgeting/budgeting-overview "raw/fin/d365-bud.md"
[S22]: https://tallysolutions.com/tally/e-invoicing-software/ "raw/fin/tally-einv.md"
[S23]: https://tallysolutions.com/gst/e-way-bill/ "raw/fin/tally-eway.md"
[S24]: https://tallysolutions.com/tally/ "raw/fin/tally-home.md"
[S25]: https://www.zoho.com/in/books/e-invoicing/ "raw/fin/zoho-einv.md"
[S26]: https://www.zoho.com/in/books/ "raw/fin/zoho-home.md"
[S27]: https://www.xero.com/us/accounting-software/reconcile-bank-transactions/ "raw/fin/xero-rec.md"
[S28]: https://www.xero.com/us/accounting-software/pay-bills/ "raw/fin/xero-bills.md"
[S29]: ../../sources/ginesys/features.md "Ginesys finance section 6 (local)"
[S30]: ../../sources/pdf/selvedge-onboarding.md "Selvedge onboarding pages 4, 6, 9 (local)"

Internal: [procurement gap audit](../procurement-gap-audit.md); `sources/discovery-answers.md`.

### Not reached
- Dynamics 365: only the budgeting page was readable; intercompany, bank reconciliation, payment proposals, fixed assets and India localisation pages returned 404 on guessed URLs. D365 cells are mostly †.
- SAP: only training and third-party summaries; no SAP Help Portal pages (payment program, asset accounting, intercompany).
- Zoho Books: marketing pages only; help-centre pages (GST, e-way bill, TDS) returned 404 or 403.
- Xero: marketing pages only; no help-centre pages. Tally Prime: marketing pages; bank reconciliation page 404.
- NetSuite: no screenshots; bank reconciliation help not read. Odoo intercompany: only a search snippet (Chinese-language 17.0 page).
- `agent-reach web` became rate-limited (about an hour) after about 20 searches; the remaining vendor pages were fetched with plain `curl` from public vendor sites.
