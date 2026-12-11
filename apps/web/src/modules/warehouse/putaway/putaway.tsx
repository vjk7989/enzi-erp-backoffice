"use client";

import { can } from "@enzi/domain/access";
import { suggestBins, type PutawayRow } from "@enzi/domain/warehouse/putaway";
import { Button, EmptyState, FieldError, ScanField, Skeleton, toast } from "@enzi/ui";
import { useState } from "react";
import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";
import { skuLabel } from "@/src/modules/stock/styles/data";
import { putawayKey, styleColourOf, usePutaway, usePutawayPost } from "./data";

export function Putaway() {
  const { user } = useSession();
  const d = usePutaway();
  const { put: post, busy } = usePutawayPost(d);
  const [picking, setPicking] = useState<string>();
  const [errors, setErrors] = useState<Record<string, string>>({});

  if (d.loading) return <Skeleton className="h-64 w-full" aria-busy />;
  const header = <PageHeader eyebrow="Warehouse" title="Put away" subtitle="Pieces with no bin yet. Accept the suggested bin or scan another." />;
  if (!d.place) return <div className="flex flex-col gap-6">{header}<EmptyState title="No warehouse has bins yet." description="Add bins to a warehouse under Locations first." /></div>;
  const place = d.place;
  // A user tied to another place (a store) cannot put away at the warehouse.
  const canMove = can(user, "stock.move") && (!user.locationId || user.locationId === place.id);

  const put = async (row: PutawayRow, targets: { binId: string; qty: number }[]) => {
    const key = putawayKey(row);
    const error = await post(row, targets);
    if (typeof error === "object") return;
    setErrors((e) => ({ ...e, [key]: error ?? "" }));
    if (!error) {
      toast("The pieces are put away.");
      setPicking(undefined);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      {header}
      {!canMove && <p className="text-sm text-muted-foreground">You can view this but not change it.</p>}
      {d.queue.length === 0 ? (
        <EmptyState title="Nothing waits for a bin." description={`Every piece at ${place.name} that can be put away is in a bin.`} />
      ) : (
        <ul className="flex flex-col gap-3">
          {d.queue.map((row) => {
            const key = putawayKey(row);
            const s = suggestBins(place.id, row.skuId, row.state, row.qty, d.bins, d.ledger, styleColourOf);
            return (
              <li key={key} className="flex flex-col gap-2 rounded-md border p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-semibold">{skuLabel(row.skuId, d.styles)}</span>
                  <span>{row.qty} pieces</span>
                </div>
                <p className="text-sm text-muted-foreground">
                  {row.state.replace(/-/g, " ")} · {d.companyName(row.ownerId)}
                  {row.lotId ? ` · lot ${row.lotId}` : ""}
                </p>
                <p className="text-sm">
                  {s.parts.length > 0 ? `Suggested: ${s.parts.map((p) => `${p.binId} (${p.qty})`).join(", ")}` : "No suggested bin."}
                  {s.error ? ` ${s.error}` : ""}
                </p>
                {canMove && (
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" disabled={busy || s.parts.length === 0} onClick={() => void put(row, s.parts)}>
                      Accept suggestion
                    </Button>
                    <Button type="button" variant="outline" disabled={busy} onClick={() => setPicking(picking === key ? undefined : key)}>
                      Other bin
                    </Button>
                  </div>
                )}
                {canMove && picking === key && <ScanField label={`Scan or type a bin for ${skuLabel(row.skuId, d.styles)}`} onScan={(code) => void put(row, [{ binId: d.bins.find((b) => b.code.toLowerCase() === code.toLowerCase())?.code ?? code, qty: row.qty }])} />}
                {errors[key] && <FieldError>{errors[key]}</FieldError>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
