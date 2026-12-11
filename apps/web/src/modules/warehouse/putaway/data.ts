import { parseSkuId } from "@enzi/domain/product/style";
import { putawayQueue, type PutawayBin } from "@enzi/domain/warehouse/putaway";
import { useMasters } from "@/src/modules/buying/masters";
import { useMovements } from "@/src/modules/stock/ledger/data";
import { ALL as ALL_STYLES, stylesHooks } from "@/src/modules/stock/styles/data";

/** "pace-tee-ember" for a SKU id; undefined when the id cannot be read. */
export function styleColourOf(skuId: string): string | undefined {
  const p = parseSkuId(skuId);
  return p ? `${p.styleCode}-${p.colourCode}` : undefined;
}

/** The warehouse with bins, its bins with their zone kinds, and the pieces waiting for a bin. */
export function usePutaway() {
  const m = useMasters();
  const { data: movements, isPending } = useMovements();
  const { data: styles } = stylesHooks.useList(ALL_STYLES);
  const place = m.locations.find((l) => l.kind === "warehouse" && (l.bins?.length ?? 0) > 0);
  const bins: PutawayBin[] = (place?.bins ?? []).flatMap((b) => {
    const zone = place?.zones?.find((z) => z.code === b.zone);
    return zone ? [{ code: b.code, locationId: place!.id, zoneKind: zone.kind, maxPieces: b.maxPieces, oneStyleColour: b.oneStyleColour }] : [];
  });
  const ledger = movements ?? [];
  return {
    loading: m.loading || isPending,
    place,
    bins,
    ledger,
    styles: styles?.items ?? [],
    queue: place ? putawayQueue(ledger, place.id) : [],
    companyName: (id: string) => m.companies.find((c) => c.id === id)?.name ?? id,
  };
}
