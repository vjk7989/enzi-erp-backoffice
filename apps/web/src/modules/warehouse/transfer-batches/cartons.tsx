"use client";

import type { Transfer } from "@enzi/domain/stock/transfer";
import { Button, Card, CardContent, Field, Input } from "@enzi/ui";
import Link from "next/link";
import { useRef, useState } from "react";

type Draft = { code: string; qty: Record<string, string> };

const toDraft = (t: Transfer): Draft[] => (t.cartons ?? []).map((c) => ({ code: c.code, qty: Object.fromEntries(c.lines.map((l) => [l.skuId, String(l.qty)])) }));
const num = (s: string | undefined) => (s === undefined || s.trim() === "" ? 0 : Number(s));

/** The cartons of one picked transfer: split what was picked into cartons coded `<transfer number>-C<n>`. */
export function Cartons({
  transfer: t,
  storeName,
  skuName,
  canEdit,
  onSave,
}: {
  transfer: Transfer;
  storeName: string;
  skuName: (skuId: string) => string;
  canEdit: boolean;
  onSave: (transferId: string, cartons: Transfer["cartons"] & object) => Promise<string | undefined>;
}) {
  const [draft, setDraft] = useState<Draft[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const cartons = draft ?? toDraft(t);
  const lines = t.lines.filter((l) => (l.pickedQty ?? 0) > 0);
  const unpacked = (skuId: string, l = lines.find((x) => x.skuId === skuId)) => (l?.pickedQty ?? 0) - cartons.reduce((s, c) => s + num(c.qty[skuId]), 0);
  const left = lines.reduce((s, l) => s + unpacked(l.skuId), 0);

  const add = () => {
    const n = Math.max(0, ...cartons.map((c) => Number(c.code.split("-C").pop()) || 0)) + 1;
    setDraft([...cartons, { code: `${t.number}-C${n}`, qty: Object.fromEntries(lines.filter((l) => unpacked(l.skuId) > 0).map((l) => [l.skuId, String(unpacked(l.skuId))])) }]);
  };
  const save = async () => {
    if (working.current) return;
    const kept = cartons
      .map((c) => ({ code: c.code, lines: lines.filter((l) => num(c.qty[l.skuId]) > 0).map((l) => ({ skuId: l.skuId, qty: num(c.qty[l.skuId]) })) }))
      .filter((c) => c.lines.length > 0);
    working.current = true;
    setBusy(true);
    try {
      const problem = await onSave(t.id, kept);
      setError(problem ?? "");
      if (!problem) setDraft(null);
    } finally {
      working.current = false;
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardContent className="flex flex-col gap-3 pt-4">
        <p className="text-sm font-medium">
          {t.number} · {storeName}
        </p>
        <ul className="text-sm">
          {lines.map((l) => (
            <li key={l.skuId}>
              {skuName(l.skuId)}: {l.pickedQty} picked, {unpacked(l.skuId)} not in a carton
            </li>
          ))}
        </ul>
        {cartons.map((c, i) => (
          <div key={c.code} className="flex flex-col gap-2">
            <p className="font-mono text-[13px] font-semibold">{c.code}</p>
            {lines.map((l) => (
              <Field key={l.skuId} label={`${c.code} · ${skuName(l.skuId)}`} htmlFor={`${c.code}-${l.skuId}`} className="max-w-xs">
                <Input
                  id={`${c.code}-${l.skuId}`}
                  type="number"
                  min={0}
                  disabled={!canEdit}
                  value={c.qty[l.skuId] ?? ""}
                  onChange={(e) => setDraft(cartons.map((x, j) => (j === i ? { ...x, qty: { ...x.qty, [l.skuId]: e.target.value } } : x)))}
                />
              </Field>
            ))}
          </div>
        ))}
        {left === 0 && cartons.length > 0 && <p className="text-sm text-muted-foreground">Every picked piece is in a carton.</p>}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {canEdit && (
            <>
              <Button variant="outline" onClick={add}>
                Add carton to {t.number}
              </Button>
              <Button loading={busy} onClick={save}>
                Save cartons for {t.number}
              </Button>
            </>
          )}
          {!!t.cartons?.length && (
            <Button asChild variant="outline">
              <Link href={`/warehouse/labels/print?cartons=${t.id}`}>Print carton labels</Link>
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
