"use client";

import * as React from "react";
import { flushSync } from "react-dom";
import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type ColumnFiltersState,
  type SortingFn,
  type SortingState,
} from "@tanstack/react-table";
import { ChevronDown, ChevronsUpDown, ChevronUp } from "lucide-react";

import { cn } from "../lib/utils";
import { Button } from "./button";
import { Checkbox } from "./checkbox";
import { EmptyState } from "./misc";
import { Input } from "./input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./field";
import { Skeleton } from "./skeleton";

declare module "@tanstack/react-table" {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface ColumnMeta<TData, TValue> {
    /** Right-aligned, mono, tabular. */
    numeric?: boolean;
    /** Amber fill on this cell for rows where it returns true (a difference, out of tolerance). */
    highlight?: (row: TData) => boolean;
  }
}

const PAGE_SIZES = [25, 50, 100];
const SKELETON_ROWS = 5;

// Text that is nothing but an amount: sign, the app's currencies, digits with commas, decimals, one of the app's units. "(…)" is checked apart.
// Only these words: "13 Apr", "GRN 213" or "7 Bays" are not amounts.
const CODE = "INR|SGD|USD|EUR|CNY";
const AMOUNT = new RegExp(
  `^([-−])?(₹|S\\$|\\$|€|£|(?:${CODE}) )?\\s?([-−])?(\\d+(?:,\\d{2,3})*(?:\\.\\d+)?)( ?%| (?:m|kg|cm|rolls?|pcs|pieces?|days?|${CODE}))?$`,
);

/** The number in a formatted amount, or undefined. A bare whole number ("1002") is left alone: it may be a code or a phone number. */
function amountOf(value: unknown): number | undefined {
  if (typeof value !== "string") return undefined;
  const bracketed = value.startsWith("(") && value.endsWith(")");
  const m = AMOUNT.exec(bracketed ? value.slice(1, -1) : value);
  if (!m) return undefined;
  const [, sign, currency, innerSign, digits, unit] = m;
  if (!currency && !unit && !/[.,]/.test(digits)) return undefined;
  const n = Number(digits.replaceAll(",", ""));
  return sign || innerSign || bracketed ? -n : n;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const autoSorting = new WeakMap<object, { rows: unknown; sort: SortingFn<any> }>();

/** The sorting of every column without its own: two amounts by their number, and any other text before an amount. Two that are not amounts: as TanStack would sort them by itself. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const byAmount: SortingFn<any> = (a, b, columnId) => {
  const x = amountOf(a.getValue(columnId));
  const y = amountOf(b.getValue(columnId));
  if (x !== undefined && y !== undefined) return Math.sign(x - y);
  // Never compared as text with an amount: that gave circles ("—" < "9 m" < "−5 m" < "—") and an order that depended on the start.
  if (x !== undefined || y !== undefined) return x === undefined ? -1 : 1;
  const { table, column } = a.getAllCells().find((c) => c.column.id === columnId)!.getContext();
  const rows = table.getFilteredRowModel().flatRows;
  let auto = autoSorting.get(column);
  if (auto?.rows !== rows) autoSorting.set(column, (auto = { rows, sort: column.getAutoSortingFn() }));
  return auto.sort(a, b, columnId);
};
const DEFAULT_COLUMN = { sortingFn: byAmount };

type DataTableSelection<T> = {
  selected: readonly string[];
  onChange: (ids: string[]) => void;
  rowId: (row: T) => string;
  label: (row: T) => string;
  canSelect?: (row: T) => boolean;
};

type DataTableProps<T> = {
  data: T[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  columns: ColumnDef<T, any>[];
  /** Caption line below the table; also its accessible name. */
  caption: string;
  onRowClick?: (row: T) => void;
  /** Shows a search box that filters every column. */
  searchable?: boolean;
  columnFilters?: ColumnFiltersState;
  /** Whole-row warning tint. */
  highlightRow?: (row: T) => boolean;
  loading?: boolean;
  emptyText?: string;
  className?: string;
  /** Adds a leading checkbox column. Controlled; no select-all. */
  selection?: DataTableSelection<T>;
};

/** One stable component for every cell and header. It calls the column's function instead of using it as a component type, so a new function re-renders the cell and does not replace it. Hooks inside a cell function keep working. */
function Slot<C extends object>({ render, ctx }: { render: unknown; ctx: C }): React.ReactNode {
  return typeof render === "function" && !render.prototype?.isReactComponent
    ? render(ctx)
    : flexRender(render as Parameters<typeof flexRender<C>>[0], ctx);
}

function DataTable<T>({
  data,
  columns,
  caption,
  onRowClick,
  searchable = false,
  columnFilters,
  highlightRow,
  loading = false,
  emptyText = "Nothing to show here.",
  className,
  selection,
}: DataTableProps<T>) {
  const [sorting, setSorting] = React.useState<SortingState>([]);
  const [globalFilter, setGlobalFilter] = React.useState("");
  const [pagination, setPagination] = React.useState({ pageIndex: 0, pageSize: PAGE_SIZES[0] });

  const allColumns = React.useMemo<ColumnDef<T, any>[]>( // eslint-disable-line @typescript-eslint/no-explicit-any
    () =>
      selection
        ? [
            {
              id: "__select",
              enableSorting: false,
              header: () => <span className="sr-only">Select</span>,
              cell: ({ row }) => {
                const id = selection.rowId(row.original);
                const disabled = selection.canSelect ? !selection.canSelect(row.original) : false;
                return (
                  <Checkbox
                    aria-label={selection.label(row.original)}
                    checked={selection.selected.includes(id)}
                    disabled={disabled}
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => e.stopPropagation()}
                    onChange={(e) =>
                      !disabled &&
                      selection.onChange(
                        e.target.checked
                          ? [...selection.selected.filter((x) => x !== id), id]
                          : selection.selected.filter((x) => x !== id),
                      )
                    }
                  />
                );
              },
            },
            ...columns,
          ]
        : columns,
    [columns, selection],
  );

  // A cell keeps its state (an open box, a busy button), so a row is known by its record, not its place, when it can be.
  const getRowId = React.useMemo(() => {
    const ids = data.map((row) => (row as { id?: unknown }).id);
    return ids.every((id) => typeof id === "string") && new Set(ids).size === ids.length
      ? (row: T) => (row as { id: string }).id
      : undefined;
  }, [data]);

  const table = useReactTable({
    data,
    getRowId,
    columns: allColumns,
    defaultColumn: DEFAULT_COLUMN,
    state: { sorting, globalFilter, pagination, ...(columnFilters ? { columnFilters } : {}) },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    onPaginationChange: setPagination,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
  });

  const total = table.getFilteredRowModel().rows.length;
  const rows = table.getRowModel().rows;
  const colCount = table.getVisibleLeafColumns().length;
  const from = total === 0 ? 0 : pagination.pageIndex * pagination.pageSize + 1;
  const to = Math.min(total, (pagination.pageIndex + 1) * pagination.pageSize);

  React.useEffect(() => {
    setPagination((p) => {
      const last = Math.max(0, Math.ceil(total / p.pageSize) - 1);
      return p.pageIndex > last ? { ...p, pageIndex: last } : p;
    });
  }, [total]);

  React.useEffect(() => {
    setPagination((p) => (p.pageIndex === 0 ? p : { ...p, pageIndex: 0 }));
  }, [globalFilter, columnFilters]);

  // A printed table holds every row: all on one page while printing, then back to what the person had.
  // flushSync, because the browser prints as soon as the event returns.
  // While printing, headings are plain text: a browser does not repeat a heading that holds a button on the next page.
  const [printing, setPrinting] = React.useState(false);
  const beforePrint = React.useRef<typeof pagination>(undefined);
  React.useEffect(() => {
    const showAll = () =>
      flushSync(() => {
        setPrinting(true);
        setPagination((p) => {
          beforePrint.current ??= p;
          return { pageIndex: 0, pageSize: Math.max(data.length, 1) };
        });
      });
    const restore = () => {
      setPrinting(false);
      const saved = beforePrint.current;
      beforePrint.current = undefined;
      if (saved) setPagination(saved);
    };
    window.addEventListener("beforeprint", showAll);
    window.addEventListener("afterprint", restore);
    return () => {
      window.removeEventListener("beforeprint", showAll);
      window.removeEventListener("afterprint", restore);
    };
  }, [data.length]);

  const fmt = (n: number) => n.toLocaleString("en-IN");

  return (
    <div data-slot="data-table" className={cn("flex flex-col gap-3", className)}>
      {searchable ? (
        <Input
          type="search"
          aria-label="Search the table"
          placeholder="Search"
          value={globalFilter}
          onChange={(e) => setGlobalFilter(e.target.value)}
          className="max-w-xs print:hidden"
        />
      ) : null}
      <div className="overflow-x-auto rounded-lg bg-card text-card-foreground shadow-card">
        <table className="w-full border-collapse text-[13.5px]" aria-busy={loading || undefined}>
          <thead>
            {table.getHeaderGroups().map((group) => (
              <tr key={group.id} className="h-[var(--row-header-height)] bg-muted">
                {group.headers.map((header) => {
                  const numeric = header.column.columnDef.meta?.numeric;
                  const sorted = header.column.getIsSorted();
                  const label = <Slot render={header.column.columnDef.header} ctx={header.getContext()} />;
                  return (
                    <th
                      key={header.id}
                      scope="col"
                      aria-sort={sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : undefined}
                      className={cn(
                        "px-4 text-xs font-medium text-muted-foreground",
                        numeric ? "text-right" : "text-left",
                      )}
                    >
                      {header.isPlaceholder ? null : header.column.getCanSort() && !printing ? (
                        <button
                          type="button"
                          onClick={header.column.getToggleSortingHandler()}
                          className={cn(
                            "inline-flex items-center gap-1 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring",
                            numeric && "flex-row-reverse",
                          )}
                        >
                          {label}
                          {sorted === "asc" ? (
                            <ChevronUp aria-hidden className="size-3.5 print:hidden" />
                          ) : sorted === "desc" ? (
                            <ChevronDown aria-hidden className="size-3.5 print:hidden" />
                          ) : (
                            <ChevronsUpDown aria-hidden className="size-3.5 print:hidden" />
                          )}
                        </button>
                      ) : (
                        label
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody>
            {loading
              ? Array.from({ length: SKELETON_ROWS }, (_, i) => (
                  <tr key={i} className="h-[var(--row-height)] border-b border-border">
                    <td colSpan={colCount} className="px-4">
                      <Skeleton className="h-4 w-full" />
                    </td>
                  </tr>
                ))
              : rows.map((row) => (
                  <tr
                    key={row.id}
                    onClick={onRowClick ? () => onRowClick(row.original) : undefined}
                    onKeyDown={
                      onRowClick
                        ? (e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              onRowClick(row.original);
                            }
                          }
                        : undefined
                    }
                    tabIndex={onRowClick ? 0 : undefined}
                    className={cn(
                      "h-[var(--row-height)] border-b border-border last:border-b-0",
                      highlightRow?.(row.original) && "bg-highlight-row",
                      onRowClick &&
                        "cursor-pointer outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                    )}
                  >
                    {row.getVisibleCells().map((cell) => {
                      const meta = cell.column.columnDef.meta;
                      return (
                        <td
                          key={cell.id}
                          data-numeric={meta?.numeric ? "" : undefined}
                          className={cn(
                            "px-4",
                            meta?.numeric && "text-right font-mono text-[13px] font-semibold",
                            meta?.highlight?.(row.original) && "bg-highlight text-status-amber-foreground",
                          )}
                        >
                          <Slot render={cell.column.columnDef.cell} ctx={cell.getContext()} />
                        </td>
                      );
                    })}
                  </tr>
                ))}
          </tbody>
          <caption className="caption-bottom px-4 py-2 text-left text-xs text-muted-foreground">
            {caption}
          </caption>
        </table>
        {!loading && total === 0 ? <EmptyState title={emptyText} /> : null}
      </div>
      {total > 0 && !loading ? (
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground print:hidden">
          <span data-numeric>
            {fmt(from)}–{fmt(to)} of {fmt(total)}
          </span>
          <div className="flex items-center gap-2">
            <Select
              value={String(pagination.pageSize)}
              onValueChange={(v) => table.setPageSize(Number(v))}
            >
              <SelectTrigger aria-label="Rows per page" className="h-8 w-20">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PAGE_SIZES.map((n) => (
                  <SelectItem key={n} value={String(n)}>
                    {n}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button variant="outline" size="sm" onClick={() => table.previousPage()} disabled={!table.getCanPreviousPage()}>
              Previous
            </Button>
            <Button variant="outline" size="sm" onClick={() => table.nextPage()} disabled={!table.getCanNextPage()}>
              Next
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export { DataTable };
