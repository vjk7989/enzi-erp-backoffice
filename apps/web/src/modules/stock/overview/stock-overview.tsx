"use client";

import { STYLE_SIZES, type Sku } from "@enzi/domain/product/style";
import { STOCK_STATES, type StockState } from "@enzi/domain/stock/ledger";
import {
  Card,
  CardContent,
  DataTable,
  Field,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SegmentedControl,
  SelectValue,
  Skeleton,
  formatINR,
} from "@enzi/ui";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { skuHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { skuLabel } from "../styles/data";
import { Lookbook, QtyCell } from "./lookbook";
import { useStockData, type StockData } from "./use-stock";
import {
  STATE_LABEL,
  accounting,
  byState,
  isSellingPlace,
  sellableRows,
  sizeGrid,
  styleColours,
  whereItIs,
  type WhereFilter,
} from "./views";
import { policy } from "@enzi/domain/policy";
import { usePolicies } from "@/src/data/policies";

const TABS = [
  { value: "lookbook", label: "Lookbook" },
  { value: "grid", label: "By style and size" },
  { value: "where", label: "Where it is" },
  { value: "state", label: "By state" },
  { value: "sellable", label: "What can be sold" },
  { value: "accounting", label: "Accounting view" },
];

const ANY = "all";

function SkuLink({ skuId, data }: { skuId: string; data: StockData }) {
  return (
    <Link href={skuHref(skuId)} className="font-semibold text-primary-text underline">
      {skuLabel(skuId, data.styles)}
    </Link>
  );
}

function StyleSizeGrid({ data }: { data: StockData }) {
  const places = data.locations.filter(isSellingPlace).map((l) => l.id);
  const rows = styleColours(data.styles).map((c) => ({ c, grid: sizeGrid(data.rows, c, places, data.levels) }));
  return (
    <DataTable
      data={rows}
      caption="Ready pieces by style, colour and size"
      columns={[
        { id: "style", header: "Style", accessorFn: (r) => `${r.c.style.name} · ${r.c.colour.name}` },
        ...STYLE_SIZES.map((size) => ({
          id: size,
          header: size,
          enableSorting: false,
          cell: ({ row: { original: r } }: { row: { original: (typeof rows)[number] } }) => {
            const hit = r.grid.find((g) => g.sku.size === size);
            return hit ? <QtyCell qty={hit.qty} flag={hit.flag} /> : <span aria-label="No such size">–</span>;
          },
        })),
      ]}
    />
  );
}

function Filter({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) {
  const id = `where-${label.toLowerCase()}`;
  return (
    <Field label={label} htmlFor={id} className="w-56">
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ANY}>All</SelectItem>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

function WhereItIs({ data }: { data: StockData }) {
  const [f, setF] = useState({ location: ANY, state: ANY, style: ANY });
  const filter: WhereFilter = {
    ...(f.location !== ANY ? { locationId: f.location } : {}),
    ...(f.state !== ANY ? { state: f.state as StockState } : {}),
    ...(f.style !== ANY ? { styleId: f.style } : {}),
  };
  const rows = whereItIs(data.rows, data.skus, filter);
  const place = (id: string) => data.locations.find((l) => l.id === id)?.name ?? id;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-4">
        <Filter label="Place" value={f.location} onChange={(v) => setF({ ...f, location: v })} options={data.locations.map((l) => ({ value: l.id, label: l.name }))} />
        <Filter label="State" value={f.state} onChange={(v) => setF({ ...f, state: v })} options={STOCK_STATES.map((s) => ({ value: s, label: STATE_LABEL[s] }))} />
        <Filter label="Style" value={f.style} onChange={(v) => setF({ ...f, style: v })} options={data.styles.map((s) => ({ value: s.id, label: s.name }))} />
      </div>
      <DataTable
        data={rows}
        caption={`${rows.length} lines`}
        emptyText="No stock matches these filters."
        columns={[
          { id: "sku", header: "SKU", accessorFn: (r) => skuLabel(r.skuId, data.styles), cell: ({ row: { original: r } }) => <SkuLink skuId={r.skuId} data={data} /> },
          { id: "place", header: "Place", accessorFn: (r) => place(r.locationId) },
          { id: "state", header: "State", accessorFn: (r) => STATE_LABEL[r.state] },
          { accessorKey: "qty", header: "Pieces" },
        ]}
      />
    </div>
  );
}

function ByState({ data }: { data: StockData }) {
  const places = data.locations
    .map((l) => ({ l, counts: byState(data.rows, l.id) }))
    .filter((p) => Object.values(p.counts).some((n) => n !== 0));
  const total = byState(data.rows);
  const states = Object.keys(STATE_LABEL) as StockState[];
  const lines = [...places.map((p) => ({ name: p.l.name, counts: p.counts })), { name: "All places", counts: total }];
  return (
    <DataTable
      data={lines}
      caption="Pieces per state, per place"
      columns={[
        { accessorKey: "name", header: "Place" },
        ...states.map((s) => ({ id: s, header: STATE_LABEL[s], accessorFn: (r: (typeof lines)[number]) => r.counts[s] })),
      ]}
    />
  );
}

function Sellable({ data }: { data: StockData }) {
  usePolicies(); // the online count and its header follow a changed buffer
  const places = data.locations.filter(isSellingPlace);
  const rows = sellableRows(data.rows, data.skus, places.map((l) => l.id));
  const place = (id: string) => places.find((l) => l.id === id)?.name ?? id;
  return (
    <DataTable
      data={rows}
      caption="Pieces that can be sold, per SKU and place"
      emptyText="Nothing is ready to sell."
      columns={[
        { id: "sku", header: "SKU", accessorFn: (r) => skuLabel(r.sku.id, data.styles), cell: ({ row: { original: r } }) => <SkuLink skuId={r.sku.id} data={data} /> },
        { id: "place", header: "Place", accessorFn: (r) => place(r.locationId) },
        { accessorKey: "ready", header: "Ready" },
        { accessorKey: "store", header: "In store" },
        { accessorKey: "online", header: `Online (keeps ${policy("selling.onlineBuffer")} back)` },
      ]}
    />
  );
}

function Accounting({ data }: { data: StockData }) {
  const acc = accounting(data.rows, data.skus as Sku[], data.styles);
  const lines = (map: typeof acc.byLocation, name: (id: string) => string) =>
    [...map].map(([id, v]) => ({ name: name(id), ...v })).filter((r) => r.qty !== 0);
  const table = (title: string, rows: { name: string; qty: number; value: number }[]) => (
    <DataTable
      data={rows}
      caption={title}
      columns={[
        { accessorKey: "name", header: title },
        { accessorKey: "qty", header: "Pieces" },
        { accessorKey: "value", header: "Value", cell: ({ getValue }) => formatINR(getValue<number>()) },
      ]}
    />
  );
  return (
    <div className="flex flex-col gap-6">
      <p className="text-lg font-bold" data-testid="stock-total">
        Total {acc.total.qty} pieces · {formatINR(acc.total.value)}
      </p>
      {table("By place", lines(acc.byLocation, (id) => data.locations.find((l) => l.id === id)?.name ?? id))}
      {table("By owner", lines(acc.byOwner, (id) => data.companies.find((c) => c.id === id)?.name ?? id))}
    </div>
  );
}

export function StockOverview() {
  const data = useStockData();
  const [tab, setTab] = useState("lookbook");
  const views: Record<string, ReactNode> = data.loading
    ? {}
    : {
        lookbook: <Lookbook data={data} />,
        grid: <StyleSizeGrid data={data} />,
        where: <WhereItIs data={data} />,
        state: <ByState data={data} />,
        sellable: <Sellable data={data} />,
        accounting: <Accounting data={data} />,
      };
  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Stock" title="Stock overview" subtitle="What we have, where it is and what can be sold. Every number comes from the stock ledger." />
      <SegmentedControl options={TABS} value={tab} onValueChange={setTab} aria-label="Stock views" />
      <Card>
        <CardContent className="pt-6">{data.loading ? <Skeleton className="h-40 w-full" /> : views[tab]}</CardContent>
      </Card>
    </div>
  );
}
