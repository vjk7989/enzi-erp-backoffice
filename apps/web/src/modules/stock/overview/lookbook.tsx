"use client";

import { STYLE_CATEGORIES } from "@enzi/domain/product/style";
import {
  Button,
  Card,
  EmptyState,
  FilterChips,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  StatusPill,
  Swatch,
} from "@enzi/ui";
import Link from "next/link";
import { useState } from "react";
import { skuHref } from "@/src/shell/links";
import { STATE_LABEL, isSellingPlace, notReady, placeChips, readyQty, sellingIds, sizeGrid, styleColours, type StyleColourRow } from "./views";
import type { StockData } from "./use-stock";

const CHIPS = [{ value: "all", label: "All" }, ...STYLE_CATEGORIES.map((c) => ({ value: c, label: c[0].toUpperCase() + c.slice(1) }))];

/** A ready quantity: plain when fine, amber when running low, "Out" at zero. */
export function QtyCell({ qty, flag }: { qty: number; flag: "out" | "low" | "ok" }) {
  if (flag === "out") return <StatusPill tone="neutral">Out</StatusPill>;
  if (flag === "low") return <StatusPill tone="amber">{qty}</StatusPill>;
  return <span className="font-semibold">{qty}</span>;
}

function Panel({ data, card, onClose }: { data: StockData; card: StyleColourRow; onClose: () => void }) {
  const selling = data.locations.filter(isSellingPlace);
  const places = sellingIds(selling);
  const firstWithStock = card.skus.find((s) => readyQty(data.rows, s.id, places) > 0) ?? card.skus[0];
  const [skuId, setSkuId] = useState(firstWithStock.id);
  const sku = card.skus.find((s) => s.id === skuId) ?? firstWithStock;
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent>
        <SheetTitle>
          {card.style.name} · {card.colour.name}
        </SheetTitle>
        <SheetDescription className="sr-only">Stock of one size, by place and state.</SheetDescription>
        <FilterChips
          aria-label="Size"
          options={card.skus.map((s) => ({ value: s.id, label: s.size }))}
          value={sku.id}
          onValueChange={setSkuId}
        />
        <section aria-labelledby="ready-by-place" className="flex flex-col gap-2">
          <h3 id="ready-by-place" className="text-sm font-bold">
            Ready to sell, by place
          </h3>
          <ul className="flex flex-col gap-1">
            {placeChips(data.rows, [sku.id], selling).map(({ place, qty }) => (
              <li key={place.id} className="flex items-center justify-between text-sm">
                <span>{place.name}</span>
                {qty > 0 ? <span className="font-semibold">{qty}</span> : <StatusPill tone="neutral">Out</StatusPill>}
              </li>
            ))}
          </ul>
        </section>
        <section aria-labelledby="not-ready" className="flex flex-col gap-2">
          <h3 id="not-ready" className="text-sm font-bold">
            Not ready to sell yet
          </h3>
          <ul className="flex flex-wrap gap-2">
            {notReady(data.rows, sku.id).map(({ state, qty }) => (
              <li key={state}>
                <StatusPill tone={qty > 0 ? "blue" : "neutral"}>
                  {STATE_LABEL[state]} {qty}
                </StatusPill>
              </li>
            ))}
          </ul>
        </section>
        <div className="flex gap-2">
          <Button asChild>
            <Link href={`/stock/transfers/new?sku=${encodeURIComponent(sku.id)}`}>Send to a store</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href={skuHref(sku.id)}>Open SKU</Link>
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}

export function Lookbook({ data }: { data: StockData }) {
  const [category, setCategory] = useState("all");
  const [open, setOpen] = useState<string | null>(null);
  const selling = data.locations.filter(isSellingPlace);
  const places = sellingIds(selling);
  const cards = styleColours(data.styles).filter((c) => category === "all" || c.style.category === category);
  const card = cards.find((c) => c.key === open);

  return (
    <div className="flex flex-col gap-4">
      <FilterChips aria-label="Category" options={CHIPS} value={category} onValueChange={setCategory} />
      {cards.length === 0 ? (
        <EmptyState title="No styles in this category." />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {cards.map((c) => (
            <li key={c.key}>
              <Card className="h-full">
                <button
                  type="button"
                  onClick={() => setOpen(c.key)}
                  aria-label={`${c.style.name} ${c.colour.name}`}
                  className="flex h-full w-full flex-col gap-3 p-4 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="flex items-center gap-2 font-semibold">
                    <Swatch color={c.colour.swatch} />
                    {c.style.name} · {c.colour.name}
                  </span>
                  <span className="flex gap-3">
                    {sizeGrid(data.rows, c, places, data.levels).map(({ sku, qty, flag }) => (
                      <span key={sku.id} className="flex flex-col items-center text-xs text-muted-foreground">
                        {sku.size}
                        <QtyCell qty={qty} flag={flag} />
                      </span>
                    ))}
                  </span>
                  <span className="flex flex-wrap gap-1">
                    {placeChips(data.rows, c.skus.map((s) => s.id), selling)
                      .filter((p) => p.qty > 0)
                      .map(({ place, qty }) => (
                        <StatusPill key={place.id} tone="neutral">
                          {place.city ?? place.name} {qty}
                        </StatusPill>
                      ))}
                  </span>
                </button>
              </Card>
            </li>
          ))}
        </ul>
      )}
      {card && <Panel key={card.key} data={data} card={card} onClose={() => setOpen(null)} />}
    </div>
  );
}
