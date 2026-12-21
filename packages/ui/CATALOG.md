# @enzi/ui catalogue

Check this page before you write a component. Everything below is exported from `@enzi/ui`
(`packages/ui/src/index.ts`) unless an import path is shown. Prop names are copied from the source.

## Actions

- `Button` - the only button. Props: `variant` (primary, outline, ghost, link, destructive, dark), `size` (default, sm, lg, icon), `asChild`, `loading`.
  ```tsx
  <Button variant="outline" size="sm" loading={saving} onClick={save}>Save</Button>
  <Button asChild><Link href="/buying/suppliers/new">New supplier</Link></Button>
  ```
- `buttonVariants` - class helper when a link must look like a button and `asChild` does not fit.
  `` <a className={buttonVariants({ variant: "outline" })} href="/x">Open</a> ``
- `FilterChips` - single-choice chips for list filters. Props: `options` ({ value, label }[]), `value`, `onValueChange`, `aria-label`.
  `` <FilterChips aria-label="Status" options={chips} value={status} onValueChange={setStatus} /> ``
- `SegmentedControl` - tab-like switch between views. Props: `options`, `value`, `onValueChange`, `aria-label`.
  `` <SegmentedControl aria-label="View" options={[{ value: "a", label: "A" }]} value={v} onValueChange={setV} /> ``
- `Stepper` - lifecycle or wizard progress. Props: `steps` (string[]), `current` (index), `attention`, `variant` (lifecycle, wizard).
  `` <Stepper steps={["Draft", "Sent", "Received"]} current={1} variant="lifecycle" /> ``

## Form fields

- `Field` - label above, control, hint and error below. Props: `label`, `htmlFor`, `hint`, `error`. Wraps one control.
  `` <Field label="Supplier name" htmlFor="s-name" error={errors.name}><Input id="s-name" /></Field> ``
- `Label` - bare label; use `Field` unless you lay out the control yourself.
  `` <Label htmlFor="q">Quantity</Label> ``
- `FieldHint` - grey helper line under a control (`Field` adds it from `hint`).
  `` <FieldHint id="q-hint">Whole units only.</FieldHint> ``
- `FieldError` - red alert line (`Field` adds it from `error`).
  `` <FieldError id="q-error">Enter a quantity.</FieldError> ``
- `Input` - text input; takes all native input props.
  `` <Input id="s-name" value={name} onChange={(e) => setName(e.target.value)} /> ``
- `Textarea` - multi-line input; native props.
  `` <Textarea id="hold-reason" value={reason} onChange={(e) => setReason(e.target.value)} /> ``
- `Checkbox` - native checkbox, no `type` prop.
  `` <Checkbox aria-label="Select row" checked={on} onChange={(e) => setOn(e.target.checked)} /> ``
- `Select` - dropdown root (`value`, `onValueChange`). Built from the four parts below; put `id` on `SelectTrigger` inside a `Field`.
  ```tsx
  <Select value={kind} onValueChange={setKind}>
    <SelectTrigger id="s-kind"><SelectValue /></SelectTrigger>
    <SelectContent><SelectItem value="mill">mill</SelectItem></SelectContent>
  </Select>
  ```
- `SelectTrigger` - the closed box; `aria-label` or `id`.
  `` <SelectTrigger aria-label="Country" className="h-8 w-44"><SelectValue /></SelectTrigger> ``
- `SelectValue` - shows the chosen item inside the trigger.
  `` <SelectValue placeholder="Pick one" /> ``
- `SelectContent` - the popup list.
  `` <SelectContent>{items}</SelectContent> ``
- `SelectItem` - one option; `value` is required.
  `` <SelectItem value="all">All countries</SelectItem> ``
- `SelectFilter` - a `Select` for list filters; first item (value "all") clears it. Props: `label` (accessible name), `allLabel`, `options` (string[] or { value, label }[]), `value`, `onValueChange`, `className`.
  `` <SelectFilter label="Country" allLabel="All countries" options={countries} value={country} onValueChange={setCountry} /> ``
- `ScanField` - barcode-wedge input; Enter sends the trimmed code. Props: `label`, `onScan`, `tone` (default, error), `message`.
  `` <ScanField label="Scan a barcode" onScan={addLine} tone={bad ? "error" : "default"} message="Not found." /> ``

## Data display

- `StatusPill` - coloured state label. Props: `tone` (amber, green, blue, red, neutral, ink).
  `` <StatusPill tone={statusTone(po.status)}>{po.status}</StatusPill> ``
- `statusPillVariants` - class helper behind `StatusPill`; rarely needed.
  `` className={statusPillVariants({ tone: "green" })} ``
- `CountBadge` - small number bubble (tab or menu counts).
  `` <CountBadge>{held.length}</CountBadge> ``
- `Badge` - generic tag. Props: `variant` (default, secondary, destructive, outline), `asChild`.
  `` <Badge variant="outline">Draft</Badge> ``
- `badgeVariants` - class helper behind `Badge`.
  `` className={badgeVariants({ variant: "secondary" })} ``
- `STATUS_TONES` - the list of tone names (amber, green, blue, red, neutral, ink).
  `` STATUS_TONES.includes(tone) ``
- `statusTone` - maps a record state text ("held", "paid") to a tone; unknown is neutral. Pages never pick a colour.
  `` <StatusPill tone={statusTone("on the way")}>On the way</StatusPill> ``
- `StatusTone` - type of a tone name.
  `` const tone: StatusTone = "green"; ``
- `KpiTile` - one number with label. Props: `label`, `value`, `meta`, `metaTone` (muted, success, warning), `warn`, `attention`.
  `` <KpiTile label="Spend this year" value={formatINRCompact(spend)} meta="vs last year" /> ``
- `KpiStrip` - row container for `KpiStripItem`.
  `` <KpiStrip><KpiStripItem label="Open" value="12" tone="info" href="/buying" /></KpiStrip> ``
- `KpiStripItem` - a tile in a strip. Same props as `KpiTile` plus `tone` (info, warning, success), `href`.
  `` <KpiStripItem label="Late" value="3" tone="warning" /> ``
- `FactRow` - row of key facts (a `dl`); holds `FactCell`.
  `` <FactRow><FactCell label="Total" value={formatINR(total)} /></FactRow> ``
- `FactCell` - one fact. Props: `label`, `value`, `sub`, `highlight`.
  `` <FactCell label="Due" value="12 Jan" sub="in 5 days" highlight /> ``
- `ListRow` - one row in a short list. Props: `title`, `meta`, `pill`, `leading`, `trailing`, `href`.
  `` <ListRow href={recordHref("orders", o.id)} title={o.number} meta={o.customer} pill={<StatusPill>Open</StatusPill>} /> ``
- `ProgressBar` - single bar. Props: `value`, `max`, `tone` (ink, success, warning, primary), `size` (3, 4, 6, 8).
  `` <ProgressBar value={received} max={ordered} tone="success" /> ``
- `SegmentedProgress` - one bar split in parts. Props: `segments` ({ value, tone }[]), `total`, `size`.
  `` <SegmentedProgress total={100} segments={[{ value: 60, tone: "success" }, { value: 10, tone: "warning" }]} /> ``
- `Swatch` - colour chip. Props: `color` (name such as ember, sage), `size` (16, 28, tile).
  `` <Swatch color="sage" size={16} /> ``
- `Avatar` - initials circle. Props: `name`, `size` (28, 52), `tone` (light, ink).
  `` <Avatar name={user.name} size={28} /> ``
- `DetailPanel` - titled list of label/value pairs for a detail side column. Props: `title`, `items`.
  `` <DetailPanel title="Profile" items={[{ label: "Country", value: s.country }]} /> ``
- `HistoryTimeline` - dated activity list. Props: `title`, `entries` ({ at, text }[]).
  `` <HistoryTimeline title="History" entries={history.map((h) => ({ at: formatDateTime(h.at), text: h.text }))} /> ``
- `DoneList` - finished-work list. Props: `items` ({ text, time }[]).
  `` <DoneList items={[{ text: "Receipt posted", time: "10:42" }]} /> ``
- `PaviiHint` - assistant hint box. Props: `tone` (card, page); children.
  `` <PaviiHint tone="card">Two lines are short.</PaviiHint> ``

## Tables

- `DataTable` - the only table: sort, search, paging, loading rows, empty text, optional checkboxes. Props: `data`, `columns` (TanStack `ColumnDef[]`), `caption` (required), `onRowClick`, `searchable`, `columnFilters`, `highlightRow`, `loading`, `emptyText`, `selection` ({ selected, onChange, rowId, label, canSelect }). Column `meta`: `numeric`, `highlight`.
  `` <DataTable data={rows} columns={columns} caption={`${rows.length} suppliers`} searchable loading={isPending} /> ``
- `SimpleTable` - small read-only table for print views and summaries: no paging, search or sort. Props: `columns` ({ key, header, align ("left", "right"), className }[]), `rows` (objects by column key), `caption` (accessible name, hidden), `footer` (totals rows), `dense`.
  ```tsx
  <SimpleTable caption="Lines" columns={[{ key: "sku", header: "SKU" }, { key: "qty", header: "Qty", align: "right" }]}
    rows={lines.map((l) => ({ sku: l.sku, qty: l.qty }))} footer={[{ sku: "Total", qty: total }]} />
  ```

## Feedback

- `Skeleton` - grey loading block.
  `` <Skeleton className="h-4 w-full" /> ``
- `EmptyState` - nothing here. Props: `title`, `description`, `action`.
  `` <EmptyState title="No orders yet." description="They show here." action={<Button>New</Button>} /> ``
- `ErrorState` - load failed. Props: `message`, `onRetry`.
  `` <ErrorState message="We could not load orders." onRetry={refetch} /> ``
- `Toaster` - mount once in the app root.
  `` <Toaster /> ``
- `toast` - show a message after an action.
  `` toast(`${row.name} is saved.`); ``

## Overlays

- `Dialog` - modal root (`open`, `onOpenChange`). Parts: `DialogTrigger`, `DialogContent`, `DialogTitle`, `DialogDescription`, `DialogClose`.
  `` <Dialog open={open} onOpenChange={setOpen}><DialogContent>{body}</DialogContent></Dialog> ``
- `DialogTrigger` - element that opens the dialog.
  `` <DialogTrigger asChild><Button>Open</Button></DialogTrigger> ``
- `DialogContent` - the centred panel; has its own close button.
  `` <DialogContent>...</DialogContent> ``
- `DialogTitle` - required heading for screen readers.
  `` <DialogTitle className="font-display text-base font-semibold">Put on hold?</DialogTitle> ``
- `DialogDescription` - one-line explanation.
  `` <DialogDescription className="text-sm text-muted-foreground">Orders carry on.</DialogDescription> ``
- `DialogClose` - closes on click.
  `` <DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose> ``
- `Sheet` - right-side panel root (368 px); same shape as `Dialog`.
  `` <Sheet open={open} onOpenChange={setOpen}><SheetContent>{body}</SheetContent></Sheet> ``
- `SheetTrigger` - opens the sheet.
  `` <SheetTrigger asChild><Button variant="outline">Filters</Button></SheetTrigger> ``
- `SheetContent` - the side panel.
  `` <SheetContent><SheetTitle>Filters</SheetTitle></SheetContent> ``
- `SheetClose` - closes the sheet.
  `` <SheetClose asChild><Button>Done</Button></SheetClose> ``
- `SheetTitle` - heading of the sheet.
  `` <SheetTitle>Filters</SheetTitle> ``
- `SheetDescription` - short explanation in the sheet.
  `` <SheetDescription>Narrow the list.</SheetDescription> ``
- `ConfirmDialog` - only for actions that cannot be undone. Props: `trigger`, `title` (a question), `description`, `confirmLabel`, `cancelLabel`, `destructive`, `onConfirm`.
  `` <ConfirmDialog trigger={<Button variant="destructive">Delete</Button>} title="Delete this?" description="It cannot be undone." confirmLabel="Delete" destructive onConfirm={remove} /> ``
- `DropdownMenu` - row-action menu root.
  `` <DropdownMenu><DropdownMenuTrigger asChild><Button size="icon" variant="ghost">...</Button></DropdownMenuTrigger></DropdownMenu> ``
- `DropdownMenuTrigger` - the button that opens the menu.
  `` <DropdownMenuTrigger asChild><Button variant="outline">More</Button></DropdownMenuTrigger> ``
- `DropdownMenuContent` - the popup.
  `` <DropdownMenuContent>{items}</DropdownMenuContent> ``
- `DropdownMenuItem` - one action; `onSelect`.
  `` <DropdownMenuItem onSelect={archive}>Archive</DropdownMenuItem> ``
- `DropdownMenuLabel` - non-clickable group heading.
  `` <DropdownMenuLabel>Actions</DropdownMenuLabel> ``
- `DropdownMenuSeparator` - thin divider between items.
  `` <DropdownMenuSeparator /> ``
- `Tooltip` - hover hint. Props: `content`, one child element.
  `` <Tooltip content="Needs a PO first"><span><Button disabled>Receive</Button></span></Tooltip> ``

## Layout

- `Card` - white surface. Parts: `CardHeader`, `CardTitle`, `CardDescription`, `CardContent`, `CardFooter`.
  `` <Card><CardHeader><CardTitle><h2>Contracts</h2></CardTitle></CardHeader><CardContent>{body}</CardContent></Card> ``
- `CardHeader` - top block of a card.
  `` <CardHeader><CardTitle>Title</CardTitle></CardHeader> ``
- `CardTitle` - card heading (wrap an `h2` for the outline).
  `` <CardTitle><h2>Onboarding</h2></CardTitle> ``
- `CardDescription` - grey line under the title.
  `` <CardDescription>The founder approves first.</CardDescription> ``
- `CardContent` - card body.
  `` <CardContent>{rows}</CardContent> ``
- `CardFooter` - card bottom, for actions.
  `` <CardFooter><Button>Save</Button></CardFooter> ``
- `LinkProvider` - set once in the app so ui links use `next/link`. Props: `component`, children.
  `` <LinkProvider component={NextLink}>{children}</LinkProvider> ``
- `useLinkComponent` - gets that link component (plain `a` by default).
  `` const Link = useLinkComponent(); ``
- `LinkComponent` - type of a link component.
  `` const props: { component: LinkComponent } = { component: NextLink }; ``

## Tokens and utilities

- `cn` - join class names; later ones win on conflicts.
  `` <div className={cn("flex gap-2", active && "bg-accent")} /> ``
- `formatINR` - rupees with Indian grouping.
  `` formatINR(1234567) // rupee amount ``
- `formatINRCompact` - short rupees (lakh, crore).
  `` formatINRCompact(spend) ``
- `formatMoney` - any currency: `(amount, currency)`.
  `` formatMoney(120, "USD") ``
- `formatQty` - quantity with unit: `(qty, unit)`.
  `` formatQty(12.5, "m") ``
- `formatDate` - date from Date, string or number.
  `` formatDate(po.orderDate) ``
- `formatDateTime` - date and time.
  `` formatDateTime(entry.at) ``
- Design tokens live in `packages/ui/src/styles/tokens.css` (CSS variables). Use token classes such as `text-muted-foreground`, `bg-card`, `text-primary-text`.

## App shell blocks

Live in `apps/web`, not in `@enzi/ui`.

- `PageHeader` - page top: eyebrow, h1, subtitle, action buttons, back link. Props: `eyebrow`, `title`, `subtitle`, `actions`, `back` ({ label, href }).
  ```tsx
  import { PageHeader } from "@/src/shell/page-header";
  <PageHeader eyebrow="Buying" title="Suppliers" actions={<Button>New</Button>} back={{ label: "Back", href: "/buying" }} />
  ```
- `ReadOnlyNotice` - shown instead of a form when the role may only look. Props: `back` ({ label, href }), `description`. Also exports `READ_ONLY` (text for a toast).
  ```tsx
  import { ReadOnlyNotice, READ_ONLY } from "@/src/modules/buying/read-only"; // inside buying: "../read-only"
  if (!can("supplier.manage")) return <ReadOnlyNotice back={{ label: "Back to suppliers", href: "/buying/suppliers" }} />;
  ```
- `recordHref` - the only place record URLs are built. Also `editHref(kind, id)`.
  ```tsx
  import { editHref, recordHref } from "@/src/shell/links";
  <Link href={recordHref("suppliers", s.id)}>{s.name}</Link>
  ```
- `useSession().can` - permission check; hide or block what the role may not do.
  ```tsx
  import { useSession } from "@/src/data/session";
  const { can, user } = useSession();
  {can("supplier.manage") && <Button>New supplier</Button>}
  ```

## Recipes

Modelled on `apps/web/src/modules/buying/suppliers/`. Data hooks (`supplierHooks`) come from the module's `data.ts`.

### List screen (suppliers-list.tsx)

```tsx
"use client";
import { Button, DataTable, FilterChips } from "@enzi/ui";
import Link from "next/link";
import { useState, type ComponentProps } from "react";
import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";
import { recordHref } from "@/src/shell/links";
import { ALL, supplierHooks } from "./data";

const columns: ComponentProps<typeof DataTable<Supplier>>["columns"] = [
  { accessorKey: "name", header: "Supplier",
    cell: ({ row }) => <Link href={recordHref("suppliers", row.original.id)} className="font-semibold text-primary-text underline">{row.original.name}</Link> },
  { accessorKey: "country", header: "Country" },
];
const STATUS_CHIPS = [{ value: "all", label: "Any status" }, { value: "active", label: "Active" }];

export function SuppliersList() {
  const { can } = useSession();
  const { data, isPending } = supplierHooks.useList(ALL);
  const [status, setStatus] = useState("all");
  const all = data?.items ?? [];
  const shown = all.filter((s) => status === "all" || s.status === status);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Buying" title="Suppliers" subtitle="Everyone we buy from."
        actions={can("supplier.manage") && <Button asChild><Link href="/buying/suppliers/new">New supplier</Link></Button>} />
      <FilterChips aria-label="Supplier status" options={STATUS_CHIPS} value={status} onValueChange={setStatus} />
      <DataTable data={shown} columns={columns} caption={`${shown.length} of ${all.length} suppliers`}
        searchable loading={isPending} emptyText="No supplier matches these filters." />
    </div>
  );
}
```

### Form screen (supplier-form.tsx)

```tsx
"use client";
import { Button, EmptyState, Field, Input, toast } from "@enzi/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { useSession } from "@/src/data/session";
import { ReadOnlyNotice } from "../read-only";
import { PageHeader } from "@/src/shell/page-header";
import { recordHref } from "@/src/shell/links";
import { supplierHooks } from "./data";

export function SupplierForm({ id }: { id?: string }) {
  const { data: existing, isPending } = supplierHooks.useOne(id);
  const { can } = useSession();
  if (!can("supplier.manage")) return <ReadOnlyNotice back={{ label: "Back to suppliers", href: "/buying/suppliers" }} />;
  if (id && isPending) return <PageHeader eyebrow="Buying" title="Edit supplier" />;
  if (id && !existing) return <EmptyState title="We could not find this supplier." />;
  return <FormBody existing={existing ?? undefined} />;
}

function FormBody({ existing }: { existing?: Supplier }) {
  const router = useRouter();
  const create = supplierHooks.useCreate();
  const update = supplierHooks.useUpdate();
  const [name, setName] = useState(existing?.name ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = FormSchema.safeParse({ name: name.trim() }); // zod schema from @enzi/domain
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[issue.path.join(".")] ??= issue.message;
      return setErrors(next);
    }
    const row = existing ? await update.mutateAsync({ id: existing.id, patch: parsed.data }) : await create.mutateAsync(parsed.data);
    toast(`${parsed.data.name} is saved.`);
    router.push(recordHref("suppliers", existing?.id ?? row.id));
  };
  return (
    <form onSubmit={submit} noValidate className="flex max-w-2xl flex-col gap-6">
      <PageHeader eyebrow="Buying" title={existing ? `Edit ${existing.name}` : "New supplier"} back={{ label: "Suppliers", href: "/buying/suppliers" }} />
      <Field label="Supplier name" htmlFor="s-name" error={errors.name}>
        <Input id="s-name" value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <div className="flex gap-2">
        <Button type="submit">Save supplier</Button>
        <Button variant="outline" asChild><Link href="/buying/suppliers">Cancel</Link></Button>
      </div>
    </form>
  );
}
```

### Detail screen (supplier-detail.tsx)

```tsx
"use client";
import { Button, Card, CardContent, CardHeader, CardTitle, ConfirmDialog, DetailPanel, EmptyState, HistoryTimeline, KpiTile, toast } from "@enzi/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActivity } from "@/src/data/activity";
import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";
import { editHref } from "@/src/shell/links";
import { supplierHooks } from "./data";
import { SupplierStatusPill } from "./status-pill";

export function SupplierDetail({ id }: { id: string }) {
  const router = useRouter();
  const { can } = useSession();
  const { data: supplier, isPending } = supplierHooks.useOne(id);
  const remove = supplierHooks.useRemove();
  const { data: history = [] } = useActivity("supplier", id);
  if (isPending) return <PageHeader eyebrow="Buying" title="Supplier" />;
  if (!supplier) return <EmptyState title="We could not find this supplier." action={<Link href="/buying/suppliers" className="text-sm font-medium text-primary-text underline">Back to suppliers</Link>} />;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow={supplier.kind} title={supplier.name} back={{ label: "Buying · Suppliers", href: "/buying/suppliers" }}
        actions={can("supplier.manage") && (<>
          <Button asChild><Link href={editHref("suppliers", id)}>Edit supplier</Link></Button>
          <ConfirmDialog trigger={<Button variant="destructive">Delete supplier</Button>} title={`Delete ${supplier.name}?`}
            description="This removes the supplier from the list. It cannot be undone." confirmLabel="Delete supplier" destructive
            onConfirm={async () => { await remove.mutateAsync(id); toast("Supplier deleted."); router.push("/buying/suppliers"); }} />
        </>)} />
      <SupplierStatusPill supplier={supplier} />
      <KpiTile label="Rating" value={supplier.rating} />
      <Card><CardHeader><CardTitle><h2>Notes</h2></CardTitle></CardHeader><CardContent>{supplier.paymentTerms}</CardContent></Card>
      <DetailPanel title="Profile" items={[{ label: "Country", value: supplier.country }, { label: "Currency", value: supplier.currency }]} />
      <HistoryTimeline title="History" entries={history.map((h) => ({ at: h.at, text: h.text }))} />
    </div>
  );
}
```

## Page kit (E30)

Live in `apps/web/src/shell/`. Do not build your own version of these blocks.

- `RecordGate` - lives in `apps/web/src/shell/record-gate.tsx`: permission, loading and not-found states of a record screen, in that order. Props: `allowed` (false shows `ReadOnlyNotice`), `id`, `isPending`, `record`, `noun` (not-found text "We could not find this {noun}."), `back` ({ label, href }, the way out of not-found), `loading` ({ eyebrow, title } renders a `PageHeader`; any other node is rendered as is), `readOnlyText`, and `children(record)`. The record is `T` when `id` is a string and `T | undefined` otherwise (create mode).
  ```tsx
  import { RecordGate } from "@/src/shell/record-gate";
  <RecordGate allowed={can("supplier.manage")} id={id} isPending={isPending} record={existing} noun="supplier"
    back={{ label: "Back to suppliers", href: "/buying/suppliers" }} loading={{ eyebrow: "Buying", title: "Edit supplier" }}>
    {(record) => <FormBody existing={record} />}
  </RecordGate>
  ```
- `ListScreen` - lives in `apps/web/src/shell/list-screen.tsx`: header, filter row, `DataTable` and an "N of M noun" caption in one block. Props: `eyebrow`, `title`, `subtitle`, `actions`, `filters`, `rows`, `total`, `noun`, `caption` (overrides), plus any `DataTable` prop (`columns`, `searchable`, `loading`, `emptyText`).
  Also: `back` ({ label, href }, to the header); `error` (message) with `onRetry` shows `ErrorState` instead of the table; `empty` (a node) replaces the table when `total` is 0 and not `loading`.
  ```tsx
  import { ListScreen } from "@/src/shell/list-screen";
  <ListScreen eyebrow="Buying" title="Suppliers" rows={shown} total={all.length} noun="suppliers"
    columns={columns} searchable loading={isPending} emptyText="No supplier matches these filters."
    filters={<SelectFilter label="Country" allLabel="All countries" options={countries} value={country} onValueChange={setCountry} />} />
  ```
- `gateFor` - same props as `RecordGate` minus `children`; returns the read-only, loading or not-found node, or null when the record is ready. For screens whose body cannot nest in a callback.
  ```tsx
  import { gateFor } from "@/src/shell/record-gate";
  const gate = gateFor({ id, isPending, record: supplier, noun: "supplier", back, loading: { eyebrow: "Buying", title: "Supplier" } });
  if (gate || !supplier) return gate;
  ```
- `useZodForm` - form state and zod errors in one hook. `useZodForm(schema, initialValues)` returns `values`, `set(name, v)`, `field(name)` (`value` + `onChange` for an `Input`), `errors` (first schema message per dotted path, after a failed `parse`), `setErrors`, and `parse(transform?)` (returns the parsed data, or null and sets the errors).
  ```tsx
  import { useZodForm } from "@/src/shell/use-zod-form";
  const f = useZodForm(FormSchema, { name: existing?.name ?? "" });
  const data = f.parse((v) => ({ name: v.name.trim() })); // null when invalid
  <Field label="Name" htmlFor="s-name" error={f.errors.name}><Input id="s-name" {...f.field("name")} /></Field>
  ```
- `FormScreen` - `PageHeader`, a `noValidate` form, your fields and the Save / Cancel footer. Props: `eyebrow`, `title`, `subtitle`, `back`, `onSubmit`, `pending` (disables Save), `submitLabel`, `cancelHref`, children.
  FormScreen guards double submit and shows a toast if onSubmit throws.
  ```tsx
  import { FormScreen } from "@/src/shell/form-screen";
  <FormScreen eyebrow="Buying" title="New supplier" onSubmit={save} pending={create.isPending} submitLabel="Save supplier" cancelHref="/buying/suppliers">{fields}</FormScreen>
  ```

## Rules

1. No raw `table`, `button`, `input` or `select` in module code; use `DataTable`, `Button`, `Input`, `Select`.
2. Colours and spacing come only from tokens (`packages/ui/src/styles/tokens.css`).
3. A new component goes in `packages/ui` with a test and an index export.
4. Check this catalogue before you write a component.
