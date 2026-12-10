# Sales and distribution benchmark: what leading ERPs and retail suites offer, and what ENZI should add

Compiled 2026-12-10. Research only, no app code. Feeds the Sales module (after Phase 2 "Stock", per ADR-014/032).
ENZI context: Indian D2C apparel brand. Own website (prepaid only, all India, guest checkout), 4 stores, one warehouse (Bhiwandi), a membership programme (phone + OTP), garments made overseas. Stock lives in one append-only ledger with 7 states (on-the-way, awaiting-inspection, ready, reserved, held, rejected, rework). Answers used: discovery §3.5/3.6, §7, §8, §9, §13 (cited as "7.3" = discovery question 7.3).

Reading key. Y = documented in a page read. "k" = general product knowledge, no page read (do not rely on it). "-" = not offered or not documented in the page read. n/r = not read.

## 1. Sub-module map (sales and distribution)

```
SELL
├─ 1 Pricing
│  ├─ 1.1 Price list(s)  [Odoo pricelists, SAP conditions(k), LS, Ginesys price list per customer location]
│  ├─ 1.2 Member price (rule on price list: member only)        ENZI 13.1; same price everywhere 6.7
│  ├─ 1.3 Promotions: discount code, coupon, buy-X-get-Y, next-order coupon, scheduled markdowns   ENZI 7.9 undecided
│  └─ 1.4 Manual discount control (permission-gated)            ENZI 8.3: none at all
├─ 2 Customers and membership
│  ├─ 2.1 Customer master (phone-first, addresses, consent)     ENZI 7.11, 8.9, 13.10
│  ├─ 2.2 Membership: join (phone + OTP), tiers, launch offer   ENZI 13.2, 13.4, 13.8
│  ├─ 2.3 Loyalty ledger: earn, redeem, expire (12 m), reverse on return   ENZI 13.5, 13.7
│  ├─ 2.4 Store credit / e-wallet / gift card                   ENZI 9.6: refunds as store credit only
│  └─ 2.5 Member comms (WhatsApp, email, consent)               ENZI 13.10
├─ 3 Quotations and B2B orders (quotation, optional products, e-sign, credit limit, challan)   ENZI: N/A at launch
├─ 4 D2C orders (web)
│  ├─ 4.1 Cart and checkout (guest, address validation, payment, terms)
│  ├─ 4.2 Payment capture and confirmation (UPI, cards, net banking, wallets)   ENZI 7.1-7.3
│  ├─ 4.3 Order lines, change size / cancel until dispatch      ENZI 7.8
│  └─ 4.4 Customer messages (confirmed, shipped, out for delivery, delivered, return received, refund issued)   ENZI 7.12
├─ 5 Order routing and allocation
│  ├─ 5.1 Availability check (sellable = ready - reserved - online buffer of 2 units)   ENZI 7.4
│  ├─ 5.2 Location choice (warehouse, store, cluster by pin code, min-shipments, min-distance)   [Increff]
│  ├─ 5.3 Split / partial shipment                              ENZI 7.7: ship what is available, rest later
│  └─ 5.4 Reservation (lock at payment success)                 ENZI 7.3
├─ 6 Fulfilment and shipping
│  ├─ 6.1 Pick (picklist, scan) -> pack (package) -> invoice -> ship (shipment)
│  ├─ 6.2 GST invoice / packing slip / label
│  ├─ 6.3 Courier / carrier choice and tracking               ENZI 9.4 undecided
│  └─ 6.4 Store fulfilment (accept, pick, pack, pick-up, ship, reject)   [D365]
├─ 7 Delivery tracking and failed delivery
│  ├─ 7.1 Tracking events (out for delivery, delivered, undelivered)
│  └─ 7.2 Failed delivery -> 2 more attempts -> RTO to warehouse    ENZI 9.9
├─ 8 Returns, exchanges, RTO
│  ├─ 8.1 Return request / authorisation (RMA), reason codes, non-returnable items
│  ├─ 8.2 Customer-initiated return (CIR) and courier return (RTO), return facility mapping   [Unicommerce]
│  ├─ 8.3 Receive, inspect (store counter / warehouse), restock or reject   ENZI 9.8
│  ├─ 8.4 Refund as store credit; reverse earned points, restore spent points   ENZI 9.6, 13.7
│  └─ 8.5 Exchange (waits for the return)                      ENZI 9.7
├─ 9 POS (store)
│  ├─ 9.1 Till session: open with float, sell, close with cash count   ENZI 8.7
│  ├─ 9.2 Sale: scan, customer by phone, enrol, show balance, redeem   ENZI 13.9
│  ├─ 9.3 Receipt (GST), hardware (printer, drawer, card machine, scanner)   ENZI 8.1, 8.6
│  ├─ 9.4 Refund / return at till (against original receipt)
│  ├─ 9.5 Offline mode                                          ENZI 8.4: wait for connection (N/A)
│  └─ 9.6 End of day: expected vs counted, difference, send to head office
├─ 10 Invoicing and GST (tax invoice, credit note, e-invoice / e-way bill)   ENZI 7.10, 8.6: adviser confirms
├─ 11 Customer service (delivery complaints, cases with owner and deadline)   ENZI 9.11, 11.2
└─ 12 Sales reporting (sales by channel, orders not shipped, returns rate, stock-outs)   ENZI 11.1
```

## 2. Main flows

### 2.1 Web order, prepaid, partial shipment (merged: Increff/Unicommerce routing + D365 store fulfilment + ENZI answers)

```mermaid
flowchart TD
  A[Cart and checkout, guest, phone] --> B{Payment succeeds?}
  B -- no --> A
  B -- yes --> C[Order placed-paid, stock ready -> reserved]
  C --> D{Customer cancels / changes size before dispatch?}
  D -- yes --> C2[Release reservation, new reservation or cancel + refund]
  D -- no --> E[Allocate: location by rule]
  E --> F[Pick -> Pack -> GST invoice -> Ship]
  F --> G{All lines available?}
  G -- partly --> H[Shipment 1 now, remaining lines wait: back-order]
  G -- yes --> I[Out for delivery -> Delivered]
  H --> I
  I -- delivery failed --> J[Attempt 2, attempt 3]
  J -- still failed --> K[RTO in transit -> received at warehouse -> inspect]
  K --> L[Restock ready / rework / rejected; refund as store credit]
```
Pattern notes: Increff splits orders with "minimize shipments" (greedy by allocatable quantity, then distinct SKUs, then distance) or "minimize distance" (cluster to pin-code prefix mapping) [I1]. Unicommerce verifies each order against inventory and flags unfulfillable ones for manual review, then allocates location and logistics partner by location, stock, channel and order value [U1]. Zoho keeps package and shipment as separate records with 3 package statuses (Not Shipped, Shipped, Delivered) [Z2]. NetSuite's item fulfilment can be partial and is created from the sales order [N2].

### 2.2 Return and refund (web order)

```mermaid
flowchart LR
  R1[Customer requests return, reason] --> R2[Approve: window, not non-returnable]
  R2 --> R3[Reverse pickup or customer ships]
  R3 --> R4[Received at warehouse: stock awaiting-inspection]
  R4 --> R5{Warehouse inspects}
  R5 -- good --> R6[ready, restocked]
  R5 -- repairable --> R7[rework]
  R5 -- bad --> R8[rejected / held for supplier claim]
  R6 --> R9[Refund = store credit, no fee; points reversed / restored]
  R7 --> R9
  R8 --> R9
```
Shopify return statuses: REQUESTED, DECLINED, OPEN, CLOSED (closed when all items processed and a restock decision is made) [H1]. D365 POS return: search original transaction, choose returnable lines and quantities, reason code per line, non-returnable items hidden unless the user has an exception permission; returns post as sales orders with negative lines [D1]. Unicommerce distinguishes RTO (courier return) from CIR (customer-initiated), then quality check, restock or reject lots, with return-facility mapping so a return may land at a different facility than the dispatch one [U1][U2].

### 2.3 Store sale, member, end of day

```mermaid
flowchart TD
  T1[Open till session, float counted] --> T2[Scan items, customer by phone, enrol if new]
  T2 --> T3[Show balance, redeem points, member price auto]
  T3 --> T4[Pay: card machine / cash / store credit]
  T4 --> T5[GST receipt, stock -1 in store ledger, points earned]
  T5 --> T2
  T5 --> T6[Close session: expected vs counted per payment method]
  T6 --> T7[Difference recorded with reason; sent to head office; Needs-attention item if difference]
```
Odoo POS closing screen shows per payment method Expected / Counted / Difference with a money-details note, and buttons Close Session / Backend / Discard [O5][O6].

## 3. Feature matrix

| # | Feature | Odoo | SAP SD | NetSuite | D365 Commerce | Zoho Inventory | Ginesys | Shopify / Unicommerce / Increff | LS Central | ENZI |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Price lists (multiple, per customer, per period) | Y [O1] | k (condition records) | k | k | k | Y price list per customer location [G] | Shopify k | Y k | needed: one list, same price everywhere (6.7) |
| 2 | Price rules: discount %, formula, rounding | Y [O1] | k | k | k | - | later: discount rules by brand/MRP/season [G] | - | Y k | later (7.9 undecided) |
| 3 | Member-only price | Y via pricelist per customer [O1][O3] | - | - | - | - | - | - | Y loyalty tiers [L1] | needed (13.1) |
| 4 | Promotion programs: coupons, discount codes, buy-X-get-Y, next-order coupon | Y 6 types [O3] | - | - | - | - | - | n/r | n/r | later (7.9) |
| 5 | Gift cards and e-wallet | Y [O4] | - | - | - | - | - | n/r | n/r | later; store credit is needed (9.6) |
| 6 | Loyalty: points, tiers, rewards | Y points + rewards [O3] | - | - | - | - | - | n/r | Y tiers, collect rules [L1] | needed (13.1-13.9) |
| 7 | Quotation with validity, optional products, e-signature, online prepayment | Y [O2] | Y quotation doc type [P1] | k | - | k | - | - | - | N/A (D2C) |
| 8 | B2B / wholesale sales order, credit limit | Y [O2] | Y standard order [P1] | Y | - | Y [Z1] | Y core + credit limit later [G] | - | - | N/A at launch |
| 9 | Web checkout: guest, address validation, payment, terms | Y [O7] | - | - | k | - | - | Shopify k | - | needed (7.11) |
| 10 | Order from any channel into one list | Y | Y | Y "buy anywhere, fulfil anywhere" [N1] | Y unified [D2] | Y | Y OMS (Browntape) later [G] | Y [U1] | Y k | needed |
| 11 | Availability check on order, flag unfulfillable | k | k ATP | Y auto-assign by inventory [N1] | Y | Y | Y reservation auto/manual [G] | Y verify vs inventory [U1] | k | needed (7.3, 7.4) |
| 12 | Reservation of stock on order | Y k | k | Y | Y | Y | Y [G] | Y | k | needed: lock at payment (7.3) |
| 13 | Routing rules: warehouse / store / drop-ship, cluster, min shipments | k | k | Y direct ship, store fulfilment, drop ship [N1] | Y store fulfilment [D2] | - | transit-warehouse routing later [G] | Y 2 algorithms, cluster-pin mapping [I1]; allocation by location/stock/channel/value [U1] | k | later (one warehouse at launch) |
| 14 | Partial shipment / back-order | k | Y schedule lines [P1] | Y partial fulfilment [N2] | Y partial pick/pack lines [D2] | Y multi-package [Z2] | Y | Y order split [I1] | k | needed (7.7) |
| 15 | Pick, pack, ship as separate steps / statuses | k | Y delivery + goods issue [P1][P2] | Y item fulfilment [N2] | Y Pick, Pack, Pick up, Ship, Reject [D2] | Y package -> shipment [Z2][Z3] | Y picklist, pack, invoice, dispatch [G] | Y picklist [U1] | k | needed |
| 16 | Package and shipment as separate records, mark delivered / undelivered | - | k | Y | Y | Y [Z3] | Y delivery challan [G] | Y | - | needed |
| 17 | Carrier integration / label | k | k | Y (FedEx/UPS in fulfilment) [N2] | Y | Y ship via carrier [Z3] | Y transporter options [G] | Y multi-logistics partner [U1] | - | later (9.4 undecided); manual tracking first |
| 18 | Delivery notifications to customer | Y k | - | Y | Y | Y notify on shipment [Z3] | - | Y k | - | needed (7.12) |
| 19 | Return authorisation linked to original order | k | Y returns delivery + credit memo [P1] | Y RMA from sales order [N3] | Y return from original transaction [D1] | k | k | Y Shopify returns object [H1] | Y k | needed |
| 20 | Return reason codes | k | k | Y | Y per line [D1] | k | - | Y | k | needed |
| 21 | Non-returnable item block + exception permission | - | - | - | Y [D1] | - | - | - | - | later |
| 22 | RTO vs customer-initiated return, return facility mapping | - | - | - | - | - | - | Y [U1][U2] | - | needed (RTO 9.9); mapping not needed (1 warehouse) |
| 23 | Inspect returns, restock / reject lot | k | k | Y | k | k | k | Y QC + reject lots [U1] | k | needed (9.8) |
| 24 | Exchange | k | k | Y | Y exchange order in POS [D1] | k | - | k | k | needed, after return received (9.7) |
| 25 | Refund as store credit | Y [O4] | k | k | Y | k | - | Shopify k | Y k | needed (9.6) |
| 26 | POS: till session with cash control | Y [O5][O6] | - | - | Y k | - | Y Zwing k | - | Y | needed (8.7) |
| 27 | POS closing: expected vs counted per payment method | Y [O5] | - | - | k | - | k | - | k | needed (8.7) |
| 28 | POS refund against original order | Y [O5] | - | - | Y [D1] | - | k | - | k | needed; cross-store later (8.5) |
| 29 | POS offline mode | Y k | - | - | k | - | k | - | Y runs offline [L1] | N/A (8.4) |
| 30 | POS customer attach, notes | Y [O5] | - | - | k | - | k | - | Y | needed (8.9) |
| 31 | Out-of-stock: source from another location at POS | - | - | - | k | - | - | - | Y [L1] | later; staff see all stock (8.8) |
| 32 | Replenishment min/max, allocation plans, store redistribution | k | k | k | k | - | Y [G] (min/max, transfers) | - | Y planning, assortment, forecast, allocation, redistribution [L2] | min/max needed (9.1); lives in Stock module |
| 33 | Customer-facing sales order automation rules (auto create package/shipment) | - | - | - | - | Y [Z1] | - | - | - | later |
| 34 | GST tax invoice, e-invoice, e-way bill | Y (India localisation, see finance benchmark) | k | k | k | Y India k | Y EaseMyGST later [G] | Y k | - | needed GST invoice (7.10); e-invoice by adviser |
| 35 | Customer service case with owner/deadline | Y k | k | Y k | Y k | - | - | - | - | needed (9.11, 11.2) |
| 36 | Self-checkout / mobile POS / RFID | - | - | - | k | - | - | - | Y [L1] | N/A |

## 4. Screenshot index

All paths under `G:\enzi-erp-backoffice\sources\benchmark\img\sales\` (gitignored). Source pages listed in section 6.

| File | Shows | Pattern worth borrowing |
|---|---|---|
| `odoo-quotations-dashboard.png` | Quotation list grouped by status with totals | Status columns + total per group on the order list header |
| `odoo-quotation-form.png` | Quotation form: customer, lines tab, optional products tab | Tabs for lines / other info; ENZI order detail uses the same split |
| `odoo-pricelists-list.png` | Pricelist list | Plain list with currency and company columns |
| `odoo-pricelist-form.png` | Pricelist form with rules by product, date, minimum quantity | Rule table inside price list (member-only price as one rule) |
| `odoo-loyalty-programs.png` | Programs list: coupons, loyalty cards, promotions, discount code | One screen per programme with type, rules and rewards |
| `odoo-checkout-progress.png` | Checkout progress bar (Order, Address, Extra, Payment, Confirmation) | Step bar for web checkout; reuse our Stepper |
| `odoo-pos-till.png` | POS till: product grid, order panel, customer button, keypad | Left order lines, right product grid, customer attach in the top bar |
| `odoo-pos-refund.png` | Refund screen: pick the original order, set quantities | Refund starts from the original receipt, not from a free product |
| `odoo-pos-closing-control.png` | Closing session: Expected / Counted / Difference per payment method, money details | Direct model for ENZI end-of-day (8.7) |
| `zoho-package-flow.png` | Package flow: sales order -> package -> shipment -> delivered | Separate package and shipment records; 3 package statuses |
| `zoho-ship-package-popup.png` | Ship dialog: carrier, tracking number, ship date, notify customer | Manual shipment form that fits ENZI's manual tracking (5.4 analogue, 9.4 undecided) |
| `zoho-so-cycle-create.png` | Rule builder for automatic order cycle steps | Later: rules that auto-create package and shipment |
| `d365-pos-returnable-products.png` | POS "Returnable products": ordered qty, already returned, returning-now, reason | Return lines show original and already-returned quantities; per-line reason |
| `increff-routing-1.png` | Online order flow, fulfil from store: web store -> OMS (validate, decide location, transporter) -> warehouse/store (confirm, pick, pack, invoice) -> 3PL -> delivered | The whole D2C order lifecycle in one picture; a store may reject, system re-routes |
| `increff-routing-2.png` | Cluster and area-code mapping view for routing | Later: pin-code to cluster mapping table |

15 sales images. (Unicommerce support images are on Google user-content CDN and were not saved.)

## 5. Recommended scope for ENZI (sales and distribution)

Roles: founder, sourcing, designer, qc, finance, warehouse, store, auditor. Customer service is a role ENZI named (9.11). Proposal: add `support` as a role, or give it to `warehouse` for the demo. Decide with the user.

Ledger links: reserve = ready -> reserved (at payment success). Dispatch = reserved -> out of ledger (sold). Return received = awaiting-inspection (location: returns zone, per 2.1.2 zones). After inspect: ready, rework or rejected/held. Never edit a past movement; a cancel or return is a reversing movement. Buying links: a rejected return of a faulty garment can raise a supplier claim (Buying "Returns and notes"); stock-outs feed requisitions.

### P1 (demo-critical or required by ENZI answers)

1. **Online orders** `/sales/orders` list + `/sales/orders/[id]` detail.
   - Statuses (order): placed-paid -> reserved -> picking -> packed -> shipped -> delivered; side exits: cancelled (until dispatch, 7.8), partly-shipped (some lines wait), failed-delivery -> rto-in-transit -> rto-received.
   - List chips: Open, Not yet shipped (a morning number, 11.1), Partly shipped, Failed delivery, Delivered, All.
   - Detail: Stepper, lines with size, "change size" action (release + re-reserve), cancel action, activity timeline. Roles: warehouse and store act on fulfilment; founder and support can cancel; finance read.
   - Rule: no COD, so order exists only after payment succeeds (7.3). Sellable = ready - reserved - 2 (7.4).
2. **Shipments** `/sales/shipments`: created from an order line subset (partial shipment, 7.7). Fields: carrier (free text until 9.4), tracking number, ship date, delivered date. Statuses: packed -> shipped -> out-for-delivery -> delivered | undelivered (attempt 1..3). After attempt 3, shipment goes rto-in-transit. Manual events (no courier API yet, mirrors Zoho "mark delivery / undelivered" [Z3]). Triggers customer messages (7.12).
3. **Returns** `/sales/returns`: requested -> approved -> in-transit -> received -> inspected -> refunded | rejected. Per-line reason (D365 pattern [D1]), inspect outcome ready/rework/rejected writes ledger movement. Online returns inspected at warehouse, store returns at counter (9.8). No fee (9.5). Refund = store credit only (9.6); exchange order created only after return is received (9.7). Roles: warehouse inspect, store inspect store returns, finance sees refunds.
4. **Store POS** `/sales/pos`: till layout (Odoo pattern), customer by phone, enrol, show balance, redeem, member price, no discount button at all (8.3), GST receipt, card/cash/store-credit tender. Statuses of a sale: completed | refunded. Roles: store.
5. **Till session and end of day** `/sales/pos/sessions`: open with float, close with expected vs counted per payment method (Odoo closing screen), difference reason, "sent to head office". A non-zero difference creates a Needs-attention item (11.2 "stock difference" analogue). Statuses: open -> closed -> reviewed (finance). Roles: store closes, finance reviews, auditor reads.
6. **Membership and points** `/sales/members`: member list (phone, joined, tier, balance, expiring soon), member detail with points ledger (earn, redeem, expire after 12 months, reverse on return, restore on return of spent points, 13.7), launch offer flag (first N members get higher tier, 13.8). Points rules and tiers are undecided (13.3, 13.4): ship as config screen with placeholder values.
7. **Store credit ledger** (inside member detail): issue on refund, spend at checkout or till. Needed because refunds are credit only.
8. **Sales numbers and attention items**: sales by channel, orders not yet shipped, returns rate (11.1); late shipment, failed delivery, negative review as attention items with owner + deadline (11.2).

### P2

- **Allocation rules screen**: ordered rules (warehouse first, then store with stock); store accept/reject like D365 [D2] and Increff fulfil-from-store [I1]. Needed once stores can ship online orders.
- **Promotions**: discount code, buy-X-get-Y, scheduled start/end (Odoo program types [O3]); only after 7.9 is decided. No manual discounts either way.
- **Customer service desk**: cases linked to order/shipment with owner and deadline (9.11).
- **Courier master and serviceability**, tracking links, courier API events (9.4 undecided).
- **Cross-store / online returns at the till** (8.5 says later).
- **Similar-item suggestion** when a size is sold out (9.12).
- **RTO reconciliation report**: shipments in rto-in-transit older than N days, received vs expected.

### P3

- B2B quotations, wholesale orders, credit limit, delivery challan (Ginesys [G], Odoo [O2]); N/A until ENZI sells wholesale.
- Gift cards and e-wallet top-up [O4], bundles [U1], click and collect, self-checkout and RFID [L1], marketplace connectors, e-invoice and e-way bill automation.
- Replenishment planning (min/max is P1 in the Stock module; forecast and allocation plans [L2] later).

### YAGNI notes

- No quotation, credit limit, wholesale price list, drop-ship, or marketplace order import at launch.
- Same price everywhere (6.7): one price list; member price is a field, not a rule engine.
- Courier integration deferred; manual tracking mirrors current forwarder practice (5.4).
- Offline POS skipped (8.4).

## 6. Sources

Raw copies in `G:\enzi-erp-backoffice\sources\benchmark\raw\`, URL on line 1. Fetched 2026-12-10. The `agent-reach web search` worked for the first 10 queries, then returned RATE_LIMITED for about an hour; further pages were fetched with `curl` directly (public vendor docs only; no login).

| ID | Page | Raw file |
|---|---|---|
| O1 | Odoo 17 Pricelists, discounts, formulas | [odoo-pricelists.md](../../sources/benchmark/raw/odoo-pricelists.md) |
| O2 | Odoo 17 Create quotations | [odoo-quotations.md](../../sources/benchmark/raw/odoo-quotations.md) |
| O3 | Odoo 20 Discount and loyalty programs | [odoo-loyalty.md](../../sources/benchmark/raw/odoo-loyalty.md) |
| O4 | Odoo 20 eWallets and gift cards | [odoo-ewallet-giftcards.md](../../sources/benchmark/raw/odoo-ewallet-giftcards.md) |
| O5 | Odoo 16 Point of Sale overview | [odoo-pos-overview.md](../../sources/benchmark/raw/odoo-pos-overview.md) |
| O6 | Odoo 14 POS cash control | [odoo-pos-cash-control.md](../../sources/benchmark/raw/odoo-pos-cash-control.md) |
| O7 | Odoo 20 eCommerce ordering and checkout | [odoo-ecommerce-checkout.md](../../sources/benchmark/raw/odoo-ecommerce-checkout.md) |
| P1 | SAP Learning: Executing the sales and distribution process | [sap-sd-process.md](../../sources/benchmark/raw/sap-sd-process.md) |
| P2 | SAP Learning: Describing customer billing | [sap-billing.md](../../sources/benchmark/raw/sap-billing.md) |
| N1 | NetSuite Order Management product page | [netsuite-order-mgmt.md](../../sources/benchmark/raw/netsuite-order-mgmt.md) |
| N2 | NetSuite Item Fulfillment (SuiteTalk) | [netsuite-item-fulfillment.md](../../sources/benchmark/raw/netsuite-item-fulfillment.md) |
| N3 | NetSuite: create return authorization from a sales order | [netsuite-return-auth.md](../../sources/benchmark/raw/netsuite-return-auth.md) |
| D1 | D365 Commerce: create returns in POS | [d365-pos-returns.md](../../sources/benchmark/raw/d365-pos-returns.md) |
| D2 | D365 Commerce: store order fulfilment | [d365-store-fulfillment.md](../../sources/benchmark/raw/d365-store-fulfillment.md) |
| Z1 | Zoho Inventory: sales order cycle automation | [zoho-so-cycle.md](../../sources/benchmark/raw/zoho-so-cycle.md) |
| Z2 | Zoho Inventory: packages | [zoho-packages.md](../../sources/benchmark/raw/zoho-packages.md) |
| Z3 | Zoho Inventory: shipments | [zoho-shipments.md](../../sources/benchmark/raw/zoho-shipments.md) |
| U1 | Unicommerce multichannel OMS product page | [unicommerce-oms.md](../../sources/benchmark/raw/unicommerce-oms.md) |
| U2 | Unicommerce: CIR and RTO return routing at facility | [unicommerce-return-routing.md](../../sources/benchmark/raw/unicommerce-return-routing.md) |
| U3 | Unicommerce returns lifecycle page (thin) | [unicommerce-returns.md](../../sources/benchmark/raw/unicommerce-returns.md) |
| I1 | Increff: splitting, routing and order fulfilment | [increff-split-routing.md](../../sources/benchmark/raw/increff-split-routing.md) |
| H1 | Shopify returns (reverse fulfilment) app docs | [shopify-returns-api.md](../../sources/benchmark/raw/shopify-returns-api.md) |
| L1 | LS Central for Retail | [ls-central-retail.md](../../sources/benchmark/raw/ls-central-retail.md) |
| L2 | LS Central Replenishment | [ls-replenishment.md](../../sources/benchmark/raw/ls-replenishment.md) |
| G | Ginesys features.md sections 3, 4 (reused, not re-read online) | `G:\enzi-erp-backoffice\sources\ginesys\features.md` |

Not accessed or thin:
- Shopify admin help pages for order routing and returns (JS-rendered, returned empty); only the developer returns page was read, so Shopify order routing rules are not documented here.
- Unicommerce returns lifecycle page text is only a menu; Unicommerce return facts come from the OMS page and the support article.
- Ginesys POS (Zwing): features.md has no POS section, no Ginesys POS page was read; matrix marks it "k".
- NetSuite and SAP pricing/credit/ATP docs: not read (marked "k").
- D365 Commerce loyalty, Odoo delivery/shipping docs: not read.
