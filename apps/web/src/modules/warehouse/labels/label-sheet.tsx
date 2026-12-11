"use client";

import { Button, EmptyState, Skeleton } from "@enzi/ui";
import { round3 } from "@enzi/domain/stock/ledger";
import { skusOf } from "@enzi/domain/product/style";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMasters } from "@/src/modules/buying/masters";
import { locationHooks } from "@/src/modules/stock/locations/data";
import { stylesHooks } from "@/src/modules/stock/styles/data";
import { transferHooks } from "@/src/modules/stock/transfers/data";

const ALL = { pageSize: 10_000 } as const;
export const MAX_COPIES = 50;

type Label = { code: string; lines: string[] };

/** Why a sheet cannot be made, in a sentence; the page shows it instead of a sheet. */
function Problem({ text }: { text: string }) {
  return (
    <EmptyState
      title={text}
      action={
        <Button asChild variant="outline">
          <Link href="/warehouse/labels">Back to labels</Link>
        </Button>
      }
    />
  );
}

export function LabelSheet() {
  const params = useSearchParams();
  const kind = params.get("kind");
  const m = useMasters();
  const { data: styles, isPending: loadingStyles } = stylesHooks.useList(ALL);
  const { data: locations, isPending: loadingLocations } = locationHooks.useList(ALL);
  const { data: transfers, isPending: loadingTransfers } = transferHooks.useList(ALL);
  if (m.loading || loadingStyles || loadingLocations || loadingTransfers) return <Skeleton className="h-40 w-full" />;

  let labels: Label[];
  if (kind === "sku") {
    const style = styles?.items.find((s) => s.id === params.get("style"));
    if (!style) return <Problem text="We can't find that style." />;
    const raw = (params.get("copies") ?? "1").trim();
    const copies = /^\d+$/.test(raw) ? Number(raw) : 0;
    if (copies < 1 || copies > MAX_COPIES) return <Problem text={`Copies must be a whole number from 1 to ${MAX_COPIES}.`} />;
    labels = skusOf(style).flatMap((sku) =>
      Array.from({ length: copies }, () => ({ code: sku.code, lines: [style.name, `Size ${sku.size}`, `Colour ${sku.colour.name}`] })),
    );
  } else if (kind === "bin") {
    const place = locations?.items.find((l) => (l.bins?.length ?? 0) > 0);
    if (!place) return <Problem text="No place has bins yet." />;
    const zone = params.get("zone");
    const zones = place.zones ?? [];
    if (zone !== "all" && !zones.some((z) => z.code === zone)) return <Problem text="We can't find that zone." />;
    labels = (place.bins ?? [])
      .filter((b) => zone === "all" || b.zone === zone)
      .map((b) => ({ code: b.code, lines: [`Zone ${b.zone} · ${zones.find((z) => z.code === b.zone)?.name ?? b.zone}`] }));
  } else if (kind === "carton") {
    const t = transfers?.items.find((x) => x.id === params.get("transfer"));
    if (!t) return <Problem text="We can't find that transfer." />;
    const store = m.location(t.toLocationId)?.name ?? t.toLocationId;
    labels = (t.cartons ?? []).map((c) => ({ code: c.code, lines: [`To ${store}`, `${round3(c.lines.reduce((n, l) => n + l.qty, 0))} pieces`] }));
    if (labels.length === 0) return <Problem text="No cartons yet." />;
  } else {
    return <Problem text="Choose what to print." />;
  }
  if (labels.length === 0) return <Problem text="There is nothing to print for this choice." />;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3 print:hidden">
        <Button onClick={() => window.print()}>Print or save as PDF</Button>
        <p className="text-sm text-muted-foreground">Barcode type to be chosen (6.4).</p>
      </div>
      <ul aria-label="Labels" className="grid grid-cols-2 gap-3 sm:grid-cols-3 print:gap-2">
        {labels.map((l, i) => (
          <li key={i} className="break-inside-avoid rounded-sm border border-foreground p-3">
            <p className="font-mono text-2xl font-bold">{l.code}</p>
            {l.lines.map((t) => (
              <p key={t} className="text-sm">
                {t}
              </p>
            ))}
          </li>
        ))}
      </ul>
    </div>
  );
}
