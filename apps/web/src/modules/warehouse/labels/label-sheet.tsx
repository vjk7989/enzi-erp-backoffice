"use client";

import { Button, EmptyState, Skeleton } from "@enzi/ui";
import { round3 } from "@enzi/domain/stock/ledger";
import { ean13Modules } from "@enzi/domain/product/gtin";
import { skusOf } from "@enzi/domain/product/style";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMasters } from "@/src/modules/buying/masters";
import { ItemImage } from "@/src/modules/stock/images/item-image";
import { imagesHooks, pictureFor } from "@/src/modules/stock/images/data";
import { locationHooks } from "@/src/modules/stock/locations/data";
import { stylesHooks } from "@/src/modules/stock/styles/data";
import { transferHooks } from "@/src/modules/stock/transfers/data";

const ALL = { pageSize: 10_000 } as const;
export const MAX_COPIES = 50;

type Label = { code: string; lines: string[]; sku?: { gtin?: string; picture?: string; swatch: string; alt: string } };

const QUIET_LEFT = 11;
const BAR_H = 69.4; // 22.9 mm at 0.33 mm a module

/** An EAN-13 as SVG: 113 modules wide with quiet zones, 0.33 mm a module. Bars use the text colour. */
function Barcode({ gtin }: { gtin: string }) {
  const modules = ean13Modules(gtin);
  if (!modules) return null;
  const bars = [...modules.matchAll(/1+/g)].map((m) => `M${QUIET_LEFT + m.index} 0h${m[0].length}v${BAR_H}h-${m[0].length}z`).join("");
  return (
    <div className="flex flex-col items-start">
      <svg role="img" aria-label={`Barcode ${gtin}`} viewBox={`0 0 113 ${BAR_H}`} width="37.29mm" height="22.9mm" fill="currentColor">
        <path d={bars} />
      </svg>
      <p className="m-0 font-mono text-xs">{gtin}</p>
    </div>
  );
}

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
  const { data: images, isPending: loadingImages } = imagesHooks.useList(ALL);
  const { data: locations, isPending: loadingLocations } = locationHooks.useList(ALL);
  const { data: transfers, isPending: loadingTransfers } = transferHooks.useList(ALL);
  if (m.loading || loadingImages || loadingStyles || loadingLocations || loadingTransfers) return <Skeleton className="h-40 w-full" />;

  let labels: Label[];
  if (kind === "sku") {
    const style = styles?.items.find((s) => s.id === params.get("style"));
    if (!style) return <Problem text="We can't find that style." />;
    const raw = (params.get("copies") ?? "1").trim();
    const copies = /^\d+$/.test(raw) ? Number(raw) : 0;
    if (copies < 1 || copies > MAX_COPIES) return <Problem text={`Copies must be a whole number from 1 to ${MAX_COPIES}.`} />;
    labels = skusOf(style).flatMap((sku) =>
      Array.from({ length: copies }, () => ({
        code: sku.code,
        lines: [style.name, `Size ${sku.size}`, `Colour ${sku.colour.name}`],
        sku: { gtin: sku.gtin, picture: pictureFor(images?.items ?? [], style.id, sku.colour.code)?.src, swatch: sku.colour.swatch, alt: `${style.name} ${sku.colour.name}` },
      })),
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
        <p className="text-sm text-muted-foreground">SKU labels carry an EAN-13 barcode. Bins and cartons print their code as text.</p>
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
            {l.sku &&
              (l.sku.gtin ? <Barcode gtin={l.sku.gtin} /> : <p className="text-sm text-muted-foreground">No barcode yet</p>)}
            {l.sku && (
              <span className="mt-1 inline-block print:hidden">
                <ItemImage src={l.sku.picture} swatch={l.sku.swatch} alt={l.sku.alt} size="sm" />
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
