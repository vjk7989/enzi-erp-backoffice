"use client";

import { Button, Card, CardContent, CardHeader, CardTitle, Field, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@enzi/ui";
import Link from "next/link";
import { useState } from "react";
import { locationHooks } from "@/src/modules/stock/locations/data";
import { stylesHooks } from "@/src/modules/stock/styles/data";
import { transferHooks } from "@/src/modules/stock/transfers/data";
import { PageHeader } from "@/src/shell/page-header";

const ALL = { pageSize: 10_000 } as const;
const printHref = (q: Record<string, string>) => `/warehouse/labels/print?${new URLSearchParams(q).toString()}`;

function Choice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{title}</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-wrap items-end gap-3">{children}</CardContent>
    </Card>
  );
}

function Pick({ id, label, value, onChange, options }: { id: string; label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) {
  return (
    <Field label={label} htmlFor={id}>
      <Select value={value || undefined} onValueChange={onChange}>
        <SelectTrigger id={id}>
          <SelectValue placeholder="Choose" />
        </SelectTrigger>
        <SelectContent>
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

export function LabelsPage() {
  const { data: styles } = stylesHooks.useList(ALL);
  const { data: locations } = locationHooks.useList(ALL);
  const { data: transfers } = transferHooks.useList(ALL);
  const [style, setStyle] = useState("");
  const [copies, setCopies] = useState("1");
  const [zone, setZone] = useState("all");
  const [transfer, setTransfer] = useState("");
  const place = locations?.items.find((l) => (l.bins?.length ?? 0) > 0);
  const withCartons = (transfers?.items ?? []).filter((t) => (t.cartons?.length ?? 0) > 0);
  const chosenStyle = styles?.items.find((s) => s.id === style);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Warehouse" title="Labels" subtitle="Print labels for SKUs, bins and cartons. SKU labels carry an EAN-13 barcode. Bins and cartons print their code as text." />
      <Choice title="SKU labels">
        <Pick id="l-style" label="Style" value={style} onChange={setStyle} options={(styles?.items ?? []).map((s) => ({ value: s.id, label: s.name }))} />
        <Field label="Copies per SKU" htmlFor="l-copies">
          <Input id="l-copies" inputMode="numeric" value={copies} onChange={(e) => setCopies(e.target.value.trim())} />
        </Field>
        {chosenStyle && (
          <p className="text-sm">
            {chosenStyle.colours.length} colours · sizes {chosenStyle.sizes.join(", ")}
          </p>
        )}
        <Button asChild disabled={!style}>
          <Link href={printHref({ kind: "sku", style, copies })} aria-disabled={!style}>
            Print SKU labels
          </Link>
        </Button>
      </Choice>
      <Choice title="Bin labels">
        {place ? (
          <>
            <Pick
              id="l-zone"
              label={`Zone at ${place.name}`}
              value={zone}
              onChange={setZone}
              options={[{ value: "all", label: "All bins" }, ...(place.zones ?? []).map((z) => ({ value: z.code, label: `${z.code} · ${z.name}` }))]}
            />
            <Button asChild>
              <Link href={printHref({ kind: "bin", zone })}>Print bin labels</Link>
            </Button>
          </>
        ) : (
          <p className="text-sm">No place has bins yet.</p>
        )}
      </Choice>
      <Choice title="Carton labels">
        {withCartons.length === 0 ? (
          <p className="text-sm">No cartons yet.</p>
        ) : (
          <>
            <Pick id="l-transfer" label="Transfer" value={transfer} onChange={setTransfer} options={withCartons.map((t) => ({ value: t.id, label: t.number }))} />
            <Button asChild disabled={!transfer}>
              <Link href={printHref({ kind: "carton", transfer })} aria-disabled={!transfer}>
                Print carton labels
              </Link>
            </Button>
          </>
        )}
      </Choice>
    </div>
  );
}
