import { ValidationError } from "@enzi/domain";
import { parseSkuId } from "@enzi/domain/product/style";
import type { NewMovement } from "@enzi/domain/stock/ledger";
import { planPutaway, putawayQueue, type PutawayBin, type PutawayRow } from "@enzi/domain/warehouse/putaway";
import { useRef, useState } from "react";
import { useSession } from "@/src/data/session";
import { useMasters } from "@/src/modules/buying/masters";
import { useAppendMovements, useMovements } from "@/src/modules/stock/ledger/data";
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

export type PutawayResult = string | { busy: true } | undefined;
export const putawayKey = (r: PutawayRow) => [r.skuId, r.state, r.ownerId, r.lotId ?? ""].join("|");

/**
 * Puts one queue row away: one planned move per target bin, all posted in a single ledger append, one at a time.
 * Resolves to a sentence when it was refused, to undefined when it was posted, and to `{ busy: true }` when the click was ignored because one is running.
 */
export function usePutawayPost(d: ReturnType<typeof usePutaway>) {
  const { user } = useSession();
  const append = useAppendMovements();
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const put = async (row: PutawayRow, targets: { binId: string; qty: number }[]): Promise<PutawayResult> => {
    if (inFlight.current || !d.place) return { busy: true };
    const locationId = d.place.id;
    inFlight.current = true;
    setBusy(true);
    try {
      const movements: NewMovement[] = [];
      for (const t of targets) {
        const line = { skuId: row.skuId, state: row.state, ownerId: row.ownerId, ...(row.lotId ? { lotId: row.lotId } : {}), qty: t.qty };
        const plan = planPutaway({ locationId, toBin: t.binId, lines: [line], bins: d.bins, ledger: d.ledger, styleColourOf }, user, new Date().toISOString(), `put-${globalThis.crypto.randomUUID()}`);
        if (!plan.ok) return plan.error;
        movements.push(...plan.movements);
      }
      await append.mutateAsync(movements);
      return undefined;
    } catch (e) {
      return e instanceof ValidationError ? Object.values(e.fieldErrors).flat()[0] : "The pieces could not be put away.";
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  return { put, busy };
}
