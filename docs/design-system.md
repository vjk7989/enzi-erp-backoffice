# ENZI back-office — design system

Source: the client's console screens (`sources/pdf/img/console-p01…p15.png`) and the Selvedge pack (`selvedge-p13…p21.png`). Colours were sampled from the pixels; sizes were measured on the 1200 px-wide renders, which are 1 px = 1 CSS px. Tokens are in `docs/design-tokens.css` (a proposal to port into `packages/ui/src/styles/tokens.css`).

Where the screens and this document disagree, the screens win unless the line is marked **[AA]**, which means the value was changed on purpose for contrast.

The design idea in one line: charcoal, ivory, and one orange signal for the one thing to do next.

---

## 1. Colour

### 1.1 Core

| Token | Hex | OKLCH | Used for |
|---|---|---|---|
| `--background` | `#f4f0e7` | `0.956 0.013 87` | Ivory page |
| `--card` / `--popover` | `#fefdf9` | `0.994 0.005 95` | Cream cards, inputs, search box, sheet, active segment |
| `--foreground` | `#141311` | `0.187 0.004 85` | Ink: text, default progress fill, active chip, dark button |
| `--primary` | `#f16029` | `0.668 0.190 39` | Orange button, count badge, current wizard step |
| `--primary-hover` | `#e0531c` | `0.625 0.187 39` | Hover and pressed |
| `--primary-foreground` | `#141311` | `0.187 0.004 85` | Label on orange. Ink, not white |
| `--primary-text` | `#a44a22` | `0.518 0.130 43` | Eyebrow, orange links, back link **[AA]** (sampled `#ac4f27`) |
| `--muted` / `--secondary` / `--accent` | `#ede7db` | `0.929 0.017 85` | Table header fill, fact cells, neutral pill, kbd, footer strip, hover fill |
| `--muted-foreground` | `#666259` | `0.497 0.015 87` | Subtitle, meta, table header text **[AA]** (meta sampled `#747068`) |
| `--border` | `#e1ded5` | `0.900 0.013 92` | Hairlines, row rules, chip border |
| `--border-strong` | `#b6b3ac` | `0.767 0.010 87` | Outline-button border |
| `--input` | `#8a8377` | `0.613 0.020 81` | Input border **[AA]** (sampled `#b9b1a8`) |
| `--ring` | `#1b5aa1` | `0.468 0.131 255` | Focus ring (the screens show a blue ring on the search box) |
| `--track` | `#e4ded2` | `0.902 0.017 85` | Progress track, segmented-control track, upcoming step |
| `--attention` | `#fbe3d7` | `0.932 0.031 48` | Salmon: Pavii card, attention KPI tile, selected stock card |
| `--highlight` | `#f6e7be` | `0.930 0.056 90` | Amber cell: difference, out of tolerance, warning KPI cell |
| `--highlight-row` | `#fdf6e6` | `0.974 0.022 87` | Whole-row warning tint (returned order) |

### 1.2 Sidebar and ink surfaces

| Token | Hex | OKLCH | Used for |
|---|---|---|---|
| `--sidebar` / `--ink` | `#141311` | `0.187 0.004 85` | Sidebar, hero card, login left half, dark button |
| `--sidebar-card` / `--ink-raised` | `#1b1a16` | `0.217 0.008 95` | User card; table and input inside the Pavii panel |
| `--sidebar-accent` / `--ink-accent` | `#2a2722` | `0.274 0.010 81` | Active or hover nav item, sidebar avatar, hero bar track |
| `--ink-elevated` | `#292824` | `0.276 0.007 95` | Pavii panel body |
| `--sidebar-accent-foreground` / `--ink-foreground` | `#f3efe7` | `0.953 0.011 85` | Active item text, brand, text on ink |
| `--sidebar-foreground` | `#d5d0c4` | `0.858 0.017 88` | Idle item text and icons |
| `--sidebar-muted-foreground` / `--ink-muted` | `#a9a298` | `0.715 0.016 77` | Group labels, location, role, labels on ink |
| `--ink-fill` | `#d6d0c4` | `0.859 0.018 85` | Bar fill on the hero card |
| `--ink-success` | `#5bc68a` | `0.748 0.133 156` | "+12% on March" on the hero card |

On ink, orange (`--primary`) is the eyebrow colour ("SALES THIS MONTH", "PAVII"): 5.70:1.

### 1.3 Status

Pills are a soft fill with dark text of the same hue. Solid colours are for bars, top borders and inline text.

| Tone | Fill | Text **[AA]** | Solid (bar, border, inline text) | Means |
|---|---|---|---|---|
| amber | `#f6e7be` `0.930 0.056 90` | `#7a5000` `0.467 0.099 74` | `--warning` `#895a00` `0.507 0.107 74` | Held, short, partly received, running low, difference to resolve |
| green | `#d8eee1` `0.929 0.029 160` | `#1a6a41` `0.466 0.101 156` | `--success` `#1a7043` `0.484 0.108 155` | Passed, ready, balanced, delivered, released, open |
| blue | `#dbe7f7` `0.924 0.025 256` | `#225f9e` `0.479 0.119 252` | `--info` `#1b5aa1` `0.468 0.131 255` | On the way, quotes in, in progress, picking, packed, agreed |
| red | `#f6d8d6` `0.907 0.034 22` | `#a82a1b` `0.484 0.165 31` | `--destructive` `#b72518` `0.507 0.184 30` | Urgent, out, damaged, rejected |
| neutral | `#ede7db` `0.929 0.017 85` | `#565249` `0.440 0.015 87` | — | Paid, requested, confirmed, closed |
| ink | `#141311` | `#f3efe7` | — | Tier badge ("Stride") |

Sampled pill text was `#895b0b`, `#23754d`, `#2968aa`, `#b43323`: all between 4.57 and 4.79, so each was darkened one step for margin.

### 1.4 Progress

Track `--track` `#e4ded2`. Fill is ink `#141311` by default. Tones: `success`, `warning`, `primary` (orange, the current "today" segment). On ink: track `#2a2722`, fill `#d6d0c4`.

### 1.5 Fabric swatches

Data colours. Never use them for UI state.

| Name | Token | Hex | OKLCH |
|---|---|---|---|
| Ember | `--swatch-ember` | `#b4592d` | `0.567 0.131 45` |
| Bone | `--swatch-bone` | `#e8e0d3` | `0.909 0.020 80` |
| Charcoal | `--swatch-charcoal` | `#3a3732` | `0.338 0.010 81` |
| Sage | `--swatch-sage` | `#8a9982` | `0.664 0.037 135` |
| Navy | `--swatch-navy` | `#27314a` | `0.316 0.047 267` |
| Stone | `--swatch-stone` | `#a29e93` | `0.699 0.016 90` |

Colours come from the style record in production (a hex per colourway); these six are the seed values. Bone on a cream card is nearly invisible, so every swatch gets a 1 px inset ring of `oklch(0.187 0.004 85 / 0.08)`.

### 1.6 Dark mode

Not now. Every console screen is light. Delete the `.dark` block and the `@custom-variant dark` line (YAGNI). The dark sidebar, hero card and Pavii panel are fixed ink surfaces, built with the `--ink-*` tokens. The POS and handheld designs (Selvedge p17–18) are charcoal-first, but they are separate apps in later phases; the ink tokens are the starting palette when that work begins.

---

## 2. Typography

### 2.1 Families (all on Google Fonts, loaded with `next/font/google`)

| Role | Family | Weights | CSS variable |
|---|---|---|---|
| Display: titles, card and section titles, KPI numbers, buttons, brand | **Bricolage Grotesque** (variable) | 600, 700, 800 | `--font-bricolage` |
| UI and body: nav, body, meta, tables, pills, labels | **Manrope** (variable) | 400, 500, 600, 700 | `--font-manrope` |
| Mono: IDs, table numbers, amounts, dates and times in logs | **IBM Plex Mono** | 400, 500, 600 | `--font-plex-mono` |

```ts
import { Bricolage_Grotesque, Manrope, IBM_Plex_Mono } from "next/font/google";
export const display = Bricolage_Grotesque({ subsets: ["latin"], variable: "--font-bricolage", display: "swap" });
export const sans = Manrope({ subsets: ["latin"], variable: "--font-manrope", display: "swap" });
export const mono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-plex-mono", display: "swap" });
// <html className={`${display.variable} ${sans.variable} ${mono.variable}`}>
```

The body face in the screens is Manrope. The headings match Bricolage Grotesque at heavy weight. The mono in the renders looks like a system typewriter fallback; IBM Plex Mono is the closest free face with the same slab feel and a slashed zero. JetBrains Mono is the fallback choice if Plex reads too light. Check that `₹` and `−` (U+2212) render in all three before sign-off.

### 2.2 Scale

| Style | Font | Size / line | Weight | Tracking | Colour | Tailwind |
|---|---|---|---|---|---|---|
| Page title | display | 36 / 40 | 800 | −0.02em | foreground | `font-display text-4xl font-extrabold tracking-tight` |
| Detail title (PO, QC) | display | 32 / 36 | 800 | −0.02em | foreground | `text-[2rem]` |
| Eyebrow | sans | 11 / 16 | 700 | +0.08em, uppercase | primary-text | `text-[11px] font-bold uppercase tracking-[0.08em]` |
| Subtitle | sans | 15 / 22 | 400 | 0 | muted-foreground | `text-[15px]` |
| Card headline (task) | display | 22 / 28 | 700 | −0.01em | foreground | `text-[22px] font-bold` |
| Section title | display | 16 / 22 | 600 | −0.005em | foreground | `text-base font-semibold` |
| Row title | display | 14 / 20 | 600 | 0 | foreground | `text-sm font-semibold` |
| Body | sans | 14 / 21 | 400 | 0 | foreground | `text-sm` |
| Small / meta | sans | 12 / 16 | 400 | 0 | muted-foreground | `text-xs` |
| Table header | sans | 12 / 16 | 500 | 0, sentence case | muted-foreground | `text-xs font-medium` |
| Table cell | sans | 13.5 / 20 | 400 | 0 | foreground | `text-[13.5px]` |
| Mono number | mono | 13 / 20 | 600 in tables, 400 in logs | 0 | foreground | `font-mono text-[13px] font-semibold tabular-nums` |
| Mono ID | mono | 11.5 / 16 | 500 | 0 | muted-foreground | `font-mono text-[11.5px]` |
| KPI number | display | 28 / 32 | 800 | −0.02em | foreground | `text-[28px] font-extrabold` |
| KPI number, hero | display | 44 / 48 | 800 | −0.02em | ink-foreground | `text-[44px]` |
| KPI strip number | display | 20 / 24 | 700 | −0.01em | foreground | `text-xl font-bold` |
| Nav item | sans | 14 / 20 | 500, 600 when active | 0 | sidebar-foreground | |
| Nav group label | sans | 11 / 16 | 600 | +0.08em, uppercase | sidebar-muted-foreground | |
| Button | display | 13.5 / 20 | 600 | 0 | | |
| Pill | sans | 11.5 / 16 | 600 | 0 | | |
| Brand "ENZI" | display | 18 / 20 | 800 | +0.12em | ink-foreground | |

### 2.3 Numbers

- `font-variant-numeric: tabular-nums slashed-zero` on all mono text and on any numeric column. KPI numbers in the display face use `tabular-nums` too.
- Numeric table columns are right-aligned and mono. Units stay in the same cell after one space: `1,200 m`, `224 pcs`, `8 h`.
- Rupees use Indian grouping with no decimals: `₹1,12,460`, `₹3,74,400`. Use `new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 })`.
- Large figures on KPI tiles use lakh and crore, with a space before the unit: `₹38.6 L`, `₹56 L`, `₹1.84 Cr`, `₹2.40 Cr`. Rule: from ₹1,00,000 use L with at most one decimal and no trailing zero; from ₹1,00,00,000 use Cr with exactly two decimals. `Intl` compact notation prints `₹38.6L` with no space, so write one helper, `formatINRCompact`, in `packages/ui` and use it everywhere.
- Tables and anything a person reconciles show the full figure, never L or Cr.
- Other currencies use the ISO code and Western grouping: `SGD 186,400`. Rates have two decimals: `₹62.10`.
- Negative numbers use the real minus sign `−` (U+2212): `−120 m · ₹37,440`.
- Plain counts over 999 use Western grouping: `3,140`, `1,152 pcs`.

---

## 3. Spacing, radius, shadow, density

Base unit 4 px. The screens are dense but airy: small type, generous card padding.

| Thing | Value |
|---|---|
| Sidebar width | 208 px (`13rem`), fixed, full height |
| Top bar height | 60 px, sticky, same ivory as the page, no border |
| Page padding | 40 px left and right; 24 px between top bar and eyebrow; 48 px at the bottom |
| Content max width | 1440 px |
| Header to first card | 20 px |
| Grid gap between cards | 14 px (use `gap-3.5`) |
| Card padding | 16 px on KPI tiles; 20–24 px on content cards |
| Card radius | 10 px (`rounded-lg`, with `--radius: 0.625rem`) |
| Button and input radius | 6 px (`rounded-sm`) |
| Nav item, segmented track, fact-cell group radius | 8 px (`rounded-md`) |
| Pill, size cell, kbd radius | 4 px (`rounded-pill`) |
| Filter chip, avatar, progress bar | fully round |
| Control height | 36 px default; 40 px large (login, sheet footer); 32 px small |
| Button padding | 14 px sides; 18 px on large |
| Pill | 20 px high, 6 px side padding |
| Filter chip | 28 px high, 12 px side padding |
| Table header row | 32 px |
| Table body row | 36 px single line; 56 px two lines; cell padding 16 px sides |
| Nav item | 34 px high, 12 px side padding, 2 px gap; icon 16 px, 10 px from the label |
| Progress bar | 4 px (inline, stepper = 3 px), 6 px (card), 8 px (QC split bar) |
| Right sheet | 368 px; Pavii panel 384 px |

Shadows (cards have no border; the shadow is the edge):

- `--shadow-card`: every resting card, table container, KPI tile.
- `--shadow-raised`: the one card that carries the decision (task card, selected-style panel, the "decide" card on PO and Money).
- `--shadow-panel`: right sheet and Pavii panel.

Only one raised card per page region. That is how the eye finds the next action.

---

## 4. Layout shell

```
┌──────────┬───────────────────────────────────────────────┐
│ Sidebar  │ Top bar: [search …………… /]        ● Online · all saved │
│ 208 px   ├───────────────────────────────────────────────┤
│ ink      │ ‹ Back link                                   │
│          │ EYEBROW                                       │
│          │ Page title                  [segmented] [action] │
│          │ Subtitle sentence                             │
│          │ content                                       │
└──────────┴───────────────────────────────────────────────┘
```

### 4.1 Sidebar (shadcn `Sidebar`, `collapsible="offcanvas"` below 1024 px)

Top to bottom, 12 px side padding:

1. **Brand row**, 60 px high. "ENZI" wordmark on the left. Location label on the right ("Head office", "Bhiwandi"): 12 px, sidebar-muted-foreground. The location is the person's working place, not a switcher, unless they have more than one.
2. **User card**. Fill `--sidebar-card`, radius 8 px, padding 10 px. Avatar 28 px round, fill `--ink-accent`, initials 11 px bold. Name 14 px semibold in ink-foreground. Role 12 px in sidebar-muted-foreground ("Founder and owner"). Click opens a menu with Sign out.
3. **Top items**, no group label. "Today" (or "Cockpit" for the owner) and "Needs attention". Today carries the **count badge**: 18 px square-ish, radius 4 px, orange fill, ink text, 11 px bold, right-aligned.
4. **Groups**, each with an uppercase label, 20 px above and 8 px below: PRODUCT, BUYING AND MAKING, SELLING, COMPANY. Groups and items are filtered by role; an empty group is not shown.
5. **Item states**. Idle: text and icon `--sidebar-foreground`. Hover: fill `--sidebar-accent`. Active: fill `--sidebar-accent`, text `--sidebar-accent-foreground`, weight 600, `aria-current="page"`. No left bar, no orange.
6. **Settings** sits alone at the bottom of the list with 16 px above it (pin it to the bottom with `mt-auto` on tall screens). Only roles with access see it.

### 4.2 Top bar

- **Search box**, left, 490 px wide, 36 px high, cream fill, 1 px `--border`, radius 8 px. Search icon 16 px on the left. Placeholder "Find a style, an order, a person — or ask Pavii" in muted-foreground. On the right a `/` key hint: 18 px box, `--muted` fill, radius 4 px, mono 11 px.
- Pressing `/` anywhere focuses it. Focus shows the 2 px `--ring`. Typing a question and pressing Enter opens the Pavii panel with the question shown in the box. Use shadcn `Command` in a popover for record results.
- **Save state**, right: a 6 px green dot and "Online · all saved" in `--success`, 12 px semibold. Other states: "Saving…" (muted), "Offline · 3 changes waiting" (amber). It is a live region (`role="status"`).

### 4.3 Page header

- **Eyebrow**: the nav group ("PRODUCT", "SELLING"), or the date on Today ("TUESDAY 13 APRIL"), or the step ("OPEN A NEW STORE · STEP 6 OF 7").
- **Title**: the page name ("Stock") or a plain statement ("Everything in motion"). On Today it greets: "Good afternoon, Aditi".
- **Subtitle**: one sentence saying what needs attention now. "Pace Tee in Ember and Shift Hoodie in Bone need attention."
- **Right side**, bottom-aligned with the subtitle: optional SegmentedControl for views, then at most one primary or outline action ("Open a new store", "Arrange tiles").
- **Detail pages** replace the eyebrow with a mono ID and a StatusPill on one line (`PO-IN-000212` · Partly received). Actions sit to the right of the title: one outline button, one destructive-text button.

### 4.4 Back link

Above the header, 12 px below the top bar. A 14 px `ChevronLeft` and the parent trail, underlined, in `--primary-text`, 13 px medium: "‹ Buying · Purchase orders". It is one link to the parent list, not a multi-level breadcrumb.

### 4.5 Login

Two halves. Left: ink background with the neon-sign photograph inset 20 px, radius 12 px, and a caption below. Right: ivory, a 334 px form column. Labels above inputs, a large full-width primary button, then the six-digit code cells (shadcn `InputOTP`, cells 50 × 44 px, `--muted` fill).

---

## 5. Components

All live in `packages/ui`. "shadcn" names the primitive to start from.

| Component | shadcn base | Anatomy | Variants and rules |
|---|---|---|---|
| **Button** | `Button` | Label in display 600; optional 16 px leading icon | `primary`: orange fill, ink label, hover `--primary-hover`. `outline`: cream fill, 1 px `--border-strong`, hover `--accent`. `ghost`: no fill, ink label, optional icon ("Later today", "Trace"). `link`: `--primary-text`, underlined ("Plan a transfer ›", "Open the April run"). `destructive`: red text only, no fill ("Cancel the remainder", "Reject"); confirm in a dialog. `dark`: ink fill, ivory label ("Pay with April payroll"), for a positive action that is not the page's single orange one. Sizes `sm` 32, `default` 36, `lg` 40. One `primary` per page region |
| **StatusPill** | `Badge` | Text only, 20 px high, radius 4 px | `tone`: amber, green, blue, red, neutral, ink. Map record states to tones in one file (`status-tones.ts`); pages never pick a colour. Text is the state in words ("Short by ₹120"), never colour alone |
| **CountBadge** | `Badge` | Number, orange fill, ink text, radius 4 px | Sidebar "Today", "Needs you 3" |
| **SegmentedControl** | `Tabs` (`TabsList`, `TabsTrigger`) | Track `--track`, 3 px padding, radius 8 px; active segment cream with `--shadow-card`, radius 6 px, 12.5 px semibold | Switches views of the same page. Two to five options |
| **FilterChips** | `ToggleGroup type="single"` | Round chips, 28 px. Active: ink fill, ivory text. Idle: cream fill, 1 px `--border` | Filters a list by place or state. A text-only variant on the right ("All · Tops · Bottoms · Running low") uses weight for the active one |
| **KpiTile** | `Card` | Label 12 px muted, number in KPI style, one meta line | Meta line tone: muted, success, warning. Number can be warning colour. Optional sparkline or progress bar. `attention` variant: salmon fill |
| **KpiStrip (pipeline)** | `Card` ×n in a grid | Seven equal tiles, each with a 3 px top border | Top border tone by stage type: info (in motion), warning (a check stage), success (sellable). The stage that needs someone gets the salmon fill and an amber meta line. Tiles are links that filter the table below |
| **FactRow** | — (divs) | Two to six `--muted` cells joined in one rounded group, 2 px gaps. Label 12 px muted, value mono 600, optional sub-line | One cell can be `highlight` (amber). Used for Ordered / Received / Short by, "On shift now", "Moving through the chain" |
| **TaskCard** | `Card` | Header row: StatusPill, mono ID link, and "Decide by 18:00" right-aligned. Headline. Two-line explanation. FactRow. Actions: one primary, one outline, one ghost "Later today". PaviiHint strip at the bottom | Raised shadow. The deadline turns `--warning` on the record's own page ("Decide by 18:00 today"). Exactly one open TaskCard at a time on Today |
| **ListRow** | `Card` as a link | StatusPill, title (row title style), meta line (ID · day), `ChevronRight` 16 px on the right | Whole row is the link. 72 px high. Hover: `--shadow-raised`. Variant with avatar and trailing value ("8 h") |
| **DataTable** | `Table` + TanStack Table | Container is a card. Header row `--muted` fill, 32 px, sentence-case labels. Rows separated by 1 px `--border`. Optional footer row in `--muted` ("Opening stock 120") and a caption line below ("Open orders, newest first · as of 15:20") | Numeric columns right-aligned mono 600. First column can hold a Swatch plus a two-line title. `highlight` cell: amber fill, `--status-amber-foreground` text. `highlight` row: `--highlight-row` with an explanation line under the item. Row click opens the record |
| **Stepper (lifecycle)** | — (`ol`) | Equal segments, 3 px bars, 4 px gaps, label below in 12 px | Done: ink bar, muted label. Current: `--warning` bar and label when the state needs attention, otherwise ink bar and bold label. Upcoming: `--track` bar, muted label. Wizard variant: current step is orange. Mark the current item `aria-current="step"`. Below 768 px show "Step 6 of 7" and the current label only |
| **DetailPanel (key–value)** | `Card` + `dl` | Two columns: label 13.5 px muted (96 px wide), value in foreground | Values can be links (`--primary-text`), mono amounts, or pills. One raised panel beside a decision card, or inline under a rule |
| **HistoryTimeline** | — (`ol`) | Title "History". Each entry: mono date-time on the left ("13 Apr 09:30", 11.5 px, muted, 96 px wide) and a sentence on the right. Entries separated by 1 px `--border` | Newest first. No dots or lines. Same pattern for "Coming up this week" (mono weekday) and the customer's order history (date · channel · sentence · trailing pill) |
| **DoneList** | — (`ul`) | Green `Check` 16 px, sentence, time below in meta | "Done today" |
| **SizeGrid** | — (grid) | Six cells XS–XXL, each 28 × 34 px, radius 4 px, `--muted` fill: size label 10 px muted on top, count mono 600 below | Cell states: `low` = amber fill and amber text; `out` = red fill, text "Out" in red; normal. Table form (Selvedge p14): sizes are columns, a low cell gets an amber fill and a small corner mark, so colour is not the only cue. Editable form (opening stock): each cell is a 44 × 30 px number input, mono, centred |
| **ProgressBar** | `Progress` | Track and fill, fully round | `tone`: ink (default), success, warning, primary. `size`: 3, 4, 6, 8 px. Segmented form for Today ("2 done · 0 for later · 4 to go": ink done, orange current, track remaining) and split form for QC (green released, amber held). Always paired with the figures in text |
| **Swatch** | — (span) | Rounded square with the inset ring from 1.5 | Sizes: 16 px (table, radius 4), 28 px (table lead and panel, radius 6), tile (stock card image area, 3:1.65, radius 6). `aria-hidden`; the colour name is always in the text beside it |
| **StockCard** | `Card` | Swatch tile with an optional StatusPill overlaid top-left, style name, "Ember · ₹2,499 · 83 ready", SizeGrid | Selected or needs-attention: salmon fill. Click selects and fills the side panel |
| **Stepper control (quantity)** | — (`Button` ×2 + input) | `--muted` track, minus, mono number, plus; 36 px high | Minus is disabled at 0. Buttons have `aria-label` "One fewer" and "One more" |
| **PaviiHint** | `Alert` | Orange sparkle icon 14 px, bold "Pavii:", one sentence | On a card: ivory fill. On the page: salmon fill. One sentence of context with numbers, never an instruction |
| **PaviiCard ("Pavii noticed")** | `Card` | Salmon fill, eyebrow "PAVII NOTICED" with sparkle, a three-line statement in section-title size, one link action | Cockpit only. One at a time |
| **PaviiPanel** | `Sheet side="right"` | 384 px, `--ink-elevated`. Header: sparkle, "Pavii", close. The question right-aligned. Eyebrow "PAVII" in orange. Answer sentence with the key fact in bold. Small table on `--ink-raised` (mono numbers; "Out" in red, low counts in amber). Source line with "See the records" link. One primary button. Note under the button saying what it opens. Footer: suggested-question chips, input with an orange send button, and the standing line "Pavii reads ENZI's records and never changes anything on its own." plus "Report a problem" | The page stays visible and usable behind it (no scrim). The primary button only opens a prefilled form; nothing changes until the person confirms there |
| **Sheet (action)** | `Sheet side="right"` | 368 px, cream, scrim over the page. Title, subtitle, rows separated by rules (label, hint, control on the right), a summary box in `--muted` with a green count line ("2 of 2 accounted for"), full-width large primary button pinned to the bottom, a note under it | For a short task that belongs to the record behind it |
| **Avatar** | `Avatar` | Initials, round | 28 px on ink (sidebar), 28 px light (`--muted` fill, in lists), 52 px ink (profile header) |
| **PhotoTile** | `AspectRatio` | `--muted` placeholder, radius 8 px, small amber label bottom-left ("Seam") | Defect photos, receipts (52 px squares) |
| **FooterStrip** | — | `--muted` fill, radius 8 px, bold label, sentence, link action on the right | "Payroll · March paid and locked · April run due 30 Apr" |
| **Form field** | `Label`, `Input`, `Select`, `InputOTP` | Label above in 13 px semibold, input 36 px, hint below in meta | Errors: red text under the field with an icon, and the border turns `--destructive` |
| **Empty state** | — | Inside the card where the list would be: one sentence in section-title size, one meta sentence, at most one outline button. No illustration | Say what is true and what to do: "Nothing needs you right now." / "Choose a style in the list to see where its pieces are." |
| **Loading state** | `Skeleton` | Skeleton blocks in `--muted` with the same sizes as the final layout: title bar, KPI tiles, five table rows | No spinners on page load. A button that is working keeps its width, shows a 14 px spinner and stays disabled. Skeletons respect `prefers-reduced-motion` |
| **Error state** | `Alert` | Red-toned pill "Could not load", one sentence, "Try again" outline button | Inline, in place of the content |
| **Toast** | `Sonner` | Ink fill, ivory text, one sentence, optional "Undo" | Confirms a saved action: "Credit note requested from Shree Textiles." |
| **Dialog (confirm)** | `AlertDialog` | Title as a question, one sentence on the effect, destructive or primary button, "Keep it" outline | Only for actions that cannot be undone |

Not shown in the screens, so not built yet: date picker, pagination, multi-select, charts beyond the sparkline. Add them when a screen needs one.

---

## 6. Voice and content

1. **Sentences, not labels.** Titles and subtitles say what is true: "The jersey from Shree Textiles arrived 120 metres short", "All four stores are open. Delhi's close yesterday was ₹120 short." Not "Shortage alert" or "Store status".
2. **One clear next action.** Each card has one orange button named for what it does to whom: "Ask Shree Textiles for a credit note", "Send 36 for rework", "Add the missing punch". Never "Submit", "OK" or "Confirm".
3. **The alternative is spelled out too**: "Accept the short delivery", "Keep the payment held". Deferral is always offered where it is safe: "Later today".
4. **Deadlines read as instructions**: "Decide by 18:00", "Decide by 18:00 today", "Due Friday", "due Thursday 15 Apr".
5. **Say what will happen before it happens**: "Nothing moves until you confirm it there." "Held pieces can only be released after a reinspection passes." "Saved to the transfer's history with your name and the reason."
6. **Numbers come with their unit and their comparison**: "1,080 of 1,200 metres", "77% of ₹2.40 Cr · ₹56 L left to place", "13 of 36 store staff".
7. **Every live figure says when it was true**: "as of 15:20".
8. **Names, not roles or systems**: "With Farah · payment held", "Divya asked · Kiran to pick".
9. **Plain words for the trade**: "Mill to customer", "Buying", "Money", "People", "Needs attention". No "procurement", "inventory", "HR module" in the interface.
10. **Sentence case everywhere.** Uppercase only for eyebrows and nav group labels (through CSS, not typed).
11. **Formats.** Time is 24-hour: `18:00`. Dates are `12 Apr`, `Thursday 15 Apr`; near dates are relative: "today 16:00", "yesterday", "Friday". The middle dot with spaces (` · `) joins facts on one line. IDs are mono and unchanged: `PO-IN-000212`, `QC-4468`, `TR-0118`, `ORD-W-10441`.
12. **Status words are states, not judgements**: "Partly received", "Passed with holds", "Received short", "Returned to origin".
13. **Pavii** gives one sentence of context with the evidence, shows where it read it, and never acts on its own.

---

## 7. Icons

`lucide-react`, stroke width 1.75, 16 px in nav and buttons, 14 px inline. Colour follows the text. Icons never stand alone without a label or an `aria-label`.

| Sidebar item | Icon | | Action | Icon |
|---|---|---|---|---|
| Cockpit | `Gauge` | | Search | `Search` |
| Today | `Sun` | | Pavii | `Sparkle` |
| Needs attention | `TriangleAlert` | | Back | `ChevronLeft` |
| Styles and sizes | `Shirt` | | Open row / link arrow | `ChevronRight` |
| Stock | `Box` | | Close | `X` |
| Mill to customer | `Route` | | Add / new | `Plus` |
| Buying | `FileText` | | Fewer / more | `Minus` / `Plus` |
| Quality | `ShieldCheck` | | Done | `Check` |
| Shipping | `Truck` | | Later today | `Clock` |
| Warehouse | `Warehouse` | | Send to Pavii | `ArrowUp` |
| Stores | `Store` | | Import a file | `Upload` |
| Orders | `ShoppingBag` | | Add a photo | `Camera` |
| Customers | `User` | | Scan | `ScanLine` |
| Money | `IndianRupee` | | Sign out | `LogOut` |
| People | `Users` | | Details (disclosure) | `ChevronRight` rotating to down |
| Reports | `ChartColumn` | | Error in a field | `CircleAlert` |
| Settings | `SlidersHorizontal` | | Arrange tiles | `LayoutGrid` |

---

## 8. Accessibility

Target: WCAG 2.2 AA. Ratios below were computed from the hex values.

| Pair | Ratio | Result |
|---|---|---|
| White on orange `#f16029` | 3.26 | **Fails.** Not used. The screens already use ink labels on orange |
| Ink `#141311` on orange `#f16029` | 5.70 | Pass |
| Ink on hover orange `#e0531c` | 4.80 | Pass |
| Orange `#f16029` as text on ivory / on card | 2.86 / 3.20 | **Fails.** Orange is never text on a light surface. It is a fill, or text on ink (5.70) |
| Eyebrow and link, sampled `#ac4f27`, on ivory / on salmon | 4.73 / 4.45 | Borderline; fails on salmon. **Changed to `#a44a22`** |
| `--primary-text` `#a44a22` on ivory / card / salmon / muted | 5.16 / 5.76 / 4.77 / 4.76 | Pass |
| Meta text, sampled `#747068`, on ivory | 4.33 | **Fails. Changed**: all muted text is `#666259` |
| `--muted-foreground` `#666259` on ivory / muted / salmon / amber | 5.34 / 4.93 / 4.94 / 4.95 | Pass |
| Pill text (adjusted) amber / green / blue / red on its fill | 5.75 / 5.42 / 5.25 / 5.22 | Pass (sampled values were 4.57–4.79) |
| Neutral pill `#565249` on `#ede7db` | above 5.3 | Pass |
| `--warning` `#895a00` on card / salmon | 5.85 / 4.84 | Pass |
| `--destructive` `#b72518` on ivory / card | 5.61 / 6.27 | Pass |
| `--success` text on ivory (sampled `#20764b`) | 4.92 | Pass |
| Sidebar idle / label on `#141311` | 12.07 / 7.35 | Pass |
| Sidebar role text, sampled `#928b81` | 5.51 | Pass, but folded into `#a9a298` for one fewer token |
| Input border, sampled `#b9b1a8`, on card | 2.0 | **Fails 3:1 for controls. Changed to `#8a8377`** (3.69 on card, 3.30 on ivory) |
| Outline-button border `#b6b3ac` on card | 2.06 | Kept. The label identifies the button, so the border is decoration |
| Progress track `#e4ded2` on card | 1.32 | Kept. The fill carries the meaning (ink 16:1) and the figures are always in text |
| Focus ring `#1b5aa1` on ivory | 6.11 | Pass |

Rules:

- **Focus**: every interactive element shows a 2 px `--ring` outline with a 2 px offset on `:focus-visible`. On ink surfaces the ring is orange (`--sidebar-ring`).
- **Colour is never the only signal.** Pills carry words, low size cells carry a corner mark or the word "Out", the highlighted difference cell carries the minus sign and amount, progress bars carry figures.
- **Target size**: controls are at least 36 px high in the console; icon-only buttons are 36 × 36 px. The quantity stepper buttons are 32 × 32 px with 4 px between them (meets the 24 px minimum).
- **Structure**: one `h1` per page (the title). Card and section titles are `h2`. The sidebar is `<nav aria-label="Main">`; the active item has `aria-current="page"`. Tables use `<th scope>` and a `<caption>` (visually hidden when the card title says the same).
- **Live updates**: the save state and toasts are `role="status"`. Errors are `role="alert"`.
- **Keyboard**: `/` focuses search; `Esc` closes the sheet or Pavii panel and returns focus to what opened it; sheets trap focus; the Pavii panel does not, because the page stays usable.
- **Motion**: transitions are 150 ms ease-out on colour and shadow only. Sheets slide for 200 ms. All of it is off under `prefers-reduced-motion`.
- **Zoom and width**: layouts hold at 200% zoom. Below 1024 px the sidebar becomes an off-canvas drawer; below 768 px card grids become one column and tables scroll sideways inside their card (Selvedge p16 shows the phone widths).

---

## 9. Open points

1. **Mono face.** The renders use what looks like a system typewriter fallback. IBM Plex Mono is the pick; JetBrains Mono is the alternative. Needs a yes from the client.
2. **Which face buttons and row titles use.** They read as Bricolage Grotesque 600 at this resolution, but could be Manrope 700. This document says display. If the first build looks heavier than the screens, switch buttons to Manrope 700.
3. **Top bar tint.** The renders show a faint darker band behind the top bar near the sidebar (`#ede6de` fading to ivory). It looks like a render artefact, so the top bar is plain ivory here.
4. **"Styles and sizes" icon.** The screen shows a hanger. `lucide-react` has no stable hanger icon across versions, so `Shirt` is used; swap if the installed version has `Hanger`.
5. **The Selvedge "as built" screens** (p13–16) differ in small ways from the console designs: underlined tabs instead of the segmented control, a bordered task list instead of one raised task card, sidebar user block at the bottom. This document follows the console designs.
