"use client";

import { canReceive, type PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import { claimTotals, receiptLinesFromPo, type Receipt } from "@enzi/domain/procurement/receipt";
import { arrivalStatus, type Arrival } from "@enzi/domain/warehouse/arrival";
import { expectedFrom } from "@enzi/domain/warehouse/incoming";
import { findSkuByScan } from "@enzi/domain/warehouse/scan";
import { Button, formatQty, ScanField, Skeleton } from "@enzi/ui";
import { useRef, useState } from "react";
import { useSession } from "@/src/data/session";
import { useMasters } from "@/src/modules/buying/masters";
import { ALL_ROWS, poHooks } from "@/src/modules/buying/purchase-orders/data";
import { receiptHooks, useReceiveGoods } from "@/src/modules/buying/receipts/data";
import { incomingHooks } from "@/src/modules/buying/shipments/data";
import { garmentSizes } from "@/src/modules/buying/receipts/garment";
import { ALL as ALL_STYLES, stylesHooks, useSkus } from "@/src/modules/stock/styles/data";
import { arrivalHooks } from "@/src/modules/warehouse/arrivals/data";
import { lineRemaining } from "@enzi/domain/procurement/purchase-order";

const big = "flex min-h-14 w-full items-center justify-center text-lg";

export function ReceiveGoods() {
  const { can } = useSession();
  const arrivals = arrivalHooks.useList(ALL_ROWS);
  const receipts = receiptHooks.useList(ALL_ROWS);
  const pos = poHooks.useList(ALL_ROWS);
  const shipments = incomingHooks.useList(ALL_ROWS);
  const m = useMasters();
  const [open, setOpen] = useState<{ po: PurchaseOrder; arrival?: Arrival } | null>(null);

  if (!can("receipt.post")) return <p className="text-lg">You can&apos;t receive goods.</p>;
  if (arrivals.isPending || receipts.isPending || pos.isPending || shipments.isPending || m.loading) return <Skeleton className="h-40 w-full" aria-busy />;
  if (open) {
    const { po, arrival } = open;
    const expected = arrival && expectedFrom(arrival, shipments.data?.items.find((s) => s.id === arrival.shipmentId), arrivals.data?.items ?? [], receipts.data?.items ?? []);
    return <Counting key={arrival?.id ?? po.id} po={po} arrival={arrival} expected={expected} onBack={() => setOpen(null)} />;
  }

  const poList = pos.data?.items ?? [];
  const waiting = (arrivals.data?.items ?? [])
    .filter((a) => arrivalStatus(a, receipts.data?.items ?? []) === "arrived")
    .flatMap((a) => {
      const po = poList.find((p) => p.id === a.poId);
      return po ? [{ a, po }] : [];
    })
    .sort((x, y) => x.a.number.localeCompare(y.a.number));
  const withArrival = new Set(waiting.map((w) => w.po.id));
  const direct = poList
    .filter((p) => canReceive(p) && p.lines.some((l) => lineRemaining(l) > 0) && !withArrival.has(p.id))
    .sort((a, b) => a.number.localeCompare(b.number));

  return (
    <>
      <h1 className="text-xl font-bold">Receive goods</h1>
      {waiting.length === 0 && direct.length === 0 && <p className="text-base text-muted-foreground">Nothing is waiting to be received.</p>}
      {waiting.map(({ a, po }) => (
        <Button key={a.id} variant="outline" className={big} onClick={() => setOpen({ po, arrival: a })}>
          {a.number} · {po.number} · {m.supplier(po.supplierId)?.name ?? ""}
        </Button>
      ))}
      {direct.map((po) => (
        <Button key={po.id} variant="outline" className={big} onClick={() => setOpen({ po })}>
          {po.number} · {m.supplier(po.supplierId)?.name ?? ""}
        </Button>
      ))}
    </>
  );
}

interface Count {
  good: number;
  dmg: number;
  sizes: Record<string, number>;
}

function Counting({ po, arrival, expected, onBack }: { po: PurchaseOrder; arrival?: Arrival; expected?: ReadonlyMap<string, number>; onBack: () => void }) {
  const m = useMasters();
  const skus = useSkus();
  const { data: styles } = stylesHooks.useList(ALL_STYLES);
  const receive = useReceiveGoods();
  const [lines] = useState(() => receiptLinesFromPo(po));
  /** Per line what this delivery should bring: from the shipment when there is one. Kept as it was when counting started. */
  const [due] = useState(() => lines.map((l) => (expected ? (expected.get(l.poLineId) ?? 0) : l.qty)));
  const [counts, setCounts] = useState<Count[]>(() => lines.map(() => ({ good: 0, dmg: 0, sizes: {} })));
  const [damaged, setDamaged] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Receipt | null>(null);
  const working = useRef(false);

  if (skus.isPending || !styles) return <Skeleton className="h-40 w-full" aria-busy />;

  const mat = (i: number) => m.material(lines[i]!.materialId);
  const isGarment = (i: number) => mat(i)?.kind === "garment";
  const sizesOf = (i: number) => garmentSizes(mat(i), styles.items).sizes;
  const goodOf = (i: number) => (isGarment(i) ? Object.values(counts[i]!.sizes).reduce((a, b) => a + b, 0) : counts[i]!.good);
  const used = (i: number) => goodOf(i) + counts[i]!.dmg;
  const name = (i: number) => (mat(i) ? (mat(i)!.colour ? `${mat(i)!.name} in ${mat(i)!.colour}` : mat(i)!.name) : "Material");

  const change = (i: number, kind: "good" | "dmg", by: number, size?: string): boolean => {
    const c = counts[i]!;
    const have = kind === "dmg" ? c.dmg : size ? (c.sizes[size] ?? 0) : c.good;
    const next = have + by;
    if (next < 0) return false;
    // A shipment may bring more than the order still owes (within the tolerance).
    const limit = Math.max(lines[i]!.qty, due[i]!);
    if (by > 0 && used(i) + by > limit) {
      setError(`Too many — only ${formatQty(limit, lines[i]!.uom)} expected`);
      return false;
    }
    setCounts(counts.map((x, k) => (k !== i ? x : kind === "dmg" ? { ...x, dmg: next } : size ? { ...x, sizes: { ...x.sizes, [size]: next } } : { ...x, good: next })));
    setError("");
    return true;
  };

  const onScan = (code: string) => {
    const c = code.trim().toLowerCase();
    const sku = findSkuByScan(code, skus.data);
    if (sku) {
      const style = styles.items.find((s) => s.id === sku.styleId);
      const i = lines.findIndex((_, k) => isGarment(k) && mat(k)?.styleCode === style?.code && mat(k)?.colourCode === sku.colour.code);
      if (i < 0) return setError("Not on this order");
      if (damaged) return void change(i, "dmg", 1);
      if (!sizesOf(i).includes(sku.size)) return setError("Not a size of this garment");
      return void change(i, "good", 1, sku.size);
    }
    const i = lines.findIndex((_, k) => mat(k)?.code.toLowerCase() === c);
    if (i < 0) return setError("Not on this order");
    if (damaged) return void change(i, "dmg", 1);
    if (isGarment(i)) return setError("Scan the piece itself, not the material");
    change(i, "good", 1);
  };

  const finish = async () => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    try {
      const garmentProblem = lines.map((_, i) => (isGarment(i) ? garmentSizes(mat(i), styles.items).problem : undefined)).find(Boolean);
      if (garmentProblem) return setError(garmentProblem);
      const counted = lines.map((l, i) => ({
        poLineId: l.poLineId,
        good: goodOf(i),
        damaged: counts[i]!.dmg,
        ...(isGarment(i) ? { sizes: sizesOf(i).flatMap((z) => ((counts[i]!.sizes[z] ?? 0) > 0 ? [{ size: z, qty: counts[i]!.sizes[z]! }] : [])) } : {}),
      }));
      const posted = await receive.mutateAsync({ poId: po.id, ...(arrival ? { arrivalId: arrival.id } : {}), counted });
      setError("");
      setResult(posted.receipt);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That did not save. Try again.");
    } finally {
      working.current = false;
      setBusy(false);
    }
  };

  if (result) {
    const t = claimTotals(result);
    return (
      <>
        <h1 className="text-xl font-bold">{result.number}</h1>
        <p role="status" className="text-lg font-semibold">
          {t.short + t.damaged > 0 ? "Received short: finance can raise a claim" : "Received"}
        </p>
        <Button className={big} onClick={onBack}>
          Back to the list
        </Button>
      </>
    );
  }

  return (
    <>
      <h1 className="text-xl font-bold">
        {arrival ? `${arrival.number} · ` : ""}
        {po.number}
      </h1>
      <ScanField label="Scan an item" onScan={onScan} tone={error ? "error" : "default"} message={error} />
      <Button variant={damaged ? "destructive" : "outline"} aria-pressed={damaged} className={big} onClick={() => setDamaged(!damaged)}>
        Damaged
      </Button>
      <ul className="flex flex-col gap-2">
        {lines.map((l, i) => {
          const short = used(i) < due[i]!;
          return (
            <li key={l.poLineId} className={`flex flex-col gap-2 rounded-md border p-3 ${short ? "border-destructive" : ""}`}>
              <span className="text-base font-semibold">{name(i)}</span>
              <span className="font-mono text-base">
                expected {due[i]} · good {goodOf(i)} · damaged {counts[i]!.dmg}
                {short && <span className="font-semibold text-destructive"> · {due[i]! - used(i)} short</span>}
              </span>
              {(isGarment(i) ? sizesOf(i) : [undefined]).map((size) => (
                <Stepper key={size ?? "all"} label={`${name(i)} ${size ?? "good"}`} text={size ? `${size}: ${counts[i]!.sizes[size] ?? 0}` : `Good: ${counts[i]!.good}`} onChange={(by) => change(i, "good", by, size)} />
              ))}
              <Stepper label={`${name(i)} damaged`} text={`Damaged: ${counts[i]!.dmg}`} onChange={(by) => change(i, "dmg", by)} />
            </li>
          );
        })}
      </ul>
      <Button loading={busy} className={big} onClick={finish}>
        Finish
      </Button>
      <Button variant="outline" className={big} onClick={onBack}>
        Back
      </Button>
    </>
  );
}

function Stepper({ label, text, onChange }: { label: string; text: string; onChange: (by: number) => void }) {
  return (
    <span className="flex items-center justify-between gap-2">
      <span className="font-mono text-base">{text}</span>
      <span className="flex gap-2">
        <Button variant="outline" className="size-14 text-xl" aria-label={`One fewer ${label}`} onClick={() => onChange(-1)}>
          -
        </Button>
        <Button variant="outline" className="size-14 text-xl" aria-label={`One more ${label}`} onClick={() => onChange(1)}>
          +
        </Button>
      </span>
    </span>
  );
}
