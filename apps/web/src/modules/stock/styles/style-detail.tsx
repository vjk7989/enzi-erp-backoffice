"use client";

import { skusOf, type Style } from "@enzi/domain/product/style";
import { Button, DataTable, EmptyState, FactCell, FactRow, StatusPill, Swatch, formatINR, statusTone } from "@enzi/ui";
import Link from "next/link";
import type { ComponentProps } from "react";
import { useSession } from "@/src/data/session";
import { editHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { canManageStyles } from "./access";
import { stylesHooks } from "./data";

export function StyleDetail({ id }: { id: string }) {
  const { user } = useSession();
  const { data: style, isPending } = stylesHooks.useOne(id);
  if (isPending) return <PageHeader eyebrow="Stock" title="Style" />;
  if (!style) {
    return <EmptyState title="We could not find this style." action={<Link href="/stock/styles" className="text-sm font-medium text-primary-text underline">Back to styles</Link>} />;
  }
  return <Body style={style} manage={canManageStyles(user)} />;
}

type Row = { colour: Style["colours"][number]; codes: Record<string, string> };

function Body({ style, manage }: { style: Style; manage: boolean }) {
  const skus = skusOf(style);
  const sizes = [...new Set(skus.map((s) => s.size))];
  const rows: Row[] = style.colours.map((colour) => ({
    colour,
    codes: Object.fromEntries(skus.filter((s) => s.colour.code === colour.code).map((s) => [s.size, s.code])),
  }));

  const columns: ComponentProps<typeof DataTable<Row>>["columns"] = [
    {
      id: "colour",
      header: "Colour",
      cell: ({ row: { original: r } }) => (
        <span className="inline-flex items-center gap-2 font-semibold">
          <Swatch color={r.colour.swatch} />
          {r.colour.name}
        </span>
      ),
    },
    ...sizes.map((size) => ({
      id: size,
      header: size,
      cell: ({ row: { original: r } }: { row: { original: Row } }) => (
        <span className="block">
          <span className="block font-mono text-[12px]">{r.codes[size]}</span>
          {/* Quantities come from the stock ledger; none exists yet. */}
          <span className="block text-muted-foreground">—</span>
        </span>
      ),
    })),
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Stock · Styles and sizes"
        title={style.name}
        subtitle={`${style.code} · ${style.season} · ${style.gender}`}
        back={{ label: "Styles and sizes", href: "/stock/styles" }}
        actions={
          manage && (
            <Button asChild variant="outline">
              <Link href={editHref("styles", style.id)}>Edit style</Link>
            </Button>
          )
        }
      />
      <FactRow>
        <FactCell label="Status" value={<StatusPill tone={statusTone(style.status)}>{style.status === "active" ? "Active" : "Discontinued"}</StatusPill>} />
        <FactCell label="Category" value={<span className="capitalize">{style.category}</span>} />
        <FactCell label="MRP" value={formatINR(style.mrp)} />
        <FactCell label="Member price" value={style.memberPrice === undefined ? "None" : formatINR(style.memberPrice)} />
        <FactCell label="Cost" value={formatINR(style.cost)} />
        <FactCell label="HSN" value={style.hsn} />
        <FactCell label="SKUs" value={skus.length} />
      </FactRow>
      <DataTable data={rows} columns={columns} caption={`${style.colours.length} colours × ${sizes.length} sizes`} emptyText="This style has no colours." />
    </div>
  );
}
