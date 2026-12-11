"use client";

import { belowMin, levelProblems, type StockLevel } from "@enzi/domain/stock/levels";
import { onHand } from "@enzi/domain/stock/ledger";
import { Button, DataTable, FieldError, FilterChips, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Skeleton, StatusPill, statusTone, toast } from "@enzi/ui";
import { useMemo, useState, type ComponentProps } from "react";
import { useSession } from "@/src/data/session";
import { useMasters } from "@/src/modules/buying/masters";
import { PageHeader } from "@/src/shell/page-header";
import { useBalances } from "../ledger/data";
import { ALL as STYLES, skuLabel, stylesHooks } from "../styles/data";
import { ALL, levelHooks } from "./data";

type Draft = { min: string; max: string };

export function LevelsList() {
  const { can } = useSession();
  const m = useMasters();
  const { data, isPending } = levelHooks.useList(ALL);
  const update = levelHooks.useUpdate();
  const styles = stylesHooks.useList(STYLES).data?.items ?? [];
  const bal = useBalances().data ?? [];
  const [store, setStore] = useState("all");
  const [style, setStyle] = useState("all");
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const manage = can("stockLevels.manage");

  const all = useMemo(() => data?.items ?? [], [data]);
  const stores = [...new Set(all.map((l) => l.locationId))];
  const styleOf = (skuId: string) => styles.find((s) => skuId.startsWith(`sku-${s.code}-`))?.id;
  const rows = all.filter((l) => (store === "all" || l.locationId === store) && (style === "all" || styleOf(l.skuId) === style));
  const placeName = (id: string) => m.location(id)?.name ?? id;
  const ready = (l: StockLevel) => onHand(bal, { skuId: l.skuId, locationId: l.locationId, state: "ready" });
  const below = all.filter((l) => belowMin(l, ready(l))).length;

  const edit = (l: StockLevel, patch: Partial<Draft>) =>
    setDrafts((d) => ({ ...d, [l.id]: { ...(d[l.id] ?? { min: String(l.min), max: String(l.max) }), ...patch } }));
  const save = async (l: StockLevel) => {
    const d = drafts[l.id];
    const next = { id: l.id, skuId: l.skuId, locationId: l.locationId, min: Number(d.min), max: Number(d.max) };
    const problems = levelProblems(next, all);
    if (d.min.trim() === "" || d.max.trim() === "") problems.unshift("Enter a minimum and a maximum.");
    if (problems.length > 0) return setErrors((e) => ({ ...e, [l.id]: problems[0] }));
    await update.mutateAsync({ id: l.id, patch: { min: next.min, max: next.max } });
    setDrafts(({ [l.id]: _, ...rest }) => rest);
    setErrors(({ [l.id]: _, ...rest }) => rest);
    toast("Levels saved.");
  };

  const columns: ComponentProps<typeof DataTable<StockLevel>>["columns"] = [
    { id: "store", header: "Store", accessorFn: (l) => placeName(l.locationId) },
    { id: "sku", header: "SKU", accessorFn: (l) => skuLabel(l.skuId, styles) },
    { id: "ready", header: "Ready", meta: { numeric: true }, accessorFn: ready },
    {
      id: "min",
      header: "Min",
      meta: { numeric: true },
      accessorFn: (l) => l.min,
      cell: ({ row: { original: l } }) =>
        manage ? <Input aria-label={`Minimum for ${skuLabel(l.skuId, styles)} at ${placeName(l.locationId)}`} className="ml-auto w-20" type="number" inputMode="numeric" value={drafts[l.id]?.min ?? String(l.min)} onChange={(e) => edit(l, { min: e.target.value })} /> : l.min,
    },
    {
      id: "max",
      header: "Max",
      meta: { numeric: true },
      accessorFn: (l) => l.max,
      cell: ({ row: { original: l } }) =>
        manage ? <Input aria-label={`Maximum for ${skuLabel(l.skuId, styles)} at ${placeName(l.locationId)}`} className="ml-auto w-20" type="number" inputMode="numeric" value={drafts[l.id]?.max ?? String(l.max)} onChange={(e) => edit(l, { max: e.target.value })} /> : l.max,
    },
    {
      id: "status",
      header: "Status",
      accessorFn: (l) => (belowMin(l, ready(l)) ? "Below min" : "OK"),
      cell: ({ row: { original: l } }) => (
        <span className="flex flex-col items-start gap-1">
          {belowMin(l, ready(l)) && <StatusPill tone={statusTone("running low")}>Below min</StatusPill>}
          {errors[l.id] && <FieldError>{errors[l.id]}</FieldError>}
        </span>
      ),
    },
    ...(manage
      ? [
          {
            id: "save",
            header: "",
            enableSorting: false,
            cell: ({ row: { original: l } }: { row: { original: StockLevel } }) =>
              drafts[l.id] ? (
                <Button size="sm" onClick={() => void save(l)} loading={update.isPending}>
                  Save
                </Button>
              ) : null,
          },
        ]
      : []),
  ];

  if (isPending || m.loading) return <Skeleton className="h-64 w-full" aria-busy />;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Stock"
        title="Stock levels"
        subtitle={`${below} of ${all.length} store levels are below their minimum.${manage ? "" : " You can view the levels but not change them."}`}
      />
      <div className="flex flex-wrap items-center gap-4">
        <FilterChips aria-label="Store" options={[{ value: "all", label: "All stores" }, ...stores.map((id) => ({ value: id, label: placeName(id) }))]} value={store} onValueChange={setStore} />
        <Select value={style} onValueChange={setStyle}>
          <SelectTrigger aria-label="Style" className="w-56">
            <SelectValue placeholder="All styles" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All styles</SelectItem>
            {styles.filter((s) => all.some((l) => styleOf(l.skuId) === s.id)).map((s) => (
              <SelectItem key={s.id} value={s.id}>
                {s.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <DataTable data={rows} columns={columns} caption={`${rows.length} of ${all.length} levels`} searchable emptyText="No level matches this filter." />
    </div>
  );
}
