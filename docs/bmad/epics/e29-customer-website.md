# Epic E29: Basic customer-facing ENZI website

Status: **approved by the founder 2026-12-27 with the default answers.** 9 stories, 17 points. This file is also the build spec (ADR-242).

**Goal.** A visitor opens a simple ENZI shop on a phone, finds a product, picks a size, puts it in the bag and places a demo order. The back office sees that order at once, with the stock set aside, and the visitor can follow it.

It is a demo until there is a server: nothing is charged, no code or message is sent, and everything stays in the visitor's own browser.

## 1. What we have and what is missing
| Have today | Missing |
|---|---|
| Paid web orders with reserved stock, member prices, offers, points, store credit and a confirmation message (`selling/orders/data.ts`) | A customer can only be entered by staff, on the form "Record a paid web order (demo)" |
| Online stock less the buffer (`sellable`, `stock/ledger.ts:138`) | A view for customers that shows no quantities, cost or warehouse |
| Styles with colours, sizes, MRP, member price, fabric, fit and composition | Pages to look through them, and a bag |
| One picture per style colour (`stock/images`), at most 480 px | Photos. Only 4 simple drawings exist |
| Shipments with carrier, tracking number and delivery steps | A page where the customer sees them |
| Brand words in `sources/pdf/enzi-intro.md` | Shop texts, legal texts and customer care details |

**Stock today.** Only 5 of the 23 active styles have stock that can be sold online in the demo data: Pace Tee, Shift Hoodie, Flex Jogger, Base Layer and Drift Crew. That is 9 cards, one per colour. There are no women's styles among them, only unisex, and no accessories. See FQ2.

## 2. What you will be able to do
1. Open the shop at `/shop`, on a phone first, without signing in.
2. Look through Men, Women and Accessories, and filter by type, colour and size.
3. Open a product, choose a colour and size, and add it to the bag.
4. See the total with GST, use an offer code, and enter a mobile number and demo code to get member prices, points and store credit.
5. Place a demo order. The back office shows it under Selling > Orders and the warehouse can pick it.
6. Follow the order with its number and mobile number.
7. Read delivery, returns, privacy and contact pages, with clear gaps where ENZI must supply the text.

**Left out:** search, wish list, reviews, size guide with measurements, several photos per product, sets and bundles (E7 FQ4), joining the membership online, saved addresses, newsletter, gift cards, store finder, customer cancel, size change and return request, "tell me when it is back", other languages, search engine listing, analytics and cookies for marketing.

## 3. Decisions
| # | Decision | Why |
|---|---|---|
| D1 | A new route group `apps/web/app/(shop)/shop/` in the same app | The data code lives in `apps/web/src`, and browser storage is shared only within one web address. A second app would need its own build and a CI change (R7) |
| D2 | The shop reads the same stores as the back office, through one function that passes on only public fields | No copy to keep in step. The same function describes what a server may send later |
| D3 | The order goes through the existing `useCreateOrder` code, with three extra shop checks | One way to make a web order, so reservation, numbers, points and messages stay the same |
| D4 | Stubs, each named on screen: payment, mobile code, WhatsApp and email, courier | There is no server to do them |
| D5 | Pages use `?id=` and `?style=` addresses | The site is static (ADR-029) |
| D6 | One card per colour | The pictures are kept per colour |
| D7 | Our own tokens and `@enzi/ui`. One new part: a large option picker for colour and size | R6. `FilterChips` is 28 px high and cannot switch an option off |
| D8 | The shop asks search engines not to list it | It is a demo with invented data |

**Must wait for a real server:** real payment and refunds; stock locked across several buyers; order numbers that are unique for everybody; sending the code; messages; courier tracking; real customer data with consent, deletion and storage location; limits against abuse; a shop on its own web address. Today each visitor has a private copy of the data. An order placed on one phone is **not** seen in the back office on another computer. The page files also carry all demo data, with cost prices, so real data must never go into this build.

## 4. Rules
| # | Rule | Source |
|---|---|---|
| R1 | Shop screens never show or receive cost, quantities, bins, places or another customer's data | V1 |
| R2 | Stock shows as "In stock", "Few left" (3 or fewer sellable) or "Sold out" | V1; the 3 is the orchestrator's |
| R3 | Sellable online = ready at Bhiwandi less the buffer from Policies | Founder 7.4; ADR-240 |
| R4 | The bag holds no stock. Pieces are set aside once, when payment succeeds | Founder 7.3 |
| R5 | A shop order is all or nothing: a size without enough stock refuses the whole order before anything is written. The staff form may still leave pieces waiting | Orchestrator: no overselling |
| R6 | Prices include GST and are the same as in the stores. They are worked out again when the order is placed. If the total differs from what the customer saw, the order is refused | Founder 6.7; V1 |
| R7 | Member price, early access, points and store credit need the mobile number and the code. Without the code everybody pays the guest price, and the shop never says whether a number is known | Orchestrator: protects customers' data |
| R8 | Guest checkout, prepaid, all India, no cash on delivery, delivery free | Founder 7.6, 7.11; free delivery is what orders hold today (7.5 is open) |
| R9 | No box is ticked in advance, and the shop never signs anybody up for marketing | Orchestrator; legal basis to confirm |
| R10 | No text, picture or design from another brand. Only common patterns: menu, filters, size picker, bag | Founder |
| R11 | Product claims such as "recycled" or "UV protection" are not shown until ENZI has proof | Orchestrator; legal basis to confirm |

## 5. Legal notices
Written from general knowledge. The official texts could not be opened while planning, so **every row is to confirm** with the adviser before a real launch. The page shows "To be added by ENZI" where a fact is missing; nothing is invented.

| Notice | Where | Have it? |
|---|---|---|
| Legal name, address and GSTIN of the seller | Footer, Contact | Yes, demo company record `co-in` and the Bhiwandi GSTIN |
| Customer care phone and email; name and contact of a grievance officer, with reply times | Footer, Contact | No |
| Total price with GST and delivery shown before payment | Bag, checkout | Yes |
| MRP including all taxes, generic name, size, net quantity, maker or importer with address, country of origin | Product page | MRP, name and size: yes. Net quantity: "1 piece", socks "1 pair". Maker or importer and country of origin: no |
| Delivery, return, exchange and refund terms, before purchase | Delivery and returns page, link at checkout | Partly: return days from Policies, no fee, store credit only |
| Privacy notice under the data protection law (DPDP) | Privacy, link at checkout | No; placeholder with what the demo keeps |
| Terms of sale | Terms | No; placeholder |

**Point for the adviser:** refunds are store credit only (founder 9.6). For faulty, wrong or late goods a customer may be entitled to money back. The shop states today's rule and marks it as demo text (FQ6).

Country of origin needs no code in the back office: the founder adds a field "Country of origin" in Product setup, and its key `country-of-origin` is what the product page reads.

## 6. Worked example
Guest, 27 Dec 2026, one Pace Tee Ember M and one Flex Jogger Sage M.
| | Price | GST inside | Without GST |
|---|---|---|---|
| Pace Tee, 5% | 2,499.00 | 119.00 | 2,380.00 |
| Flex Jogger, 18% (over ₹2,500 before tax) | 3,299.00 | 503.24 | 2,795.76 |
| **Total**, delivery free | **5,798.00** | **622.24** | |

- Code ENZI10: 2,249.10 + 2,969.10 = **5,218.20**, saving 579.80.
- A member after the code: 2,299 + 2,999 = **5,298.00**, GST inside 109.48 + 457.47 = 566.95.
- Placing it moves one piece of each from ready to reserved, once. The books post as for any web order; nothing new posts.

## 7. Stories and stubs
S=1, M=2, L=3. `D/` = `packages/domain/src/`, `M/` = `apps/web/src/modules/`, `S/` = `apps/web/app/(shop)/shop/`. "+ dstd" = `pnpm --filter @enzi/domain lint`; "+ std" = `pnpm --filter web lint && pnpm turbo run typecheck --concurrency=1`. Run from the worktree root under a light slot. About 10 to 20 edge tests per story. Shop code never calls `useSession`: in the shop nobody is signed in. First tool for every story: the lines named here, then the code graph.

### E29.1 What the shop may show, and the bag (M, 2)
**Files:** `D/sales/shop.ts` (new).
```ts
export type Band = "in-stock" | "few-left" | "sold-out";
export const FEW_LEFT = 3;
/** One style in one colour, with public fields only (R1). Prices are added by the web layer, which knows the offers. */
export type ShopCard = {
  styleId: string; code: string; name: string; category: Style["category"]; gender: Style["gender"];
  colour: StyleColour; launchOn?: string; band: Band;
  sizes: { size: StyleSize; skuId: string; band: Band }[];
};
export function bandOf(sellable: number): Band
/** Cards of active styles that members may buy today or earlier (`onSaleFor`), in master order, cards with stock first.
 *  Goes through the ledger once and gives the same count as `sellable(..., { channel: "online", ownerId: WEB_OWNER_ID })`. */
export function shopCards(styles: readonly Style[], movements: readonly Movement[], today: string): ShopCard[]

export type ShopFilter = { for?: "men" | "women"; type?: Style["category"]; colour?: string; size?: StyleSize; soldOut?: boolean };
/** Men and women both include unisex. A size matches only when that size has stock, unless `soldOut` is on. */
export function filterCards(cards: readonly ShopCard[], f: ShopFilter): ShopCard[]

export type BagLine = { skuId: string; qty: number };
/** Adds pieces; the same SKU stays one line. A quantity that is not a whole number above zero changes nothing. */
export function addToBag(bag: readonly BagLine[], skuId: string, qty: number): BagLine[]
/** Sets a quantity; 0 removes the line. */
export function setBagQty(bag: readonly BagLine[], skuId: string, qty: number): BagLine[]
/** The stored bag; missing or damaged text gives an empty bag. */
export function readBag(raw: string | null): BagLine[]
```
*Example:* Pace Tee Ember with 5 ready in XL and buffer 2 → 3 sellable → "few-left". Ready 2 → "sold-out".

**AC:** 1. No card carries cost, quantity, HSN or place. 2. Bands follow the buffer policy at once. 3. Stock in stores, on hold or already reserved does not count. 4. Discontinued styles never appear. A style launching on 10 Jan first appears on 8 Jan. 5. Sold-out cards are hidden unless `soldOut`. 6. Counts equal `sellable` for every seeded SKU.
**Verify:** `cd packages/domain && npx vitest run src/sales/shop --maxWorkers=1` + dstd + std
**Deps:** none.

### E29.2 Shop frame: menu, footer, bag memory (M, 2)
**Files:** `S/layout.tsx` (new), `M/shop/{shell.tsx, shop-state.tsx, legal.ts}` (new).
```ts
/** Bag and proven mobile number for all shop pages. The bag is kept in `enzi:v1:shop-bag`, so "Reset demo data" clears it. It is written with
 *  `write` from local-store, not a repository: a bag is no business record and must not fill the audit trail.
 *  The proven customer id lives in memory only, so a reload asks for the code again. */
export function ShopProvider({ children }: { children: ReactNode })
export function useBag(): { lines: BagLine[]; count: number; add(skuId: string, qty: number): void; setQty(skuId: string, qty: number): void; clear(): void }
export function useShopCustomer(): { customerId: string | null; phone: string | null; prove(phone: string, code: string): Promise<string | undefined>; forget(): void }
/** legal.ts: the facts from section 5, each a text or null. Null shows "To be added by ENZI". */
export const SHOP_LEGAL: { careEmail: string | null; carePhone: string | null; grievanceOfficer: string | null; maker: string | null }
```
- `layout.tsx` uses `AppProviders strictSession` (it loads the policies), `ShopProvider`, its own title "ENZI (demo shop)" and `robots: noindex`.
- Top strip on every page: "Demo shop. Nothing is charged or sent. Please use a made-up name, number and address."
- Header: menu button with a sheet on phones, links on wide screens, ENZI in the display font, bag with count. Footer: legal name, address and GSTIN from the records, customer care, page links.
- `prove`: checks `normalisePhone` and `DEMO_OTP`. A number we do not know gives the same answer as a known one and stays a guest.

**AC:** 1. The shop opens without signing in, and signing in or out of the console changes nothing in it. 2. The bag survives a reload; the proven number does not. 3. Full storage shows the existing message and the page goes on working. 4. A wrong code: "The code is not right". 5. Works at 360 px without sideways scrolling; the menu closes with Escape and returns the focus. 6. A second tab sees the new bag after a change.
**Verify:** `cd apps/web && npx vitest run src/modules/shop --maxWorkers=1` + std
**Deps:** E29.1, E29.5 (links).

### E29.3 Home and collection (M, 2)
**Files:** `S/page.tsx`, `S/collection/page.tsx` (new), `M/shop/{home.tsx, collection.tsx, product-card.tsx}` (new), `M/stock/images/item-image.tsx` (size `fill`).
- Home: the line "Designed to move across your day", one short paragraph from the brand document, links to Men, Women and Accessories, up to 8 cards in stock, and the three brand values: comfort, progress, considered.
- Collection: `/shop/collection?for=men&type=tops&colour=ember&size=m`. Filters open in a sheet on phones and stay in the address, so Back and sharing work. "Show sold out" is a checkbox. Sort: featured, price low to high, price high to low.
- Card: picture (or the colour swatch when there is none), name, colour, price. When an offer lowers the price, the MRP is struck through beside it.

**AC:** 1. With today's demo data, Men shows 9 cards, Women 8, Accessories none with "Nothing here right now" and a link back. 2. Unknown filter values in the address are ignored. 3. Shift Hoodie shows ₹3,599.20 with MRP ₹4,499 while its price drop runs. 4. Every card is one link with a readable name. 5. Pictures load under the Pages base path.
**Verify:** `cd apps/web && npx vitest run src/modules/shop src/modules/stock/images --maxWorkers=1` + std
**Deps:** E29.1, E29.2, E29.5.

### E29.4 Product page (M, 2)
**Files:** `S/product/page.tsx`, `M/shop/product.tsx` (new), `packages/ui/src/components/option-picker.tsx` (new) with its export and `CATALOG.md` entry.
```tsx
/** One choice from a few, at least 44 px high. An option can be off (still readable, with the reason in its name) and can show a swatch. */
export function OptionPicker(p: { label: string; options: { value: string; label: string; swatch?: string; off?: string }[]; value: string | null; onValueChange(v: string): void }): JSX.Element
```
- `/shop/product?style=pace-tee&colour=ember`. An unknown style: "We could not find this product." An unknown colour: the first colour.
- Picture, name, price "incl. of all taxes", colour picker, size picker with sold-out sizes off, "Few left" when true, "Add to bag".
- When the chosen colour is sold out in every size: up to 3 similar products from `similarInStock`, for the first size (founder 9.12).
- Details: fabric, composition, fit, stretch, and the required product facts from section 5. Never cost, brand claims or `sustainability` (R11).

**AC:** 1. No size chosen: "Choose a size", nothing added. 2. A sold-out size cannot be chosen by mouse or keyboard. 3. Changing the colour keeps the size when it is in stock there, else clears it. 4. A style in early access says "Members only until ..." and a guest cannot add it. 5. Adding is announced and the count changes. 6. Country of origin shows the field's value, else "To be added by ENZI".
**Verify:** `cd packages/ui && npx vitest run --maxWorkers=1 && cd ../../apps/web && npx vitest run src/modules/shop --maxWorkers=1` + std
**Deps:** E29.3.

### E29.5 Bag total and shop order rule (M, 2)
**Files:** `M/shop/quote.ts` (new), `M/selling/orders/data.ts:122-222` (`useCreateOrder`), `apps/web/src/shell/links.ts` (shop addresses).
```ts
/** What the customer pays today: net prices from `priceWebLines`, and the GST inside them. */
export type Quote = {
  lines: { skuId: string; name: string; colour: string; size: string; qty: number; unitPrice: number; listPrice?: number; offer?: string; problem?: string }[];
  total: number; saved: number; gst: number | null; codeProblem?: string;
};
export function quoteBag(bag: readonly BagLine[], i: { styles; promos; movements; hsnCodes; today: string; customer?: Customer; code?: string }): Quote

/** orders/data.ts. The body of useCreateOrder moves to `create(input, by, shop?)`; the staff form passes its user and no shop terms. */
export type ShopTerms = { verified: boolean; expectedTotal: number };
export function useShopCheckout(): (input: NewOrder, terms: ShopTerms) => Promise<Outcome>
```
Steps of `quoteBag`: 1. A SKU that is gone or discontinued gets a problem and does not count in the total. 2. Prices with member and birthday only when `customer` is given (R7). 3. GST per line in paise, with `ruleOn` and `rateFor` and the same rounding as `tax-invoices/data.ts` `build`. A code without a rate gives `gst: null`, shown as "Prices include GST". 4. Pieces above sellable: a problem without the exact number.
Extra steps in `create` when `shop` is given, all inside the existing `inLine` queue, on fresh reads, before any write: 1. member = the customer is a member **and** `verified`. 2. Points or credit without `verified` are refused. 3. Every style is active. 4. Pieces per SKU, added up over all lines, are within `sellable`. 5. The new total equals `expectedTotal` to the paisa. The movements are recorded by "Website".

**AC:** 1. All figures of section 6 are exact. 2. Two orders at the same moment for the last sellable piece: one succeeds, the other is refused and leaves no order, movement, customer, point or message. 3. Three Pace Tees use "buy 2 get 1": 4,998.00. 4. A member's number without the code pays the guest price. 5. An offer that ends between bag and payment refuses the order. 6. The staff form and the exchange after a return behave exactly as before, waiting lines included. 7. Buffer changed to 5: the shop uses it at once.
**Refuses when:** "Pace Tee, Ember, M has just sold out. Nothing was charged." / "We have fewer than 4 of Pace Tee, Ember, M." / "A price changed while you were shopping. Please check your bag." / "Enter the code for your mobile number to use points or store credit."
**Verify:** `cd apps/web && npx vitest run src/modules/shop src/modules/selling/orders src/modules/selling/customer-returns src/modules/selling/membership-policies --maxWorkers=1` + std
**Deps:** none (`BagLine` is `{ skuId; qty }`). If E35.5 is merged first, points use `usablePoints`.

### E29.6 Bag and checkout (L, 3)
**Files:** `S/bag/page.tsx`, `S/checkout/page.tsx`, `M/shop/{bag.tsx, checkout.tsx, member-box.tsx}` (new).
- Bag: lines with picture, size, quantity with minus and plus, remove, offer name, problems beside the line. Total, "You save", "Includes GST of", "Delivery: free". Checkout is off while a line has a problem.
- Checkout on one page: mobile number, name and address (states from `STATE_ABBRS` with `STATE_NAMES`), offer code, payment way (UPI, card, net banking, wallet), summary, links to terms, returns and privacy.
- Member box: "Member? Get your prices." Number, then "Demo: no message is sent. Your code is 246810." After that: member prices, "Use my store credit" and "Use my points", each a checkbox for as much as fits, credit first.
- The button says "Pay ₹5,798 (demo)"; under it: "No money is taken. There is no card or UPI form here." No field for card, UPI or bank details exists.
- After success the bag is emptied and the order page opens.

**AC:** 1. A double click places one order. 2. After a refusal the bag and the form stay filled in, and the message gets the focus. 3. Each missing or wrong field has its own message (10 digits, 6-digit PIN). 4. Credit larger than the total uses only the total; then "Nothing left to pay". 5. Changing the mobile number after the code removes member prices, points and credit. 6. An empty bag cannot reach checkout. 7. No box is ticked in advance. 8. The guest's number is never shown as known or unknown.
**Verify:** `cd apps/web && npx vitest run src/modules/shop --maxWorkers=1` + std
**Deps:** E29.2, E29.5.

### E29.7 Order confirmation and tracking (M, 2)
**Files:** `D/sales/shop-order.ts` (new), `S/order/page.tsx`, `S/track/page.tsx`, `M/shop/order.tsx` (new).
```ts
export type ShopStep = "confirmed" | "packing" | "on-the-way" | "delivered" | "cancelled";
/** The order in customer words. From `orderStatus`: paid, reserved, waiting → confirmed; picked, packed → packing; partly-shipped, shipped → on the way.
 *  Leaves out phone, name, street, customer id, bins and gateway reference. */
export function shopOrderView(order: Order, shipments: readonly Shipment[]): {
  number: string; placedAt: string; step: ShopStep; partly: boolean; city: string;
  lines: { skuId: string; qty: number; cancelled: number; unitPrice: number }[];
  total: number; paid: number; storeCredit: number; points: number;
  parcels: { number: string; text: string; carrier?: string; trackingNo?: string }[];
}
/** The order with this number and mobile number, else null: one answer for a wrong number, a wrong phone or both. */
export function findShopOrder(orders: readonly Order[], customers: readonly Customer[], number: string, phone: string): Order | null
```
- Parcel texts: shipped "On the way", out-for-delivery "Out for delivery today", delivered "Delivered", undelivered "We could not deliver it. The courier will try again.", rto-in-transit and rto-received "Coming back to ENZI. Customer care will contact you."
- `/shop/order?id=`: "Thank you. Your order ENZ-100270 is confirmed." right after buying, else the state with a `Stepper`. "Demo: no message was sent."
- `/shop/track`: order number and mobile number. "Need to cancel or change a size? Contact customer care before it is sent."

**AC:** 1. An order shipped in two parcels, one still open, says "Part of your order is on the way". 2. Every shipment state has a text; the ones before shipping show no parcel. 3. A failed look-up says only "We could not find an order with this number and mobile number." 4. ` enz-100230 ` and `+91 98000-10003` are understood. 5. A step made in the back office shows after a reload. 6. An unknown id: "We could not find this order."
**Verify:** `cd packages/domain && npx vitest run src/sales/shop-order --maxWorkers=1 && cd ../../apps/web && npx vitest run src/modules/shop --maxWorkers=1` + dstd + std
**Deps:** E29.5 (links).

### E29.8 Information pages and a way in from the back office (S, 1)
**Files:** `S/info/page.tsx`, `M/shop/info.tsx` (new), `M/selling/orders/orders-list.tsx:105`.
- `/shop/info?page=delivery|returns|privacy|terms|contact`, short plain text. Return days come from `policy("selling.returnWindowDays")`. Contact shows the seller and the facts in `SHOP_LEGAL`.
- Each page starts with "Demo text. ENZI's adviser must approve it before the shop opens."
- Orders list: a link "Open the shop" beside "Record a paid web order (demo)".

**AC:** 1. Return days follow the policy at once. 2. A missing fact shows "To be added by ENZI", never an invented one. 3. An unknown page shows Contact. 4. Whoever sees the orders list sees the link.
**Verify:** `cd apps/web && npx vitest run src/modules/shop src/modules/selling/orders --maxWorkers=1` + std
**Deps:** E29.2.

### E29.9 E2e and gate (S, 1)
**File:** `apps/web/e2e/e29-customer-website.spec.ts` (new), phone size 390 x 844, clock fixed at 27 Dec 2026. A guest opens the shop, filters Men and tops, adds Pace Tee Ember M and Flex Jogger Sage M, sees 5,798.00 with 622.24 GST, and pays (demo). The founder signs in, finds the order with both pieces reserved, ships it, and the guest sees "On the way" with the tracking number. Then a member uses the code, gets 5,298.00 and pays part with store credit. Last, the buffer is raised and a sold-out size cannot be bought.
**Verify:** heavy ticket: `cd apps/web && pnpm e2e e2e/e29-customer-website.spec.ts e2e/selling-web-order.spec.ts e2e/e36-policies.spec.ts --workers=1`, then `pnpm build:pages && pnpm e2e:pages`. Then the epic gate.
**Deps:** all.

## 8. Order and balance
| Wave (no shared files inside a wave) | A | B |
|---|---|---|
| 1 | E29.1 (2) | E29.5 (2) |
| 2 | E29.7 (2) | E29.2 (2) |
| 3 | E29.3 (2) | E29.6 (3) |
| 4 | E29.4 (2) | E29.8 (1) |
| 5 | - | E29.9 (1) |

A 8, B 9 = 17. Two developers are enough: a third would wait for the frame and the order rule. Shared with other epics: `selling/orders/data.ts` (E35.5, E25+E26 uses its queue) and `links.ts` (E25). Build E29 last, as the founder ruled.

## 9. Product pictures
- **Exist:** four drawings in `apps/web/public/images/styles/`: Pace Tee Ember, Shift Hoodie Bone, Flex Jogger Sage, Arch Cap Charcoal. Other colours show a plain colour square. The PDF pages in `sources/pdf/img` are screenshots of screens, not product photos.
- **Founder supplies:** one front photo per style and colour that ENZI owns or may use, upright 4:5, at least 1,200 px wide, plain background; one wide home picture; the logo as SVG. For the 5 styles in stock that is 9 photos.
- **How they go in:** a few can be uploaded on the style page today, at most 480 px and 120 KB each, in that browser only. Photos for everybody go into `public/images/styles/` as files with a seed row, in a separate small change once they arrive.
- No stock photos and no pictures from other brands.

## 10. ADR candidates
- The demo shop is a route group in the back-office app that shares its browser data. With a server it becomes its own app, fed only by public fields (`ShopCard`, `shopOrderView`).
- A shop order is all or nothing and checks the total the customer saw. Only staff can record an order that waits for stock.
- Member prices, points and store credit in the shop need a proven mobile number. The shop never tells whether a number is known.
- Payment, code, messages and courier are stubs that say so on screen, and the shop has no field for payment details.

## 11. Questions for the founder
| # | Question | Default |
|---|---|---|
| FQ1 | May the demo shop be public next to the back-office demo? | Yes, with the demo strip and hidden from search engines |
| FQ2 | Only 5 styles can be bought online today. Add demo stock for more? | No. Sold-out items stay hidden; you can add stock with Opening stock. Seeding more would change many checked figures |
| FQ3 | Delivery charge? | Free, as orders hold today |
| FQ4 | May customers cancel or change a size themselves until dispatch (your answer 7.8)? | Later, with the server; until then through customer care |
| FQ5 | Joining the membership on the website? | Later; existing members can use their benefits |
| FQ6 | Adviser: refund as store credit only, also for faulty goods? | Show today's rule as demo text; decide before launch |
| FQ7 | Customer care phone and email, grievance officer, maker or importer, country of origin? | "To be added by ENZI" until you send them |
| FQ8 | Photos, home picture and logo? | Drawings and colour squares until you send them |
| FQ9 | Fonts and colours: the older system names Sora for headings, our design system uses Bricolage Grotesque | Keep the back office's fonts and colours |
| FQ10 | Mention the group company on the shop? | No, only the seller's legal name |

FQ6 and FQ7 must be settled before a real launch. Nothing else here is costly to change later.

## 12. Risks
- Visitors may type real details into a public demo. The strip and the texts ask them not to, and the data stays in their browser.
- Two tabs of one browser do not share the order queue. The ledger still refuses stock below zero, but the buffer can be used up and an order number can repeat. A server solves both.
- If staff are signed in to the console in the same browser, the change history names that person for a shop order. The stock movements say "Website".
- The shop loads the back office's demo data (about 550 KB of sales and stock seed files before compression), so the first visit on a slow phone may take a while. Measure it in E29.9 and report it.
- "Out for delivery" and "Delivered" appear only when staff press the step.
