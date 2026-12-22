# Epic E20: TDS on purchases and job work

Status: inception done (2026-12-22). **Founder approval pending; no build before it.** Planner: lean-planner (Opus). Track B (Buying), seventh epic. ADRs **ADR-187 to ADR-189**, the last three in track B's range 160-189; E20 needs no more. Initiative row `docs/bmad/initiative-back-office.md:75` (M, depends on E8 and E10, both done).

Q9 is open (`:105`, `:304`, gap matrix F-Q9 `docs/benchmark/census/ginesys/gap-matrix.md:304`). The adviser has not named the TDS sections (194Q, 194C, 194J) or their new numbers under the Income-tax Act 2025. So the sections, rates and thresholds are labelled demo defaults (§2.5, §8).

**9 stories, 17 points.** That is above the initiative's M for one reason. ADR-079 (`architecture-record-document.md:745`) moved "paying jobber bills in payment runs, with TDS 194C" into E20, and today jobber bills cannot be paid in a run (`grep jobber apps/web/src/modules/money/payment-runs` returns 0). Without E20.7, the jobber half of the scope cannot work.

ADR-075 is binding. This epic adds:
- one new list: TDS payable by quarter (`/money/tds`);
- one new field on the supplier form: TDS section (Indian suppliers only);
- a TDS figure on the invoice detail, the jobber bills page, Payables › Payments due, the make-run dialog and the run detail;
- jobber bills in payment runs.

The only domain rules are the ones that protect tax and money correctness:
- the section's rate, the no-PAN rate and the thresholds;
- TDS is fixed once, at the document's approval, and never recomputed;
- what we owe the supplier is gross less TDS, everywhere in payables;
- TDS posts to its own liability account in the India book, through the posting runner.

E20 adds **no new store and no new posting source**. TDS is a small frozen record on the invoice or jobber bill, and the existing `supplier-invoice` and `jobber-bill` runner sources post it.

Line numbers are from `track-b-e20` at `43aaa8bf`. Developers re-map lines by symbol name before each brief.

## Cross-track files (main's OK needed)
| File | Owner | E20 change | Story |
|---|---|---|---|
| `packages/domain/src/finance/books.ts:59-99` (`STARTER_CHART`) | finance domain (main / track F) | Append `a("2170", "TDS payable", "liability", "tax")`. This follows the E18.2 precedent for 1330, and ADR-062 (`:434`) already says "Later system accounts (E19 WIP, E20 TDS) are appended to STARTER_CHART". Chart count pins go from 39 to 40. | E20.2 |
| `apps/web/src/data/seed/money/accounts.json` (next to `acc-1330` at `:75`) | money seed | Add `acc-2170`. Web chart count pins go from 47 to 48. | E20.2 |
| `packages/domain/src/masters.ts:134-163` (`SupplierSchema`) | shared masters (E10 precedent: `msme` at `:154`) | Additive: optional `tdsSection: z.enum(TDS_SECTION_CODES)`. `suppliers` stays v2. | E20.3 |
| `packages/domain/src/finance/post-buying.ts:132-149, 183-204, 212-246` | finance domain (main / track F) | Additive. When `tds.amount > 0`, the IN draft gets `Cr 2170 tds` and `Cr 2500 total − tds`, and the SG draft carries `owed` on `total − tds`. Without `tds`, the output is the same byte for byte. | E20.5 |
| `packages/domain/src/finance/payables.ts:12-22` (`PayableInvoice`) | finance domain, payables (shared with F) | Additive: optional `grossMinor` and `tdsMinor`, for display only. `totalMinor` now means what we owe: gross less TDS. | E20.6 |
| `apps/web/src/modules/money/payment-runs/{data.ts:64-83,203-255, make-dialog.tsx:37,96, detail.tsx:151-152, list.tsx:44-50}` | the payables part of Money (track B's licence covers only E13 and E14; `track-B-buying.md:6`) | Additive. TDS in `toPayableInvoice`. New `toPayableJobberBill` and `usePayableInvoices`. `markPaidNow` pays jobber bills. TDS shown in the dialog and the detail. | E20.6, E20.7 |
| `apps/web/src/modules/money/payables/page.tsx:34,50-54` | same | Payments due uses `usePayableInvoices` (jobber bills included) and shows "gross less TDS = net". A header link "TDS payable" goes to `/money/tds`. | E20.7, E20.8 |
| `apps/web/src/modules/money/tds/*` (new) + route `app/(console)/money/tds/page.tsx` (new) | new folder in Money | The quarterly list. Fallback if main says no: `/buying/tds` under `modules/buying/tds/`. | E20.8 |

Imported read-only:
- `sales/invoice.ts:10-14` `financialYear`.
- `finance/payment-run.ts`. `makeRun` is **not edited**: it nets `totalMinor`, which is now the net figure. The advance room (`:140-147`) uses it too.
- `finance/vendor-credit.ts:44-66`. Not edited: `left = invoice.totalMinor − applied` is now net, so a full settlement of a TDS invoice posts no false FX difference.
- `shell/links.ts` (existing invoice hrefs), `access.ts`, `@enzi/domain/dates`.

Checked and not touched:
- `money/posting.ts`. The `supplier-invoice` loop (`:201-207`) and the `jobber-bill` loop (`:241-243`) already pass the whole document, `tds` included, to `post-buying.ts`. There is no new source and no new `sourceHref`. ADR-183 holds.
- `shell/nav.ts`: the list is reached from the Payables header.
- `production/*` and the receipt screens.

## 0. Inputs and what they say
| Source | Finding |
|---|---|
| Gap matrix B9 `:97`, X5 `:169`, epic row `:258` | "TDS Applicable on PI" (Ginesys V1 3.13). "TDS section per supplier, deducted in the payment run, quarterly list." Must-have 5. Today `grep tds` = 0. |
| Ginesys notes `docs/benchmark/census/ginesys/notes-video1.md:121,135` | The Purchase Invoice list has a TDS column. TDS is part of the purchase invoice, not a separate document. |
| Research `ginesys/research-procurement.md:146-147,184-186` | 194Q: 0.1 % on goods over ₹50 lakh per seller per FY, only when the buyer's turnover is over ₹10 cr; 5 % without a PAN. 194C applies to job work. 194J applies to professional and technical fees. Automate it: section on the supplier, the run deducts, net shown, a quarterly list. |
| ENZI-ERP-V1 `enzi-erp-v1-review-2.md:34` | "E20 TDS: only in E2 payroll context; nothing for purchases." **No V1 logic to reuse.** |
| Bigcapital `bigcapital/purchases.md`, `gap-check.md` | No TDS or withholding (grep 0). Nothing to study. |
| Finance census `finance.md:63,182,282`; `finance-topup.md:182` | ERPNext's "Tax Withholding Category" is per supplier, with thresholds (the same idea as here). An earlier phase note said "Out of demo; one placeholder switch, off"; E20 replaces that with labelled defaults. |
| ADR-058 add. 1 (`architecture-record-document.md:327-331`), `payment-run.ts:12` | **Singapore pays every supplier.** 2000 and runs live only in SG. An IN invoice posts IN Dr 2100… / Cr 2500, and SG Dr 1250 / Cr 2000. |
| ADR-079 (`:739-745`) | Jobber bills post IN Dr 1330 / 1400 / Cr 2500 and SG Dr 1250 / Cr 2000. Paying them in runs, with 194C, is E20's job. |
| ADR-183 (`:983-986`) | New money events post only through the runner. E20 posts no new event: TDS rides on the existing invoice and bill journals. |
| Chart `books.ts:59-99` | No TDS account yet. 2160 Customs duty payable (liability/tax) is the nearest pattern, and 2170 is free. |
| Seed suppliers `seed/suppliers.json` | Indian suppliers with a PAN: Shree (mill), Kavya (factory and jobber, `loc-kavya`), Metro (trims), PackCraft (packaging), Threadline (embroidery jobber). All PANs are companies (4th letter C). |
| Seed invoices `seed/buying/invoices.json` | INV-000007 is the worked example: Kavya, PO-IN-000206 (co-in, INR, 600 × ₹420 at 5 % GST), status `matched`. Shree has INV-000002 (paid, ₹2,74,500 ex-GST), INV-000005 (approved, ₹4,62,000) and INV-000001 (difference, ₹3,74,400), far under ₹50 lakh in total. |
| E13 (`e13-payables-controls.md:163-176`) | Payables nets credits through `totalMinor`. `markPaidNow` books `apBooked` per source. A full credit settlement compares against `totalMinor`. |

**The paying-book problem, plainly.**
- Indian TDS is deducted by whoever credits or pays an Indian resident, and that party needs an Indian TAN.
- ENZI Singapore pays every supplier (ADR-058 add. 1), but ENZI India is the company that buys: the PO, the GRNI and the expense sit in the IN book.
- If Singapore "deducted", it would have no TAN and no Indian liability account to put it in.

So the design is:
- **ENZI India is the deductor.** TDS is fixed when the IN document is approved, which is the "date of credit". That is earlier than any payment, and the law says "credit or payment, whichever is earlier".
- It posts in the IN book: Cr 2170 TDS payable, and Cr 2500 IC payable for only the rest.
- SG's 1250 / 2000 then carry the **net**, and the SG payment run pays only the net.

The run still "deducts and shows net", as the scope asks; the deduction is made on the India side. A document of the SG company carries no TDS, even when the supplier is Indian. This is founder question **FQ2**, with that default.

**Rulings (planner; main to confirm):**
- **(a)** TDS is a frozen record on the document (`SupplierInvoice.tds`, `JobberBill.tds`), made at approval and never recomputed. There is no new store, and `invoices` v1 and `jobber-bills` v1 keep their versions (the field is optional).
- **(b)** `PayableInvoice.totalMinor` = gross − TDS, which is what we owe. `makeRun`, advances, credits, ageing and full settlement need no change.
- **(c)** No new runner source. `post-buying.ts` reads `tds` from the document it already gets.
- **(d)** Jobber bills enter payment runs as `PayableInvoice`s (`poId: ""`, so no advance matches them). `JobberBill.status` gains `"paid"`.
- **(e)** No new permission. The approver (`invoice.decide`) fixes TDS, and anyone who can see Money sees the list.

**Build rulings (main, 2026-12-22; override the text below where they differ):**
- B1 (E20.4): `JobberBill` gets no "paid" status. Paid = optional `paidIn` (run number), set by `payJobberBill`, which keeps the status "approved". A "paid" status would drop paid bills out of `posting.ts` and `production/wip.ts`, which only take approved bills.
- B2 (E20.4): an "earlier" document for the FY totals is approved or paid, or already carries a frozen `tds` (a held invoice stays counted).
- B3 (E20.4): the invoice detail shows the label "TDS" with the page's `formatMoney` value ("₹5,040"), plus the note.
- B5 (E20.5): TDS never exceeds the document: `amount = min(amount, base)`; when capped the note ends " Capped at this bill's value; ₹{short} not deducted." (no carry-forward). When `total − tds` is 0, the IN journal has no Cr 2500 line and there is no SG 1250/2000 pair; such a payable (`totalMinor` 0) is left out of `paymentsDue` (E20.6) and stays approved.
- B4 (E20.1): the 194C one-bill sentence applies whenever the bill alone is over ₹30,000 and nothing is caught up. The no-PAN prefix only when amount > 0. "1 earlier bill" singular.

## 1. Current code
| What | Where |
|---|---|
| Supplier master | `packages/domain/src/masters.ts:134-163`; form `buying/suppliers/supplier-form.tsx:61,68-72,90,218-220` (the MSME select is the pattern); detail `supplier-detail.tsx:337` |
| Supplier invoice | `procurement/supplier-invoice.ts:23-43` (schema, `InvoicePatch`), `:231` `transitionInvoice`; approve click `buying/invoices/invoice-detail.tsx:106` (`decide`) |
| Service bills (E14) | `procurement/service-bill.ts:45` makes a hidden service PO and a normal supplier invoice, so 194J flows through the same path |
| Jobber bill | `procurement/jobber-bill.ts:35-48` (schema), `:127-132` (approve); web `buying/jobber-bills/data.ts:59-67` `approveBill`; page `jobber-bills-page.tsx` |
| Posting | `post-buying.ts:104` `postSupplierInvoice` (service path `:132-149`, goods path `:183-204`), `:212-246` `postJobberBill`; runner loops `money/posting.ts:201-207, 241-243` |
| Payables | `finance/payables.ts:12-22`; `payment-runs/data.ts:64-83` `toPayableInvoice`, `:193-197` `apBooked`, `:203-255` `markPaidNow`; `list.tsx:44-50`; `payables/page.tsx:34,50-54`; `make-dialog.tsx:37,96`; `detail.tsx:151-152` |
| Payment run | `finance/payment-run.ts:92-176` `makeRun` (read only) |
| Credits | `finance/vendor-credit.ts:44-66` (read only) |
| FY | `sales/invoice.ts:10-14` `financialYear("2026-11-28") = "2627"` |
| Dates | `@enzi/domain/dates` `localToday`; never `toISOString().slice(0,10)` |
| Page kit | `packages/ui/CATALOG.md:374-412`: `ListScreen`, `SelectFilter`, `RecordGate`/`gateFor`, `useZodForm`, `FormScreen` in `apps/web/src/shell`; ADR-210/211/212 |

## 2. Epic spec

### 2.1 Rules
**R1 Sections (demo defaults, FQ1).** `TDS_SECTION_CODES = ["194C", "194J-technical", "194J-professional", "194Q"]`. `TDS_SECTIONS` is a table keyed by code with `label`, `pct`, `noPanPct` and thresholds:

| Code | Label | Rate | Threshold | Catch-up |
|---|---|---|---|---|
| 194C | "194C Job work and contracts" | 1 % if the PAN's 4th letter is P or H, else 2 % | one document over ₹30,000, or FY total over ₹1,00,000 | yes |
| 194J-technical | "194J Technical services" | 2 % | FY total over ₹50,000 | yes |
| 194J-professional | "194J Professional fees" | 10 % | FY total over ₹50,000 | yes |
| 194Q | "194Q Purchase of goods" | 0.1 % | only the part of the FY total over ₹50,00,000 | no |

No PAN: 20 % (194Q: 5 %). The labels are data, so renaming them under the 2025 Act is a one-row change.

**R2 Who and what.** `tdsFor({ supplier, companyId, doc, earlier, today })` returns `undefined`, and nothing is stored, unless all three hold: `companyId === "co-in"`, `supplier.country === "India"`, and `supplier.tdsSection` is set. Otherwise it returns a `Tds` record (amount 0 included).
- Base = the value **without GST**: Σ qty × rate for an invoice, or `billTotals(bill).net` for a jobber bill, in rupees.
- `earlier` = the same supplier's approved or paid co-in documents in the same `financialYear` as `doc.date`, from both stores, not counting `doc`.

**R3 Amount.**
- FY total after = Σ earlier bases + base.
- 194C and 194J: if the FY total after is over the yearly threshold, the taxed base = base + the bases of the earlier documents that are "undeducted". A document is undeducted when it has no `tds` or `tds.amount === 0`, and no other document's `tds.caughtUp` names it. Otherwise (194C only), if base > ₹30,000, the taxed base = base. Otherwise it is 0.
- 194Q: the taxed base = `min(base, max(0, FY total after − 5,000,000))`.
- amount = `Math.round(taxedBase × pct / 100)`, in whole rupees (FQ7).
- The record is `{ section, pct, base, taxedBase, amount, caughtUp: string[], deductedOn, note }`. `deductedOn` is the approval date (`today`), which is the date of credit (D3).

**R4 Note sentences (exact; amounts with `toLocaleString("en-IN")`, prefix ₹).**
- 194C, one bill: **"194C at 2 %: ₹2,52,000 is over ₹30,000 in one bill."**
- Yearly threshold crossed: **"{label code} at {pct} %: {supplier} has ₹{fy} this year, over ₹{limit}; {k} earlier bills taken in."** The part "; {k} earlier bills taken in" is only there when k > 0.
- Under (194C): **"194C: ₹{base} in one bill and ₹{fy} this year are under ₹30,000 and ₹1,00,000; nothing deducted."**
- Under (194J): **"194J: ₹{fy} this year is under ₹50,000; nothing deducted."**
- 194Q taxed: **"194Q at 0.1 %: {supplier} has ₹{fy} this year; the ₹{taxed} over ₹50,00,000 is taxed."**
- 194Q under: **"194Q: ₹{fy} bought from {supplier} this year, under ₹50,00,000; nothing deducted."**
- No PAN (prefix): **"No PAN for {supplier}, so {code} is deducted at {pct} %. "**

**R5 Frozen at approval.** Approving an invoice (`invoice-detail.tsx:106`) or a jobber bill (`approveBill`) awaits `tdsAtApproval(kind, id)` and puts `tds` into the same patch. A document that already has `tds` keeps it, so a release from hold does not recompute. Changing the supplier's section later affects only later documents.

**R6 Posting (through the runner; no new source).** With `tds.amount > 0`, an IN document posts:
- IN: `… Cr 2500 (total − tds)` and `Cr 2170 tds`;
- SG: `Dr 1250 / Cr 2000` on `total − tds` (INR fx kept).

The journal date stays the document's journal date, as today.

Worked example, **INV-000007** (Kavya, 194C, approved 2026-12-22, invoice date 2026-11-28):
- base 600 × 420 = ₹2,52,000; GST ₹12,600; gross ₹2,64,600;
- TDS 2 % = **₹5,040**;
- IN: Dr 2100 (as today), Dr 1400 12,600 / Cr 2500 **2,59,560** / Cr 2170 **5,040**;
- SG: Dr 1250 / Cr 2000 on ₹2,59,560.

Jobber bills post the same way, with Dr 1330. Without `tds`, the journals are unchanged byte for byte. Source keys are unchanged, so re-runs stay idempotent.

**R7 Payables and runs.**
- `toPayableInvoice` and `toPayableJobberBill` return `grossMinor`, `tdsMinor` and `totalMinor = gross − tds`.
- Payments due, the make-run dialog and the run detail show **"₹2,64,600.00 less TDS ₹5,040.00 = ₹2,59,560.00"**. The detail has a "TDS" column: Σ `tdsMinor` of the item's documents.
- The bank list pays `amountMinor` (net), as today.
- `markPaidNow` books `apBooked(journals, "supplier-invoice" | "jobber-bill", id)`, which is already net, so the TDS makes no FX line.

**R8 Jobber bills in runs.**
- `toPayableJobberBill(bill, supplier)` gives `{ id, number, supplierId, poId: "", dueDate, status, currency: "INR", … }`. `dueDate` = the bill date plus the supplier's terms, capped at 45 days for an MSME. Reuse E10's MSME due-date helper (re-map it by symbol from the `buying/invoices` msme-due code); do not write a new one.
- `usePayableInvoices()` returns invoices and bills together, and `list.tsx` and `payables/page.tsx` use it.
- `markPaidNow` finds an id among invoices or bills. A bill with no SG journal is refused: **"Post the jobber bill first (Money › Overview → Post new events): {number} has no payable in the books."**
- A paid bill gets `status: "paid"` and the history line **"Paid in {run}."**

**R9 The quarterly list** `/money/tds`.
- Without Money access, the screen shows AccessDenied.
- It is a `ListScreen`: eyebrow "Money", title "TDS payable", subtitle "ENZI India deducts; Singapore pays the net (demo default, ENZI to confirm)."
- A `SelectFilter` "Quarter" offers the quarters that have rows, plus the current one, labelled like "Q3 2026-27 (Oct–Dec)". The default is `quarterOf(localToday())`.
- Rows: documents with `tds.amount > 0` whose **`tds.deductedOn`** falls in the quarter.
  - Columns: Deducted on · Document (link) · Deductee · PAN · Section · Rate · Taxed base · TDS · Posted (Yes/No, from the IN journal) · Deposit by.
  - Newest first.
- Caption: **"{n} deductions · ₹{total} TDS"**.
- `depositDue(deductedOn)` = the 7th of the next month, but **30 April** for March.
- Empty state: "No TDS deducted in {quarter}." / "TDS is worked out when an invoice or jobber bill of an Indian supplier with a TDS section is approved."

### 2.2 Constraints
- No new store and no document seed. Schema changes are optional fields only: `suppliers` v2, `invoices` v1 and `jobber-bills` v1 are unchanged.
- Domain code is pure and takes `today`. UI comes only from `@enzi/ui` and the page kit. No new dependency.
- `posting.ts` is not edited. Developers never edit `*.edge.test.*`.

### 2.3 Done when
- Finance sets "194C Job work and contracts" on Kavya and approves INV-000007, and the invoice shows TDS ₹5,040.
- Post new events puts ₹5,040 on 2170 in the IN book.
- An INR payment run shows ₹2,64,600 less TDS ₹5,040 = ₹2,59,560 and pays that net.
- An approved jobber bill can be paid in a run, net of 194C.
- `/money/tds` Q3 2026-27 lists the deduction with "Deposit by 07 Jan 2027".
- One e2e passes, and the epic gate is green.

### 2.4 Out of scope (YAGNI)
- Depositing TDS (challan, Dr 2170 / Cr bank).
- 26Q files, Form 16A certificates, and the TRACES or OLTAS APIs.
- Lower-deduction certificates (s.197).
- TCS.
- TDS on SG-company documents.
- Recomputing after approval, and per-document section overrides.
- TDS on advances (an advance paid before the invoice is an earlier "payment"; FQ3).
- Interest for late deduction.

### 2.5 Demo defaults (labelled "demo default, ENZI to confirm")
- D1: the sections, rates and thresholds in R1, with today's familiar labels (FQ1).
- D2: ENZI India deducts and SG pays the net (FQ2).
- D3: TDS is fixed at approval, the date of credit (FQ3).
- D4: 194Q applies, because ENZI India is assumed to be over ₹10 cr turnover (FQ4).
- D5: one section per supplier. Seeds: Kavya 194C, Threadline 194C, Shree 194Q, Metro 194Q, PackCraft 194Q (FQ5).
- D6: the base excludes GST (FQ6).
- D7: TDS is rounded to the nearest rupee (FQ7).
- D8: catch-up when a yearly threshold is crossed (FQ9).

## 3. Data
### 3.1 Domain `packages/domain/src/finance/tds.ts` (new)
- `TDS_SECTION_CODES`, `TDS_SECTIONS`.
- `TdsSchema`: `section`, `pct`, `base`, `taxedBase`, `amount`, `caughtUp: string[]`, `deductedOn`, `note`.
- `tdsFor`.
- `quarterOf(date)` → `{ fy: "2627", q: 3, label: "Q3 2026-27 (Oct–Dec)" }`.
- `depositDue(date)`.

### 3.2 Schema additions (optional fields; no version bump)
- `SupplierSchema.tdsSection?` (`masters.ts`, importing the codes from `finance/tds`).
- `SupplierInvoiceSchema.tds?`, and `InvoicePatch` gains `"tds"`.
- `JobberBillSchema.tds?`. `status` gains `"paid"`, with an `approved → paid` patch that only `markPaidNow` uses.
- `PayableInvoice.grossMinor?` and `tdsMinor?`.

### 3.3 localStorage
- No new key.
- Seed `suppliers.json`: `tdsSection` on the five Indian suppliers (D5).
- No document seed changes, so no posting or count pins move except the chart (39 → 40, 47 → 48).

### 3.4 Web
- `apps/web/src/modules/buying/tds.ts` (new): `tdsAtApproval(kind, id)` loads the supplier, the PO (for the company) and the invoices and jobber bills, then calls `tdsFor` with `localToday()`.
- `payment-runs/data.ts`: `toPayableJobberBill`, `usePayableInvoices`.
- `money/tds/data.ts` (new): `useTdsRows(quarter)`.

### 3.5 Migration
None. Documents approved before E20 carry no `tds`. They count toward the yearly totals, and 194C/194J catch-up can take them in (D8).

## 4. Screens
- **Supplier form:** a "TDS section" `Select` under MSME, shown only for India. Options: "None" plus the four labels. The detail reads "TDS section: 194C Job work and contracts · 2 %", or "Not set".
- **Invoice detail:** after approval, a "TDS" row with the amount and the note.
- **Jobber bills page:** a "TDS" column and the "Paid" status.
- **Payables › Payments due**, the make-run dialog and the run detail: as in R7. The Payables header gets a link "TDS payable".
- **`/money/tds`:** as in R9.

## 5. ADRs (appended as Proposed)
- **ADR-187** ENZI India deducts TDS when it approves an Indian supplier's or jobber's document. The TDS posts to 2170 TDS payable in the IN book through the existing runner sources, and Singapore pays only the net. Q9 demo default. Refines ADR-058 add. 1 and closes the TDS part of ADR-079.
- **ADR-188** TDS is a frozen record on the invoice or jobber bill. Sections, rates, no-PAN rates, thresholds and catch-up are demo data in `finance/tds.ts`. Payables treat gross − TDS as owed. No new store; the quarterly list is derived.
- **ADR-189** Jobber bills are paid in payment runs like supplier invoices (`poId` empty, so no advances). `JobberBill.status` gains `paid`.

## 6. Stories
In the Verify lines:
- "+ std" = `pnpm --filter web lint && NODE_OPTIONS=--max-old-space-size=6144 pnpm turbo run typecheck --concurrency=1`.
- "+ dstd" = `pnpm --filter @enzi/domain lint && pnpm --filter @enzi/domain typecheck`.

Thin routes and the developer's own `*.test.*` files don't count toward the 5-file limit. Domain tests pin `today = "2026-12-22"`. Web tests use `vi.setSystemTime(new Date("2026-12-22T10:00:00+05:30"))` with `shouldAdvanceTime`.

### E20.1 Domain TDS rules (M) — Dev A
- **Files:** `packages/domain/src/finance/tds.ts` (new); own test `tds.test.ts`.
- **AC:**
  1. `tdsFor` returns `undefined` for a co-sg document, a non-Indian supplier, and a supplier with no section.
  2. The INV-000007 shape (Kavya, a company PAN, base 2,52,000, nothing earlier) gives pct 2, amount 5,040, `deductedOn` = today, and the exact R4 one-bill note. An individual PAN (4th letter P) gives 1 %.
  3. 194C: ₹30,000.00 in one bill with an FY total of ₹30,000 gives 0. ₹30,001 gives 600.
  4. 194C catch-up:
     - Earlier bills: ₹40,000 (taxed), plus ₹25,000 and ₹20,000 (undeducted). A new ₹20,000 bill makes the FY total ₹1,05,000, over ₹1,00,000: the taxed base is 65,000 and `caughtUp` holds the two ids.
     - A third call, with those ids already caught up, does not take them again.
     - Bills from the previous FY are ignored (`2026-03-31` vs `2026-04-01`).
  5. 194Q: an FY total of ₹49,00,000, then ₹2,00,000, gives a taxed base of 1,00,000 and an amount of 100. Under the threshold, the amount is 0 with the R4 sentence.
  6. No PAN: 194C at 20 % and 194Q at 5 %, with the prefix sentence. 194J-professional is 10 % once the year is over ₹50,000.
  7. `quarterOf("2026-12-22")` gives Q3 2026-27 (Oct–Dec). `depositDue("2026-12-22") = "2027-01-07"` and `depositDue("2027-03-15") = "2027-04-30"`. `TdsSchema` parses a built record.
- **Verify:** `cd packages/domain && nice -n 19 npx vitest run src/finance/tds --maxWorkers=1` + dstd.
- **Deps:** none. **First tool:** lines given (`sales/invoice.ts:10-14`).

### E20.2 TDS payable account 2170 (S) — Dev B
- **Files:** **shared** `packages/domain/src/finance/books.ts:59-99`; **shared** `apps/web/src/data/seed/money/accounts.json`; own test `books-2170.test.ts`.
- **AC:**
  1. `account("2170")` is "TDS payable": liability, tax, credit-normal.
  2. Both books list it on the chart page, and the seeded chart has 48 accounts.
  3. The count pins move 39 → 40 and 47 → 48 (spec-change list §7). Nothing else changes.
- **Verify:** `cd packages/domain && nice -n 19 npx vitest run src/finance --maxWorkers=1 && cd ../../apps/web && nice -n 19 npx vitest run src/modules/money/chart src/data --maxWorkers=1` + dstd + std.
- **Deps:** main's OK. **First tool:** lines given (`books.ts:97-98`, `accounts.json:75`).

### E20.3 TDS section on the supplier (S) — Dev B
- **Files:** **shared** `packages/domain/src/masters.ts:134-163`; `buying/suppliers/supplier-form.tsx:61-90,218-230`; `buying/suppliers/supplier-detail.tsx:337`; `apps/web/src/data/seed/suppliers.json`; own test `suppliers/tds-section.test.tsx`.
- **AC:**
  1. An Indian supplier saves "194C Job work and contracts", and the detail shows "194C Job work and contracts · 2 %". For an Italian supplier the field is hidden, and the value is cleared on save.
  2. The schema refuses an unknown code. Choosing "None" removes the section.
  3. The seed sets D5 on exactly the five Indian suppliers. Existing supplier tests pass, apart from the pinned seed fields in §7.
- **Verify:** `cd apps/web && nice -n 19 npx vitest run src/modules/buying/suppliers src/data/seed --maxWorkers=1` + dstd + std.
- **Deps:** E20.1 merged (it imports `TDS_SECTION_CODES` and `TDS_SECTIONS`). Main's OK for `masters.ts`.

### E20.4 Fix TDS at approval (L) — Dev A
- **Files:**
  - `procurement/supplier-invoice.ts:23-43`;
  - `procurement/jobber-bill.ts:35-48` (`tds?`, status `"paid"`);
  - `apps/web/src/modules/buying/tds.ts` (new);
  - `buying/invoices/invoice-detail.tsx:106` (+ the TDS row);
  - `buying/jobber-bills/data.ts:59-67`;
  - own tests `buying/tds.test.ts` and `invoices/invoice-tds.test.tsx`.
- **AC:**
  1. Approving INV-000007 with Kavya on 194C stores `tds.amount 5040`, `deductedOn 2026-12-22` and the R4 note. The detail shows "TDS ₹5,040.00" and the note.
  2. Approving Shree's INV-000001 (194Q) stores amount 0 with the note "194Q: ₹11,10,900 bought from Shree Textiles Surat this year, under ₹50,00,000; nothing deducted." The earlier documents are INV-000002 and INV-000005.
  3. An approved jobber bill of a 194C jobber stores `tds`. A co-sg jobber bill, or the bill of a supplier with no section, stores no `tds`.
  4. Hold and then release keeps the same `tds`. Approving twice is refused as today, and nothing is recomputed.
  5. An old record without `tds`, or with status `"paid"`, parses. `invoices` and `jobber-bills` stay v1.
  6. Existing `buying/invoices` and `buying/jobber-bills` tests pass unchanged.
- **Verify:** `cd packages/domain && nice -n 19 npx vitest run src/procurement --maxWorkers=1 && cd ../../apps/web && nice -n 19 npx vitest run src/modules/buying/invoices src/modules/buying/jobber-bills src/modules/buying/tds --maxWorkers=1` + dstd + std.
- **Deps:** E20.1 merged. It may start in parallel with E20.3 but merges after it, because it reads `supplier.tdsSection`.

### E20.5 Post TDS through the runner (M) — Dev A
- **Files:** **shared** `packages/domain/src/finance/post-buying.ts:132-149,183-204,212-246`; own tests `post-buying-tds.test.ts` and web `money/posting-tds.test.ts`.
- **AC:**
  1. R6 worked for INV-000007: IN has Cr 2500 2,59,560 and Cr 2170 5,040, and it balances. SG has Cr 2000 on ₹2,59,560.
  2. The service-bill path and `postJobberBill` split the same way. A jobber bill with `tds.amount 0`, or with no `tds`, gives journals byte-identical to today's.
  3. Runner: "Post new events" posts INV-000007 once, and a second run posts nothing (same source keys). An invoice dated in a closed month becomes the standard exception.
  4. Every existing `post-buying`, `posting` and money-overview test passes unchanged (no seed document has `tds`).
- **Verify:** `cd packages/domain && nice -n 19 npx vitest run src/finance --maxWorkers=1 && cd ../../apps/web && nice -n 19 npx vitest run src/modules/money --maxWorkers=1` + dstd + std.
- **Deps:** E20.2 and E20.4 merged. Main's OK for `post-buying.ts`. `posting.ts` is not edited.

### E20.6 Net TDS in payables and runs (M) — Dev B
- **Files:** **shared** `finance/payables.ts:12-22`; **shared** `payment-runs/data.ts:64-83`; **shared** `payment-runs/make-dialog.tsx:37,96`; **shared** `payment-runs/detail.tsx:151-152`; own test `payment-runs/payment-runs-tds.test.tsx`.
- **AC:**
  1. `toPayableInvoice(INV-000007 with tds)` gives gross 26,460,000, tds 504,000 and total 25,956,000 (paise).
  2. An INR run with INV-000007 has `amountMinor` ₹2,59,560.00. The dialog and the detail show the R7 sentence, and the detail's TDS column shows ₹5,040.00. The bank list pays 2,59,560.00.
  3. Marking it paid posts SG Dr 2000 = the booked net, with no extra FX line from the TDS.
  4. A credit of ₹2,59,560 applied to INV-000007 settles it fully, with no FX difference (E13 R7). A credit of ₹2,60,000 gets the "more than the ₹2,59,560.00 left" refusal.
  5. An invoice without `tds` is unchanged. Every existing payment-runs, payables and E13 test passes.
- **Verify:** `cd apps/web && nice -n 19 npx vitest run src/modules/money/payment-runs src/modules/money/payables --maxWorkers=1` + dstd + std.
- **Deps:** E20.4 merged (and E20.5 for AC 3). Main's OK.

### E20.7 Jobber bills in payment runs (L) — Dev B
- **Files:**
  - **shared** `payment-runs/data.ts` (`toPayableJobberBill`, `usePayableInvoices`, `markPaidNow:203-255`);
  - **shared** `payment-runs/list.tsx:44-50`;
  - **shared** `payables/page.tsx:34,50-54`;
  - `buying/jobber-bills/jobber-bills-page.tsx` (TDS column, Paid);
  - own test `payment-runs/jobber-bill-runs.test.tsx`.
- **AC:**
  1. An approved and posted Threadline bill (194C, a fixture over ₹30,000) appears in Payments due with its R8 due date. It enters an INR run net of TDS and is paid: the bill becomes `paid` with "Paid in PMT-SG-…", and SG Dr 2000 = its booked net.
  2. A bill that is not posted is refused with the R8 sentence, and nothing is written. A `recorded` bill is not in Payments due. A paid bill does not come back.
  3. An invoice and a bill of the same supplier in one run make one item. The bank list has one line per supplier, as today.
  4. The jobber bills page shows TDS and "Paid".
  5. Existing seed outputs are unchanged (no seed bill is approved). Existing jobber-bills and payment-runs tests pass.
- **Verify:** `cd apps/web && nice -n 19 npx vitest run src/modules/money/payment-runs src/modules/money/payables src/modules/buying/jobber-bills --maxWorkers=1` + std.
- **Deps:** E20.6, by the same developer (`data.ts`). E20.4 and E20.5 merged. Main's OK.

### E20.8 Quarterly TDS payable list (M) — Dev B
- **Files:**
  - `apps/web/src/modules/money/tds/data.ts` (new);
  - `money/tds/tds-list.tsx` (new; `ListScreen` + `SelectFilter`);
  - route `app/(console)/money/tds/page.tsx` (new, thin);
  - **shared** `money/payables/page.tsx` (the header link);
  - own test `tds/tds-list.test.tsx`.
- **AC:**
  1. Empty: the R9 empty state for "Q3 2026-27 (Oct–Dec)".
  2. With INV-000007 approved and a fixture bill:
     - rows are newest first, with the columns from R9;
     - "Deposit by 07 Jan 2027";
     - Posted reads "No", then "Yes" after Post new events;
     - the caption reads "2 deductions · ₹{sum} TDS".
  3. The Quarter filter moves rows between quarters. A deduction made in March shows "Deposit by 30 Apr". A document with amount 0 is not listed.
  4. The document links go to the invoice detail or to the jobber bills page.
  5. A store user gets AccessDenied, while finance and the founder see the list. "TDS payable" on Payables opens it.
  6. For the INV-000007 case, the sum of the posted TDS equals the IN 2170 credit for that source.
- **Verify:** `cd apps/web && nice -n 19 npx vitest run src/modules/money/tds src/modules/money/payables --maxWorkers=1` + std.
- **Deps:** E20.4 merged (E20.5 for AC 2 and 6). E20.7 comes before it in the same queue (`payables/page.tsx`). Main's OK for the new Money folder.

### E20.9 Epic e2e and gate (S) — Dev A
- **Files:** `apps/web/e2e/e20-tds.spec.ts` (new).
- **AC:**
  1. Setup: `page.clock.install({ time: new Date("2026-12-22T10:00:00+05:30") })`, then sign in as the seeded finance user.
  2. On Kavya, set "194C Job work and contracts" and save.
  3. Open INV-000007 and approve it: "TDS ₹5,040.00".
  4. Money › Overview › Post new events.
  5. Make an INR run with INV-000007. It shows "₹2,64,600.00 less TDS ₹5,040.00 = ₹2,59,560.00". Approve it as the founder, take the bank list and mark it paid.
  6. Payables › TDS payable shows Q3 2026-27 with INV-000007, ₹5,040, Posted "Yes" and "Deposit by 07 Jan 2027".
  7. Under the threshold: approve Shree's INV-000001. Its detail shows the 194Q under-threshold note, and it is not on the list.
- **Verify:** under the heavy lock, `pnpm build && nice -n 19 pnpm e2e e2e/e20-tds.spec.ts e2e/money-payments.spec.ts e2e/e13-payables-controls.spec.ts e2e/money-posting.spec.ts e2e/e17-e18-production.spec.ts --workers=1`. Then clear test-results and playwright-report, and run the epic gate.
- **Deps:** E20.1 to E20.8 merged.

### 6.1 Waves (S=1, M=2, L=3)
| Wave | Dev A | Dev B |
|---|---|---|
| 1 | E20.1 | E20.2 |
| 2 | E20.4 (merges after E20.3) | E20.3 |
| 3 | E20.5 | E20.6 |
| 4 | - | E20.7 |
| 5 | - | E20.8 |
| 6 | E20.9 + gate | - |

Points: Dev A 8 (2+3+2+1), Dev B 9 (1+1+2+3+2). No file is in both queues:
- B owns `payment-runs/*` and `payables/page.tsx`, in order E20.6 → E20.7 → E20.8.
- A owns `jobber-bill.ts`, `jobber-bills/data.ts` and `post-buying.ts`.
- B edits only `jobber-bills-page.tsx`, after E20.4 merges.

## 7. Spec changes (for the test writer; developers do not edit these)
- Chart counts 39 → 40: `books.test.ts:16`, `chart.test.ts:19,80`, `chart.edge.test.ts:40,139,158`, `post-shrinkage.edge.test.ts:34,39`. Chart counts 47 → 48: `chart-page.edge.test.tsx:131,149`.
- Supplier seed pins in `suppliers-seed.edge.test.ts`, if they deep-equal records: add `tdsSection` per D5.
- No posting-count or Needs-attention pin should move, because no seed document carries `tds` and no seed jobber bill is approved. The test writer confirms this.

## 8. Founder questions (none blocking; the §2.5 defaults apply)
| # | Question | Demo default |
|---|---|---|
| FQ1 (Q9) | Which sections and rates apply, and what are their labels under the Income-tax Act 2025 (in force from 1 April 2026)? | D1: 194C 1 %/2 %, 194J 2 %/10 %, 194Q 0.1 %, no PAN 20 % (194Q 5 %); today's thresholds and old labels. |
| FQ2 | Singapore pays every supplier. Is ENZI India the deductor (its TAN), with Singapore paying only the net? Do the SG company's purchases from Indian suppliers carry TDS? | D2: India deducts, SG pays the net; no TDS on SG-company documents. |
| FQ3 | Deduct when the invoice is approved (credit) or when it is paid? What about advances paid before the invoice? | D3: at approval; no TDS on advances for now. |
| FQ4 | Was ENZI India's turnover over ₹10 crore last year (so 194Q applies)? | D4: yes. |
| FQ5 | One section per supplier: is Kavya job work (194C) or a goods seller (194Q)? | D5: Kavya and Threadline 194C; Shree, Metro and PackCraft 194Q. |
| FQ6 | Is TDS worked on the value without GST? | D6: yes. |
| FQ7 | Round TDS to the rupee? | D7: to the nearest rupee. |
| FQ8 | Should finance record the TDS deposit (challan) and prepare 26Q / Form 16A here? | Not now; the list only. |
| FQ9 | When a supplier crosses the yearly threshold, are earlier bills of the year caught up on that bill? | D8: yes. |
| FQ10 | Do any suppliers have lower-deduction certificates (s.197)? | None assumed. |

## 9. Retrospective
Built 2026-12-22 to 2026-12-23 on `track/b-e20`, 2 Sonnet developers, Opus edge tests for every story, 9 stories in 5 waves.

**What went well**
- The "no new store, no new posting source" design held: `posting.ts` was never edited, and netting `totalMinor` at the adapter left `makeRun` and vendor credits unchanged.
- The edge tests caught 4 real defects before merge: lower-case "india" (E20.3); the 25-paise SG line that rounds to zero (E20.5); the quarter dropdown sorting by label (E20.8); and a dead check in the E20.7 dev test (it looked for `payment-run` journals, but they are `payment`).
- The e2e caught a user-facing regression no unit test saw: adding account 2170 put 3100 Retained earnings on page 2 of the opening balances form, and TanStack's `autoResetPageIndex` sent the user back to page 1 on every keystroke, because `useChart`/`useOpening` rebuilt the array each render. Fixed by memoising (E20.9).

**Rulings made during the build** (B1-B5, top of §1): no `paid` status for jobber bills (`paidIn`); documents still on hold count toward the yearly threshold; TDS shown with `formatMoney`; note wording; TDS capped at the document base, and a payable that owes nothing is left out of `paymentsDue`.

**What to change next time**
- A story that adds a chart account must run the e2e helpers that fill account lists (`fillOpening`), not only the unit pins.
- A shared count pin (the raw-HTML exempt list) broke only in the track gate; grep for count pins of any list a story shrinks.
- Any screen passing a freshly built array to `DataTable` resets paging on each render; a sweep is a follow-up, not done here.

**Follow-ups (not built, YAGNI)**
- The make-run dialog and `makeRun` refusals call a jobber bill "Invoice JB-…".
- Attention items do not include overdue jobber bills.
- A fully capped, zero-owed document stays `approved` with nothing to pay.
- TDS deposit (Dr 2170 / Cr bank) and Form 26Q are out of scope per the plan.
