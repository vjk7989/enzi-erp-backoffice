"use client";

import { canSee } from "@enzi/domain/access";
import { localToday } from "@enzi/domain/dates";
import { fiscalYearPeriods, periodOf } from "@enzi/domain/finance/calendar";
import { fromMinor } from "@enzi/domain/finance/money";
import { inventoryTurns, turnsLines, type TurnsRow } from "@enzi/domain/finance/turns";
import type { LevelKind } from "@enzi/domain/product/hierarchy";
import { MOVEMENT_KINDS, reverse, type Movement, type MovementKind } from "@enzi/domain/stock/ledger";
import { Button, DataTable, Field, FilterChips, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, formatDate, formatINR, formatMoney } from "@enzi/ui";
import { useSearchParams } from "next/navigation";
import { useMemo, useState, type ComponentProps } from "react";
import { useSession } from "@/src/data/session";
import { AccessDenied } from "@/src/shell/access-denied";
import { PageHeader } from "@/src/shell/page-header";
import { downloadCsv, toCsv, type CsvCell } from "@/src/modules/buying/reports/csv";
import { useMasters } from "@/src/modules/buying/masters";
import { materialHooks } from "@/src/modules/buying/materials/data";
import { ALL_ROWS, poHooks } from "@/src/modules/buying/purchase-orders/data";
import { receiptHooks } from "@/src/modules/buying/receipts/data";
import { bookHooks } from "@/src/modules/money/data";
import { landedCostHooks, valuation, type ValuationInputs } from "@/src/modules/money/landed-costs/data";
import { useProductTree } from "../product-setup/data";
import { useAppendMovements, useMovements } from "../ledger/data";
import { ALL as ALL_STYLES, stylesHooks } from "../styles/data";
import { ALL as ALL_LEVELS, levelHooks } from "../levels/data";
import { ALL as ALL_TRANSFERS, transferHooks } from "../transfers/data";
import { statusLabel } from "../transfers/ui";
import { STATE_LABEL } from "../overview/views";
import { ReverseDialog } from "./reverse-dialog";
import { AGEING_BUCKETS, ageingRows, dateOf, isReversed, movementRegister, onHandRows, reversalLegs, reversible, skusOfStyles, levelRows, stockOuts, transferRegister, valuationRows } from "./aggregate";

const REPORTS = [
  { value: "on-hand", label: "On hand" },
  { value: "movements", label: "Movements register" },
  { value: "stock-outs", label: "Stock-outs" },
  { value: "valuation", label: "Valuation" },
  { value: "ageing", label: "Stock ageing" },
  { value: "product-level", label: "By product level" },
  { value: "transfers", label: "Transfer register" },
  { value: "turns", label: "Inventory turns" },
];
const GROUPS = [
  { value: "store", label: "Store" },
  { value: "department", label: "Department" },
  { value: "style", label: "Style" },
];
const EVERY = { pageSize: 10_000 } as const;

interface Col {
  header: string;
  numeric?: boolean;
  /** How the value reads on screen; the CSV always gets the raw value. */
  show?: (v: CsvCell) => string;
}
interface Table {
  title: string;
  note?: string;
  cols: Col[];
  rows: CsvCell[][];
  /** Ageing and By product level: the totals line, shown above the table and last in the CSV; not a table row. */
  totals?: CsvCell[];
  /** Inventory turns only: SKUs without a cost and costs that could not be worked, under the table. */
  footnote?: string;
  /** Movements register only: the movement behind each row. */
  movementIds?: string[];
}

const reverseText = (x: Movement) => {
  const n = Math.abs(x.qty);
  if (x.kind === "bin-move") return `Reverse bin-move of ${n} pieces. Both sides are reversed.`;
  return `Reverse ${x.kind}, ${x.qty < 0 ? "removing" : "adding"} ${n} pieces.`;
};
const LEVELS: { value: LevelKind; label: string }[] = [
  { value: "division", label: "Division" },
  { value: "section", label: "Section" },
  { value: "department", label: "Department" },
];
const inr =(v: CsvCell) => formatINR(Number(v));
const date = (v: CsvCell) => (v === "" ? "" : formatDate(String(v)));

export function StockReportsPage() {
  const { user, can } = useSession();
  const append = useAppendMovements();
  const [reversing, setReversing] = useState<Movement | null>(null);
  const m = useMasters();
  const mv = useMovements();
  const sty = stylesHooks.useList(ALL_STYLES);
  const lv = levelHooks.useList(ALL_LEVELS);
  const tr = transferHooks.useList(ALL_TRANSFERS);
  const tree = useProductTree();

  const today = localToday();
  const asked = useSearchParams().get("report");
  const [report, setReport] = useState(REPORTS.some((r) => r.value === asked) ? (asked as string) : "on-hand");
  const [level, setLevel] = useState<LevelKind>("department");
  const [asOf, setAsOf] = useState(today);
  const [from, setFrom] = useState(`${today.slice(0, 4)}-01-01`);
  const [to, setTo] = useState(today);
  const [kind, setKind] = useState<MovementKind | "">("");
  const [placeId, setPlaceId] = useState("");
  const [skuId, setSkuId] = useState("");
  const month = periodOf(fiscalYearPeriods(1, Number(today.slice(0, 4))), today)!;
  const [bookId, setBookId] = useState("co-in");
  const [groupBy, setGroupBy] = useState("store");
  const [turnsFrom, setTurnsFrom] = useState(month.start);
  const [turnsTo, setTurnsTo] = useState(month.end);
  const books = bookHooks.useList(EVERY);
  const receipts = receiptHooks.useList(ALL_ROWS);
  const pos = poHooks.useList(ALL_ROWS);
  const materials = materialHooks.useList(EVERY);
  const lcs = landedCostHooks.useList(EVERY);
  const turnsLoading = [books, receipts, pos, materials, lcs, mv, sty].some((q) => q.isPending) || tree.isPending || m.loading;
  const ccy = books.data?.items.find((b) => b.companyId === bookId)?.currency ?? "INR";

  const movements = useMemo(() => mv.data ?? [], [mv.data]);
  const styles = useMemo(() => sty.data?.items ?? [], [sty.data]);
  const skus = useMemo(() => skusOfStyles(styles), [styles]);
  const rangeInvalid = report === "movements" && from !== "" && to !== "" && to < from;

  const turnsInvalid = report === "turns" && (turnsFrom === "" || turnsTo === "" || turnsTo < turnsFrom);

  const turnsTable = (): Table | null => {
    if (turnsInvalid) return null;
    const table: Table = {
      title: "Inventory turns",
      note: "Finance valuation (moving average); COGS = pieces sold × average cost at the end date.",
      cols: [
        { header: "Name" },
        ...["COGS", "Opening value", "Closing value", "Average"].map((header) => ({ header, numeric: true, show: (v: CsvCell) => formatMoney(Number(v), ccy) })),
        { header: "Turns", numeric: true, show: (v) => (typeof v === "number" ? v.toFixed(2) : String(v)) },
        { header: "Days on hand", numeric: true, show: (v) => (typeof v === "number" ? v.toFixed(1) : String(v)) },
      ],
      rows: [],
    };
    if (turnsLoading) return table;
    const inputs: ValuationInputs = {
      receipts: receipts.data!.items,
      pos: pos.data!.items,
      materials: materials.data!.items,
      landedCosts: lcs.data!.items,
      rates: m.fx,
      books: books.data!.items,
      styles,
      movements,
      journals: [],
    };
    const problems = new Set<string>();
    const costsAt = (date: string) => {
      const v = valuation(inputs, bookId, date);
      (v.ok ? v.patch.problems : [v.error]).forEach((p) => problems.add(p));
      return v.ok ? v.patch.costs : {};
    };
    const styleOfSku = new Map(skus.map((k) => [k.id, styles.find((s) => s.id === k.styleId)]));
    const keyOf = (x: Movement) => {
      if (groupBy === "store") return { key: x.locationId, label: m.location(x.locationId)?.name ?? x.locationId };
      const style = styleOfSku.get(x.skuId);
      if (groupBy === "style") return { key: style?.id ?? "", label: style?.name ?? "No style" };
      const department = tree.departments.find((d) => d.id === style?.departmentId);
      return { key: department?.id ?? "", label: department?.name ?? "No department" };
    };
    const built = turnsLines(movements.filter((x) => x.ownerId === bookId), costsAt, turnsFrom, turnsTo, keyOf);
    if (!built.ok) return { ...table, footnote: built.error };
    const days = (Date.parse(turnsTo) - Date.parse(turnsFrom)) / 86_400_000 + 1;
    const { rows, total } = inventoryTurns(built.patch.lines, days);
    const cells = (r: TurnsRow): CsvCell[] => [r.label, ...[r.cogsMinor, r.openingMinor, r.closingMinor, r.averageMinor].map((v) => fromMinor(v, ccy)), r.turns ?? "–", r.daysOnHand ?? "–"];
    const unvalued = built.patch.unvalued.map((id) => skus.find((k) => k.id === id)?.code ?? id);
    if (unvalued.length > 0) problems.add(`No cost yet for: ${unvalued.join(", ")}.`);
    return { ...table, rows: rows.map(cells), ...(rows.length > 0 ? { totals: cells(total) } : {}), footnote: [...problems].join(" ") };
  };

  const table = useMemo<Table | null>(() => {
    const place = (id: string) => m.location(id)?.name ?? id;
    const skuCode = (id: string) => skus.find((k) => k.id === id)?.code ?? id;
    const owner = (id: string) => m.companies.find((c) => c.id === id)?.name ?? id;
    switch (report) {
      case "on-hand":
        return {
          title: "On hand",
          note: "Ledger movements up to and including the date.",
          cols: [{ header: "SKU" }, { header: "Place" }, { header: "State" }, { header: "Pieces", numeric: true }],
          rows: onHandRows(movements, asOf).map((r) => [skuCode(r.skuId), place(r.locationId), STATE_LABEL[r.state], r.qty]),
        };
      case "movements":
        if (rangeInvalid) return null;
        return {
          title: "Movements register",
          cols: [
            { header: "Date", show: date },
            { header: "Kind" },
            { header: "SKU" },
            { header: "Place" },
            { header: "State" },
            { header: "Pieces", numeric: true },
            { header: "Reason" },
          ],
          movementIds: movementRegister(movements, { from, to, kind, locationId: placeId, skuId }).map((x) => x.id),
          rows: movementRegister(movements, { from, to, kind, locationId: placeId, skuId }).map((x) => [
            dateOf(x.at),
            x.kind,
            skuCode(x.skuId),
            place(x.locationId),
            STATE_LABEL[x.state],
            x.qty,
            x.reason ?? "",
          ]),
        };
      case "stock-outs":
        return {
          title: "Stock-outs",
          note: "As of now. An active SKU with nothing ready to sell at a store that keeps a minimum for it or held it before.",
          cols: [{ header: "Store" }, { header: "SKU" }],
          rows: stockOuts(
            movements,
            m.locations.filter((l) => l.kind === "store" && l.status !== "inactive").map((l) => l.id),
            skus.filter((k) => styles.find((s) => s.id === k.styleId)?.status === "active").map((k) => k.id),
            lv.data?.items ?? [],
          ).map((o) => [place(o.storeId), skuCode(o.skuId)]),
        };
      case "ageing": {
        const rows = ageingRows(movements, asOf, { locationId: placeId });
        const sum = (i: number) => Math.round(rows.reduce((t, r) => t + (i < 4 ? r.buckets[i] : r.total), 0) * 1000) / 1000;
        return {
          title: "Stock ageing",
          note: "Pieces on hand at each place, every state except on-the-way, by days since they arrived there (oldest pieces leave first).",
          cols: [{ header: "SKU" }, { header: "Place" }, ...AGEING_BUCKETS.map((b) => ({ header: `${b} days`, numeric: true })), { header: "Total", numeric: true }],
          rows: rows.map((r) => [skuCode(r.skuId), place(r.locationId), ...r.buckets, r.total]),
          ...(rows.length > 0 ? { totals: ["Total", "", sum(0), sum(1), sum(2), sum(3), sum(4)] } : {}),
        };
      }
      case "valuation":
        return {
          title: "Valuation",
          note: "Pieces in every state times the style cost, as of the date, by place and owning company.",
          cols: [{ header: "Place" }, { header: "Owner" }, { header: "Pieces", numeric: true }, { header: "Value", numeric: true, show: inr }],
          rows: valuationRows(movements, styles, asOf).map((r) => [place(r.locationId), owner(r.ownerId), r.qty, r.value]),
        };
      case "product-level": {
        const rows = levelRows(movements, styles, tree, asOf, level);
        const sum = (f: (r: (typeof rows)[number]) => number) => Math.round(rows.reduce((t, r) => t + f(r), 0) * 1000) / 1000;
        return {
          title: "By product level",
          note: "Pieces in every state times the style cost, as of the date. A style is reported under its current department.",
          cols: [{ header: "Level" }, { header: "Styles", numeric: true }, { header: "Pieces", numeric: true }, { header: "Value", numeric: true, show: inr }],
          rows: rows.map((r): CsvCell[] => [r.name, r.styles, r.qty, r.value]),
          ...(rows.length > 0 ? { totals: ["Total", sum((r) => r.styles), sum((r) => r.qty), sum((r) => r.value)] } : {}),
        };
      }
      case "transfers":
        return {
          title: "Transfer register",
          cols: [
            { header: "Transfer" },
            { header: "From" },
            { header: "To" },
            { header: "Status" },
            { header: "Sent", numeric: true },
            { header: "Received", numeric: true },
            { header: "Missing", numeric: true },
            { header: "Resolved", numeric: true },
          ],
          rows: transferRegister(tr.data?.items ?? []).map((r) => [
            r.transfer.number,
            place(r.transfer.fromLocationId),
            place(r.transfer.toLocationId),
            statusLabel(r.transfer.status),
            r.sent,
            r.received,
            r.missing,
            r.resolved,
          ]),
        };
      case "turns":
        return turnsTable();
      default:
        return null;
    }
  }, [report, asOf, level, tree, from, to, kind, placeId, skuId, rangeInvalid, movements, styles, skus, tr.data, lv.data, m.locations, m.companies, bookId, groupBy, turnsFrom, turnsTo, turnsLoading, receipts.data, pos.data, materials.data, lcs.data, books.data, m.fx]); // eslint-disable-line react-hooks/exhaustive-deps

  const columns: ComponentProps<typeof DataTable<CsvCell[]>>["columns"] = (table?.cols ?? []).map((c, i) => ({
    id: `c${i}`,
    header: c.header,
    accessorFn: (r: CsvCell[]) => r[i],
    meta: { numeric: c.numeric },
    cell: ({ getValue }: { getValue: () => unknown }) => {
      const v = getValue() as CsvCell;
      return c.show ? c.show(v) : String(v);
    },
  }));

  const withActions = report === "movements" && table?.movementIds !== undefined;
  if (withActions) {
    columns.push({
      id: "action",
      header: "Action",
      accessorFn: (r: CsvCell[]) => r[r.length - 1],
      cell: ({ getValue }: { getValue: () => unknown }) => {
        const x = movements.find((y) => y.id === getValue());
        if (!x) return null;
        if (x.kind === "reversal") return "Reversal";
        if (isReversed(x, movements)) return "Reversed";
        if (!reversible(x.kind) || !can("stock.adjust")) return null;
        return (
          <Button variant="outline" size="sm" onClick={() => setReversing(x)}>
            Reverse…
          </Button>
        );
      },
    });
  }

  const reverseIt = async (x: Movement, reason: string): Promise<string | undefined> => {
    try {
      await append.mutateAsync(reversalLegs(x, movements).map((l) => reverse(l, user.name, reason)));
      return undefined;
    } catch (e) {
      const errors = (e as { fieldErrors?: Record<string, string[]> }).fieldErrors;
      return errors ? Object.values(errors).flat()[0] : "The movement could not be reversed.";
    }
  };

  const exportCsv = () => {
    if (table) downloadCsv(`stock-${report}-${report === "movements" ? `${from}-to-${to}` : report === "turns" ? `${turnsFrom}-to-${turnsTo}` : report === "on-hand" || report === "valuation" || report === "ageing" || report === "product-level" ? asOf : today}.csv`, toCsv(table.cols.map((c) => c.header), table.totals ? [...table.rows, table.totals] : table.rows));
  };

  if (!canSee(user, "stock")) return <AccessDenied area="Stock" />;

  const placeField = (
        <Field label="Place" htmlFor="srep-place">
          <Select value={placeId || "all"} onValueChange={(v) => setPlaceId(v === "all" ? "" : v)}>
            <SelectTrigger id="srep-place" className="w-52">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All places</SelectItem>
              {m.locations.map((l) => (
                <SelectItem key={l.id} value={l.id}>
                  {l.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
  );

  const needsAsOf = report === "on-hand" || report === "valuation" || report === "ageing" || report === "product-level";
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Stock"
        title="Reports"
        subtitle="Pick a report, set the date or period, and download what you see."
        actions={
          table && table.rows.length > 0 && (
            <Button variant="outline" onClick={exportCsv}>
              Download as CSV
            </Button>
          )
        }
      />
      <FilterChips aria-label="Report" options={REPORTS} value={report} onValueChange={setReport} />
      {(needsAsOf || report === "movements") && (
        <div className="flex flex-wrap items-end gap-4">
          {needsAsOf && (
            <Field label="As of" htmlFor="srep-asof">
              <Input id="srep-asof" type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} className="w-40" />
            </Field>
          )}
          {report === "ageing" && placeField}
          {report === "product-level" && (
            <Field label="Level" htmlFor="srep-level">
              <Select value={level} onValueChange={(v) => setLevel(v as LevelKind)}>
                <SelectTrigger id="srep-level" className="w-44">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {LEVELS.map((l) => (
                    <SelectItem key={l.value} value={l.value}>
                      {l.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}
          {report === "movements" && (
            <>
              <Field label="From" htmlFor="srep-from">
                <Input id="srep-from" type="date" max={to || undefined} value={from} onChange={(e) => setFrom(e.target.value)} className="w-40" />
              </Field>
              <Field label="To" htmlFor="srep-to" error={rangeInvalid ? "The end date is before the start date." : undefined}>
                <Input id="srep-to" type="date" min={from || undefined} value={to} onChange={(e) => setTo(e.target.value)} className="w-40" />
              </Field>
              <Field label="Kind" htmlFor="srep-kind">
                <Select value={kind || "all"} onValueChange={(v) => setKind(v === "all" ? "" : (v as MovementKind))}>
                  <SelectTrigger id="srep-kind" className="w-44">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All kinds</SelectItem>
                    {MOVEMENT_KINDS.map((k) => (
                      <SelectItem key={k} value={k}>
                        {k}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              {placeField}
              <Field label="SKU" htmlFor="srep-sku">
                <Select value={skuId || "all"} onValueChange={(v) => setSkuId(v === "all" ? "" : v)}>
                  <SelectTrigger id="srep-sku" className="w-64">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All SKUs</SelectItem>
                    {skus.map((k) => (
                      <SelectItem key={k.id} value={k.id}>
                        {k.code}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </>
          )}
        </div>
      )}
      {report === "turns" && (
        <div className="flex flex-wrap items-end gap-4">
          <Field label="Company" htmlFor="srep-company">
            <Select value={bookId} onValueChange={setBookId}>
              <SelectTrigger id="srep-company" className="w-56">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(books.data?.items ?? []).filter((b) => b.status === "active").map((b) => (
                  <SelectItem key={b.companyId} value={b.companyId}>
                    {m.company(b.companyId)?.name ?? b.companyId}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Group by" htmlFor="srep-group">
            <Select value={groupBy} onValueChange={setGroupBy}>
              <SelectTrigger id="srep-group" className="w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {GROUPS.map((g) => (
                  <SelectItem key={g.value} value={g.value}>
                    {g.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="From" htmlFor="srep-turns-from">
            <Input id="srep-turns-from" type="date" max={turnsTo || undefined} value={turnsFrom} onChange={(e) => setTurnsFrom(e.target.value)} className="w-40" />
          </Field>
          <Field label="To" htmlFor="srep-turns-to" error={turnsInvalid ? "Give a start date and an end date that is not before it." : undefined}>
            <Input id="srep-turns-to" type="date" min={turnsFrom || undefined} value={turnsTo} onChange={(e) => setTurnsTo(e.target.value)} className="w-40" />
          </Field>
        </div>
      )}
      {table ? (
        <section aria-labelledby="srep-title" className="flex flex-col gap-2">
          <h2 id="srep-title" className="font-display text-base font-semibold">
            {table.title}
          </h2>
          {table.note && <p className="text-xs text-muted-foreground">{table.note}</p>}
          {table.totals && (
            <p className="text-sm font-medium" aria-label="Totals">
              {report === "turns"
                ? `Total: ${table.cols.slice(1).map((c, i) => `${c.header} ${c.show!(table.totals![i + 1]!)}`).join(" · ")}`
                : report === "product-level"
                ? `Total: ${table.totals[1]} styles · ${table.totals[2]} pieces · ${inr(table.totals[3])}`
                : `Total on hand: ${table.totals[6]} pieces (${AGEING_BUCKETS.map((b, i) => `${b} days: ${table.totals![2 + i]}`).join(" · ")})`}
            </p>
          )}
          <DataTable
            data={withActions ? table.rows.map((r, i) => Object.assign([...r, table.movementIds![i]!], { id: table.movementIds![i] })) : table.rows}
            columns={columns}
            caption={`${table.rows.length} ${table.rows.length === 1 ? "row" : "rows"}`}
            loading={(report === "turns" && turnsLoading) || tree.isPending || lv.isPending || mv.isPending || sty.isPending || tr.isPending || m.loading}
            emptyText="Nothing matches."
          />
          {table.footnote && <p className="text-sm text-muted-foreground">{table.footnote}</p>}
        </section>
      ) : null}
      {reversing && (
        <ReverseDialog
          description={reverseText(reversing)}
          onConfirm={(reason) => reverseIt(reversing, reason)}
          onClose={() => setReversing(null)}
        />
      )}
    </div>
  );
}
