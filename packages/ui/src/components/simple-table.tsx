import type { ReactNode } from "react";

import { cn } from "../lib/utils";

type Cells = Record<string, ReactNode>;

export type SimpleTableProps = {
  columns: { key: string; header: ReactNode; align?: "left" | "right"; className?: string }[];
  rows: Cells[];
  /** Accessible name; rendered visually hidden. */
  caption?: string;
  /** Totals rows, rendered in a tfoot. */
  footer?: Cells[];
  dense?: boolean;
  className?: string;
};

/** Small read-only table (print views, summaries): no paging, search or sort. */
export function SimpleTable({ columns, rows, caption, footer, dense, className }: SimpleTableProps) {
  const cellClass = (c: SimpleTableProps["columns"][number]) =>
    cn(dense ? "px-3 py-1" : "px-4 py-2", c.align === "right" ? "text-right" : "text-left", c.className);
  const body = (list: Cells[], foot: boolean) =>
    list.map((row, i) => (
      <tr key={i} className={foot ? "font-semibold" : "border-b border-border last:border-b-0"}>
        {columns.map((c) => (
          <td key={c.key} className={cellClass(c)}>
            {row[c.key]}
          </td>
        ))}
      </tr>
    ));
  return (
    <div className="overflow-x-auto rounded-lg bg-card text-card-foreground shadow-card">
      <table data-slot="simple-table" className={cn("w-full border-collapse text-[13.5px]", className)}>
        {caption ? <caption className="sr-only">{caption}</caption> : null}
        <thead>
          <tr className="bg-muted">
            {columns.map((c) => (
              <th key={c.key} scope="col" className={cn(cellClass(c), "text-xs font-medium text-muted-foreground")}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{body(rows, false)}</tbody>
        {footer?.length ? <tfoot className="border-t border-border">{body(footer, true)}</tfoot> : null}
      </table>
    </div>
  );
}
