"use client";

import { classify } from "@enzi/domain/warehouse/scan";
import { planPutaway, suggestBins, type PutawayRow } from "@enzi/domain/warehouse/putaway";
import { Button, ScanField, Skeleton } from "@enzi/ui";
import { useState } from "react";
import { useSession } from "@/src/data/session";
import { putawayKey, styleColourOf, usePutaway, usePutawayPost } from "../../warehouse/putaway/data";
import { ALL as ALL_STYLES, skuLabel, stylesHooks, useSkus } from "../../stock/styles/data";

const big = "flex min-h-14 w-full items-center justify-center text-lg";
const banner = "rounded-sm bg-destructive px-3 py-2 text-base font-semibold text-destructive-foreground";

export function HandheldPutaway() {
  const { user, can } = useSession();
  const d = usePutaway();
  const skus = useSkus();
  const { data: styles } = stylesHooks.useList(ALL_STYLES);
  const { put, busy } = usePutawayPost(d);
  const [candidates, setCandidates] = useState<PutawayRow[]>([]); // queue rows of the scanned item, when there is more than one
  const [row, setRow] = useState<PutawayRow>();
  const [bin, setBin] = useState<string>();
  const [qty, setQty] = useState(0);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  if (d.loading || skus.isPending) return <Skeleton className="h-40 w-full" aria-busy />;
  if (!can("stock.move") || !d.place || (user.locationId && user.locationId !== d.place.id)) return <p className="text-lg">You can&apos;t put stock away here.</p>;
  const place = d.place;
  const name = (id: string) => skuLabel(id, styles?.items ?? []);
  const reset = () => {
    setCandidates([]);
    setRow(undefined);
    setBin(undefined);
  };
  const choose = (r: PutawayRow) => {
    setRow(r);
    setCandidates([]);
    setQty(r.qty);
    setError("");
  };

  const onItem = (code: string) => {
    setDone("");
    const hit = classify(code, skus.data, []) === "sku" ? skus.data.find((s) => [s.code, s.id].some((x) => x.toLowerCase() === code.trim().toLowerCase())) : undefined;
    const rows = hit ? d.queue.filter((r) => r.skuId === hit.id) : [];
    if (rows.length === 0) return setError("Nothing of this item waits for a bin");
    if (rows.length === 1) return choose(rows[0]);
    setError("");
    setCandidates(rows);
  };

  const onBin = (code: string) => {
    if (!row) return;
    // An item scanned while a bin is awaited starts that item instead.
    if (classify(code, skus.data, []) === "sku") return onItem(code);
    const toBin = d.bins.find((b) => b.code.toLowerCase() === code.trim().toLowerCase())?.code ?? code.trim();
    const line = { skuId: row.skuId, state: row.state, ownerId: row.ownerId, ...(row.lotId ? { lotId: row.lotId } : {}), qty: 1 };
    const plan = planPutaway({ locationId: place.id, toBin, lines: [line], bins: d.bins, ledger: d.ledger, styleColourOf }, user, new Date().toISOString(), "check");
    if (!plan.ok) return setError(plan.error);
    setError("");
    setBin(toBin);
  };

  const post = async () => {
    if (!row || !bin) return;
    const err = await put(row, [{ binId: bin, qty }]);
    if (typeof err === "object") return;
    if (err) return setError(err);
    setError("");
    setDone(`${qty} of ${name(row.skuId)} put away in ${bin}`);
    reset();
  };

  const suggestion = row ? suggestBins(place.id, row.skuId, row.state, row.qty, d.bins, d.ledger, styleColourOf) : undefined;

  return (
    <>
      <h1 className="text-xl font-bold">Put away</h1>
      {done && <p role="status" className="text-lg font-semibold">{done}</p>}
      {!row && candidates.length === 0 && <ScanField label="Scan an item" onScan={onItem} tone={error ? "error" : "default"} message={error} />}
      {candidates.length > 0 && (
        <>
          <p className="text-lg font-semibold">{name(candidates[0].skuId)}: which pieces?</p>
          {candidates.map((r) => (
            <Button key={putawayKey(r)} variant="outline" className={big} onClick={() => choose(r)}>
              {r.qty} · {r.state.replace(/-/g, " ")}
              {r.lotId ? ` · lot ${r.lotId}` : ""}
            </Button>
          ))}
          <Button variant="outline" className={big} onClick={reset}>
            Back
          </Button>
        </>
      )}
      {row && (
        <>
          <p className="text-lg font-semibold">
            {name(row.skuId)} · {row.qty} waiting
          </p>
          <p className="text-2xl font-bold" aria-label="Suggested bins">
            {suggestion && suggestion.parts.length > 0 ? `Go to ${suggestion.parts.map((p) => p.binId).join(", ")}` : (suggestion?.error ?? "No suggested bin.")}
          </p>
          {!bin ? (
            <>
              <ScanField label="Scan the bin" onScan={onBin} tone={error ? "error" : "default"} message={error} />
              <Button variant="outline" className={big} onClick={reset}>
                Back
              </Button>
            </>
          ) : (
            <>
              <p className="text-2xl font-bold">Bin {bin}</p>
              <div className="flex items-center justify-between gap-2">
                <Button variant="outline" className="size-14 text-xl" aria-label="One fewer" disabled={qty <= 1} onClick={() => setQty(qty - 1)}>
                  -
                </Button>
                <span className="font-mono text-3xl" aria-label="Quantity">{qty}</span>
                <Button variant="outline" className="size-14 text-xl" aria-label="One more" disabled={qty >= row.qty} onClick={() => setQty(qty + 1)}>
                  +
                </Button>
              </div>
              {error && <p role="alert" className={banner}>{error}</p>}
              <Button loading={busy} className={big} onClick={post}>
                Put away
              </Button>
              <Button variant="outline" className={big} onClick={() => setBin(undefined)}>
                Other bin
              </Button>
            </>
          )}
        </>
      )}
    </>
  );
}
