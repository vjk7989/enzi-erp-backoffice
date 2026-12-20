import { DataTable } from "@enzi/ui";
import type { ComponentProps, ReactNode } from "react";
import { PageHeader } from "./page-header";

type ListScreenProps<T> = Omit<ComponentProps<typeof DataTable<T>>, "data" | "caption"> & {
  eyebrow: string;
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  /** Chips and select filters; wrapped in one row. */
  filters?: ReactNode;
  rows: T[];
  /** Count before filtering; the caption reads "N of M noun". */
  total: number;
  noun: string;
  /** Replaces the default caption. */
  caption?: string;
};

/** Header, filter row and table with an "N of M" caption: the shape of every list screen. */
export function ListScreen<T>({
  eyebrow,
  title,
  subtitle,
  actions,
  filters,
  rows,
  total,
  noun,
  caption,
  ...table
}: ListScreenProps<T>) {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow={eyebrow} title={title} subtitle={subtitle} actions={actions} />
      {filters && <div className="flex flex-wrap items-center gap-4">{filters}</div>}
      <DataTable data={rows} caption={caption ?? `${rows.length} of ${total} ${noun}`} {...table} />
    </div>
  );
}
