"use client";

import { localToday } from "@enzi/domain/dates";
import { BUSINESS, marginRows, WEBSITE, type MarginRow } from "@enzi/domain/finance/margin";
import { formatMinor, fromMinor } from "@enzi/domain/finance/money";
import { Button, ErrorState, Field, Input, Select, SelectContent, SelectFilter, SelectItem, SelectTrigger, SelectValue, SimpleTable, Skeleton } from "@enzi/ui";
import { useState } from "react";

import { downloadCsv, toCsv } from "../../buying/reports/csv";
import { costEvents } from "../landed-costs/data";
import { usePostingData } from "../posting";

const GROUPS = { style: "Style", place: "Place", month: "Month" } as const;
type By = keyof typeof GROUPS;

const monthRange = (today: string) => {
  const [y, m] = today.split("-").map(Number);
  return { from: `${today.slice(0, 7)}-01`, to: `${today.slice(0, 7)}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}` };
};
const inr = (v: number | null) => (v === null ? "–" : formatMinor(v, "INR"));
const percent = (v: number | null) => (v === null ? "–" : `${v.toFixed(1)}%`);
const exported = (v: number | null) => (v === null ? "" : fromMinor(v, "INR"));

export function MarginReport() {
  const data = usePostingData();
  const [range, setRange] = useState(() => monthRange(localToday()));
  const [by, setBy] = useState<By>("style");
  const [place, setPlace] = useState("all");
  if (data.isError) return <ErrorState message="The margin report could not be loaded." onRetry={() => void data.refetch()} />;
  if (data.isPending) return <Skeleton className="h-40 w-full" aria-busy />;

  const { taxInvoices, creditNotes, returns, sales, movements, styles, locations = [] } = data.data;
  // closed stores too: their past sales are still theirs
  const stores = locations.filter((l) => l.kind === "store").sort((a, b) => a.name.localeCompare(b.name)).map((l) => l.id);
  const { from, to } = range;
  const { events } = costEvents({ ...data.data, landedCosts: data.data.landedCosts ?? [] });
  const { rows, total } = marginRows({ invoices: taxInvoices, notes: creditNotes, returns, sales, stores, movements, events, styles, from, to, by, place: place === "all" ? undefined : place });
  const leftOut = rows.filter((r) => r.costMinor === null).length;

  const placeName = (key: string) => (key === WEBSITE ? WEBSITE : (locations.find((l) => l.id === key)?.name ?? key));
  const nameOf = (key: string) => (by === "place" ? placeName(key) : by === "style" ? (styles.find((s) => s.code.toLowerCase() === key)?.name ?? key) : key);
  const marked = (r: MarginRow) => (r.standardPieces === 0 ? "" : `${r.standardPieces} at standard cost`);
  const shown = (name: string, r: MarginRow) => ({ name, pieces: r.pieces, sales: inr(r.salesMinor), cost: inr(r.costMinor), margin: inr(r.marginMinor), pct: percent(r.marginPct), note: marked(r) });
  const headers = [GROUPS[by], "Pieces", "Net sales", "Cost", "Margin", "Margin %", "Note"];

  const download = () =>
    downloadCsv(
      `IN-margin-by-${by}-${from}-${to}.csv`,
      toCsv(
        headers,
        [...rows.map((r) => [nameOf(r.key), r] as const), ["Total", total] as const].map(([name, r]) => [name, r.pieces, exported(r.salesMinor), exported(r.costMinor), exported(r.marginMinor), r.marginPct ?? "", marked(r)]),
      ),
    );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-4">
        <Field label="From" htmlFor="margin-from">
          <Input id="margin-from" type="date" value={from} onChange={(e) => setRange({ from: e.target.value, to })} />
        </Field>
        <Field label="To" htmlFor="margin-to">
          <Input id="margin-to" type="date" value={to} onChange={(e) => setRange({ from, to: e.target.value })} />
        </Field>
        <Select value={by} onValueChange={(v) => setBy(v as By)}>
          <SelectTrigger aria-label="Group by" className="w-40"><SelectValue /></SelectTrigger>
          <SelectContent>
            {Object.entries(GROUPS).map(([value, label]) => <SelectItem key={value} value={value}>By {label.toLowerCase()}</SelectItem>)}
          </SelectContent>
        </Select>
        <SelectFilter label="Place" allLabel="All places" options={[...stores, WEBSITE, BUSINESS].map((value) => ({ value, label: placeName(value) }))} value={place} onValueChange={setPlace} />
        <Button variant="outline" disabled={!rows.length} onClick={download}>Download CSV</Button>
      </div>
      {rows.length ? (
        <SimpleTable
          caption="Margin (INR, without GST)"
          columns={(["name", "pieces", "sales", "cost", "margin", "pct", "note"] as const).map((key, i) => ({ key, header: headers[i]!, ...(key === "name" || key === "note" ? {} : { align: "right" as const }) }))}
          rows={rows.map((r) => shown(nameOf(r.key), r))}
          footer={[shown("Total", total)]}
        />
      ) : (
        <p className="text-sm">No sales in this period.</p>
      )}
      {leftOut > 0 && <p className="text-sm">{leftOut === 1 ? "1 line is" : `${leftOut} lines are`} left out of the total cost and margin: the cost is not known.</p>}
      <p className="text-sm text-muted-foreground">Late landed cost and stock losses are in the P&amp;L, not here.</p>
    </div>
  );
}
