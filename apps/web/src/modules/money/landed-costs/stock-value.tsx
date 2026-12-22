"use client";

import { fromMinor } from "@enzi/domain/finance/money";
import { standardVsActual } from "@enzi/domain/finance/valuation";
import { localToday } from "@enzi/domain/dates";
import { Card, CardContent, CardHeader, CardTitle, DataTable, Field, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Skeleton, StatusPill, formatMoney } from "@enzi/ui";
import { useMemo, useState } from "react";

import { materialHooks } from "../../buying/materials/data";
import { useMasters } from "../../buying/masters";
import { ALL_ROWS, poHooks } from "../../buying/purchase-orders/data";
import { receiptHooks } from "../../buying/receipts/data";
import { useMovements } from "../../stock/ledger/data";
import { skuLabel, stylesHooks } from "../../stock/styles/data";
import { bookHooks, journalHooks } from "../data";
import { landedCostHooks, valuation, type ValuationInputs } from "./data";
import { ALL as ALL_CONVERSIONS, conversionHooks } from "../../stock/conversions/data";

const ALL = { pageSize: 10_000 } as const;

/** Stock value per book (from cost events), against the GL inventory accounts, and standard against actual cost per style. */
export function StockValueView() {
  const m = useMasters();
  const books = bookHooks.useList(ALL);
  const receipts = receiptHooks.useList(ALL_ROWS);
  const pos = poHooks.useList(ALL_ROWS);
  const materials = materialHooks.useList(ALL);
  const lcs = landedCostHooks.useList(ALL);
  const styles = stylesHooks.useList(ALL);
  const movements = useMovements();
  const journals = journalHooks.useList(ALL);
  const conversions = conversionHooks.useList(ALL_CONVERSIONS);
  const [companyId, setCompanyId] = useState("co-sg");
  const loading = [books, receipts, pos, materials, lcs, styles, movements, journals, conversions].some((q) => q.isPending) || m.loading;

  const inputs: ValuationInputs | undefined = useMemo(
    () =>
      loading
        ? undefined
        : {
            receipts: receipts.data!.items,
            pos: pos.data!.items,
            materials: materials.data!.items,
            landedCosts: lcs.data!.items,
            rates: m.fx,
            books: books.data!.items,
            styles: styles.data!.items,
            movements: movements.data!,
            journals: journals.data!.items,
            conversions: conversions.data!.items,
          },
    [loading, receipts.data, pos.data, materials.data, lcs.data, m.fx, books.data, styles.data, movements.data, journals.data, conversions.data],
  );
  const [picked, setPicked] = useState(localToday());
  const asOf = picked || localToday();
  const view = useMemo(() => (inputs ? valuation(inputs, companyId, asOf) : undefined), [inputs, companyId, asOf]);
  const styleRows = useMemo(() => {
    if (!inputs) return [];
    const india = valuation(inputs, "co-in", asOf);
    return india.ok ? standardVsActual(inputs.styles, india.patch.costs) : [];
  }, [inputs, asOf]);

  if (!inputs) return <Skeleton className="h-40 w-full" aria-busy />;
  const ccy = view?.ok ? view.patch.currency : "INR";
  const money = (minor: number, c = ccy) => formatMoney(fromMinor(minor, c), c);
  const v = view?.ok ? view.patch : undefined;
  const name = (id: string) => (skuLabel(id, inputs.styles) !== id ? skuLabel(id, inputs.styles) : (m.material(id)?.name ?? id));

  return (
    <section className="flex flex-col gap-6" aria-label="Stock value">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h2 className="text-lg font-semibold">Stock value</h2>
        <Field label="As of" htmlFor="sv-asof">
          <Input id="sv-asof" type="date" value={picked} onChange={(e) => setPicked(e.target.value)} className="w-40" />
        </Field>
        <Field label="Book" htmlFor="sv-book">
          <Select value={companyId} onValueChange={setCompanyId}>
            <SelectTrigger id="sv-book" className="w-56">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {inputs.books.filter((b) => b.status === "active").map((b) => (
                <SelectItem key={b.companyId} value={b.companyId}>
                  {m.company(b.companyId)?.name ?? b.companyId}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>
      {view && !view.ok && <p role="alert" className="rounded-md bg-highlight p-3 text-sm text-status-amber-foreground">{view.error}</p>}
      {v && v.problems.length > 0 && (
        <ul role="alert" className="m-0 list-none rounded-md bg-highlight p-3 text-sm text-status-amber-foreground">
          {v.problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      {v && (
        <>
          <Card>
            <CardHeader>
              <CardTitle>
                <h3>GL inventory against stock value</h3>
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-2 text-sm sm:grid-cols-3">
              <p>
                GL inventory (1300, 1310, 1320): <strong data-numeric>{money(v.glMinor)}</strong>
              </p>
              <p>
                Stock value: <strong data-numeric>{money(v.totalMinor)}</strong>
              </p>
              <p>
                Difference: <strong data-numeric>{money(v.glMinor - v.totalMinor)}</strong>
              </p>
            </CardContent>
          </Card>
          <DataTable
            caption="Stock value by SKU"
            data={v.rows}
            emptyText="No valued stock in this book."
            columns={[
              { id: "sku", header: "SKU", accessorFn: (r) => name(r.skuId) },
              { id: "qty", header: "Quantity", accessorFn: (r) => r.qty, cell: ({ row: { original: r } }) => String(r.qty) },
              { id: "avg", header: "Average", accessorFn: (r) => r.avgMinor, cell: ({ row: { original: r } }) => money(r.avgMinor) },
              { id: "value", header: "Value", accessorFn: (r) => r.valueMinor, cell: ({ row: { original: r } }) => money(r.valueMinor) },
              {
                id: "basis",
                header: "Cost",
                accessorFn: (r) => (r.standard ? "Standard" : "Actual"),
                cell: ({ row: { original: r } }) => <StatusPill tone={r.standard ? "amber" : "green"}>{r.standard ? "Standard" : "Actual"}</StatusPill>,
              },
            ]}
          />
          {v.unvalued.length > 0 && <p className="text-sm text-muted-foreground">No cost yet for: {v.unvalued.map(name).join(", ")}.</p>}
        </>
      )}
      <DataTable
        caption="Standard against actual cost per style (rupees, ENZI India book)"
        data={styleRows}
        emptyText="No styles."
        columns={[
          { id: "style", header: "Style", accessorFn: (r) => r.name },
          { id: "std", header: "Standard", accessorFn: (r) => r.standardMinor, cell: ({ row: { original: r } }) => money(r.standardMinor, "INR") },
          { id: "act", header: "Actual", accessorFn: (r) => r.actualMinor ?? -1, cell: ({ row: { original: r } }) => (r.actualMinor === null ? "—" : money(r.actualMinor, "INR")) },
          { id: "var", header: "Variance %", accessorFn: (r) => r.variancePct ?? 0, cell: ({ row: { original: r } }) => (r.variancePct === null ? "—" : `${r.variancePct}%`) },
        ]}
      />
    </section>
  );
}
