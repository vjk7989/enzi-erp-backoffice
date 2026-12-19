"use client";

import { localToday } from "@enzi/domain/dates";
import { PRICE_DEFAULTS, costSheet, suggestMrp, type CostLine } from "@enzi/domain/production/costing";
import type { TechPack } from "@enzi/domain/production/tech-pack";
import { ruleOn } from "@enzi/domain/product/hsn";
import type { Style } from "@enzi/domain/product/style";
import { DataTable, FactCell, FactRow, Field, Input, SegmentedControl } from "@enzi/ui";
import { useState } from "react";

import { useMasters } from "../../buying/masters";
import { priceListHooks } from "../../buying/price-lists/data";
import { useHsnCodes } from "../../stock/tax/data";

const ALL = { pageSize: 10_000 };
const inr2 = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const paise = (n: number) => inr2.format(n).replace("-", "\u2212");

const SOURCE_LABELS: Record<CostLine["rateSource"], string> = {
  agreed: "Agreed price",
  latest: "Latest price",
  none: "No price",
};

/** The cost per garment, worked out from the BOM, price lists and exchange rates each time it is shown. */
export function CostSheet({ pack, style }: { pack: TechPack; style: Style | undefined }) {
  const { materials, fx, materialLabel, loading } = useMasters();
  const prices = priceListHooks.useList(ALL);
  const colours = style?.colours ?? [];
  const subBom = (id: string) => {
    const m = materials.find((x) => x.id === id);
    return m?.kind === "semi-finished" ? (m.bom ?? []) : [];
  };
  const hasColour = (bom: TechPack["bom"], seen: string[]): boolean =>
    bom.some((b) => b.colourCode !== undefined || (!seen.includes(b.materialId) && hasColour(subBom(b.materialId), [...seen, b.materialId])));
  const coloured = hasColour(pack.bom, []);
  const hasSemi = pack.bom.some((b) => materials.find((m) => m.id === b.materialId)?.kind === "semi-finished");
  const hsn = useHsnCodes();
  const [price, setPrice] = useState({ jobWork: String(PRICE_DEFAULTS.jobWork), overhead: String(PRICE_DEFAULTS.overheadPct), landed: String(PRICE_DEFAULTS.landedPct), margin: String(PRICE_DEFAULTS.marginPct) });
  const [picked, setPicked] = useState<string | undefined>();
  const colourCode = coloured ? (picked ?? colours[0]?.code) : undefined;

  if (!style) return <p className="text-sm text-muted-foreground">The style of this tech pack is not listed, so its cost cannot be worked out.</p>;
  if (prices.isPending || loading) return <p className="text-sm text-muted-foreground">Working out the cost…</p>;

  const sheet = costSheet({ techPack: pack, materials, priceLists: prices.data?.items ?? [], fxRates: fx, style, date: localToday(), colourCode });
  const t = sheet.totals;
  const cmt = pack.currency === "INR" ? paise(t.cmt) : `${pack.currency} ${pack.cmtRate} = ${paise(t.cmt)}`;
  const gap = (n: number | null) => (n === null ? "Not set" : `${n > 0 ? "+" : ""}${paise(n)}`);

  const num = (v: string) => (v.trim() === "" ? Number.NaN : Number(v));
  const record = hsn.codes.find((c) => c.code === style.hsn.trim());
  const day = record ? ruleOn(record, localToday()) : undefined;
  let problem: string | undefined;
  if (sheet.flags.length > 0) problem = "No suggested MRP until every material has a rate.";
  else if (!record) problem = hsn.isPending ? "Working out the price…" : `${style.name} has no HSN code, so GST cannot be worked out.`;
  else if (day && "problem" in day) problem = day.problem;
  const suggestion =
    problem || !day || !("rule" in day)
      ? undefined
      : suggestMrp({ perGarment: t.perGarment, jobWork: num(price.jobWork), overheadPct: num(price.overhead), landedPct: num(price.landed), marginPct: num(price.margin), rule: day.rule, styleMrp: style.mrp });
  if (suggestion && "problem" in suggestion) problem = suggestion.problem;
  const result = suggestion && !("problem" in suggestion) ? suggestion : undefined;
  const pct = (n: number | null) => (n === null ? "Not set" : `${n}%`);
  const field = (key: keyof typeof price, label: string, id: string) => (
    <Field label={label} htmlFor={id}>
      <Input id={id} type="number" inputMode="decimal" value={price[key]} onChange={(e) => setPrice({ ...price, [key]: e.target.value })} />
    </Field>
  );

  return (
    <div className="flex flex-col gap-4">
      {coloured && colours.length > 0 && (
        <SegmentedControl
          options={colours.map((c) => ({ value: c.code, label: c.name }))}
          value={colourCode ?? ""}
          onValueChange={setPicked}
          aria-label="Colour"
        />
      )}
      {sheet.flags.length > 0 && (
        <ul role="alert" className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
          {sheet.flags.map((f) => (
            <li key={f}>Warning: {f.replace(/\.$/, "")}. It is left out of the total.</li>
          ))}
        </ul>
      )}
      {hasSemi && <p className="text-sm text-muted-foreground">Semi-finished items are shown as the raw materials they are made from.</p>}
      <DataTable
        caption="Cost of materials per garment"
        data={sheet.lines}
        emptyText="No materials yet."
        columns={[
          { id: "material", header: "Material", accessorFn: (l) => materialLabel(l.materialId) },
          { id: "qty", header: "Quantity", accessorFn: (l) => l.qty, meta: { numeric: true } },
          { accessorKey: "uom", header: "Unit" },
          { id: "rate", header: "Rate (INR)", accessorFn: (l) => l.rate ?? "", cell: ({ row }) => (row.original.rate === null ? "—" : paise(row.original.rate)), meta: { numeric: true } },
          { id: "source", header: "Rate source", accessorFn: (l) => SOURCE_LABELS[l.rateSource] },
          { id: "amount", header: "Amount", accessorFn: (l) => l.amount ?? "", cell: ({ row }) => (row.original.amount === null ? "—" : paise(row.original.amount)), meta: { numeric: true } },
        ]}
      />
      <FactRow>
        <FactCell label="Cut-make-trim" value={cmt} />
        <FactCell label="Materials total" value={paise(t.materials)} />
        <FactCell label="Cost per garment" value={paise(t.perGarment)} />
        <FactCell label="Gap to target" value={gap(t.gapToTarget)} />
        <FactCell label="Gap to style cost" value={gap(t.gapToStyleCost)} />
        <FactCell label="% of MRP" value={t.pctOfMrp === null ? "Not set" : `${t.pctOfMrp}%`} />
      </FactRow>
      <h3 className="text-sm font-semibold">Price</h3>
      <div className="grid gap-3 sm:grid-cols-4">
        {field("jobWork", "Job work per garment (₹)", "cs-jobwork")}
        {field("overhead", "Overhead %", "cs-overhead")}
        {field("landed", "Landed cost %", "cs-landed")}
        {field("margin", "Target margin %", "cs-margin")}
      </div>
      {problem && <p className="text-sm text-muted-foreground">{problem}</p>}
      {result && (
        <FactRow>
          <FactCell label="Full cost" value={paise(result.fullCost)} />
          <FactCell label="Suggested MRP" value={paise(result.mrp)} />
          <FactCell label="GST in MRP" value={`${result.gstPct}% · ${paise(result.gstInMrp)}`} />
          <FactCell label="Margin at suggested MRP" value={pct(result.marginPct)} />
          <FactCell label="Margin at current MRP" value={pct(result.currentMarginPct)} />
        </FactRow>
      )}
    </div>
  );
}
