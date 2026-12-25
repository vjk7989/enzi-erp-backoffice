"use client";

import { atOwnPlace, receiveTransfer, type Transfer } from "@enzi/domain/stock/transfer";
import { applyScan, classify, findSkuByScan, type ScanRow } from "@enzi/domain/warehouse/scan";
import { Button, ScanField, Skeleton } from "@enzi/ui";
import Link from "next/link";
import { useRef, useState } from "react";
import { useSession } from "@/src/data/session";
import { useMasters } from "@/src/modules/buying/masters";
import { recordHref } from "@/src/shell/links";
import { stylesHooks, useSkus, skuLabel, ALL as ALL_STYLES } from "../../stock/styles/data";
import { ALL, transferHooks, useTransferStep } from "../../stock/transfers/data";

const big = "flex min-h-14 w-full items-center justify-center text-lg";

export function Receive() {
  const { user, can } = useSession();
  const m = useMasters();
  const { data, isPending } = transferHooks.useList(ALL);
  const skus = useSkus();
  const [open, setOpen] = useState<Transfer | null>(null);

  if (!can("transfer.receive")) return <p className="text-lg">You can&apos;t receive transfers.</p>;
  if (isPending || m.loading || skus.isPending) return <Skeleton className="h-40 w-full" aria-busy />;

  const mine = (data?.items ?? []).filter((t) => t.status === "dispatched" && atOwnPlace(t, user)).sort((a, b) => a.number.localeCompare(b.number));
  // Kept as picked: once received it leaves the list, but its result stays on screen until Back.
  if (open) return <Counting key={open.id} transfer={open} onBack={() => setOpen(null)} />;

  return (
    <>
      <h1 className="text-xl font-bold">Receive a transfer</h1>
      {mine.length === 0 && <p className="text-base text-muted-foreground">No transfer is on its way to you.</p>}
      {mine.map((t) => (
        <Button key={t.id} variant="outline" className={big} onClick={() => setOpen(t)}>
          {t.number} · from {m.location(t.fromLocationId)?.name ?? t.fromLocationId} · {t.lines.reduce((s, l) => s + (l.pickedQty ?? 0), 0)} pieces
        </Button>
      ))}
    </>
  );
}

function Counting({ transfer: t, onBack }: { transfer: Transfer; onBack: () => void }) {
  const { user } = useSession();
  const m = useMasters();
  const skus = useSkus();
  const { data: styles } = stylesHooks.useList(ALL_STYLES);
  const step = useTransferStep();
  const working = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<"received" | "short" | null>(null);
  const [cartonsDone, setCartonsDone] = useState<string[]>([]);
  const [rows, setRows] = useState<ScanRow[]>(() =>
    t.lines.filter((l) => (l.pickedQty ?? 0) > 0).map((l) => ({ skuId: l.skuId, skuCode: skus.data.find((s) => s.id === l.skuId)?.code ?? l.skuId, qty: l.pickedQty ?? 0, scanned: 0 })),
  );
  const name = (skuId: string) => skuLabel(skuId, styles?.items ?? []);
  const short = rows.some((r) => r.scanned < r.qty);

  const onScan = (code: string) => {
    if (result) return;
    const kind = classify(code, skus.data, []);
    if (kind === "carton") {
      const carton = t.cartons?.find((c) => c.code.toLowerCase() === code.trim().toLowerCase());
      if (!carton) return setError("Unknown carton");
      if (cartonsDone.includes(carton.code)) return setError("Carton already scanned");
      if (carton.lines.some((l) => (rows.find((r) => r.skuId === l.skuId)?.scanned ?? 0) + l.qty > (rows.find((r) => r.skuId === l.skuId)?.qty ?? 0))) return setError("Count again");
      setRows(rows.map((r) => ({ ...r, scanned: r.scanned + (carton.lines.find((l) => l.skuId === r.skuId)?.qty ?? 0) })));
      setCartonsDone([...cartonsDone, carton.code]);
      return setError("");
    }
    const res = applyScan(rows, findSkuByScan(code, skus.data)?.code ?? code);
    setError(res.ok ? "" : res.error);
    if (res.ok) setRows(res.rows);
  };
  const bump = (skuId: string, by: number) => setRows(rows.map((r) => (r.skuId === skuId ? { ...r, scanned: Math.min(r.qty, Math.max(0, r.scanned + by)) } : r)));

  const finish = async () => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    try {
      const counts = Object.fromEntries(rows.map((r) => [r.skuId, r.scanned]));
      const places = { from: m.location(t.fromLocationId)!.kind, to: m.location(t.toLocationId)!.kind };
      const problem = await step(t.id, (l) => receiveTransfer(l, counts, { user: { id: user.id, name: user.name, role: user.role, locationId: user.locationId }, at: new Date().toISOString() }, places));
      if (problem) setError(problem);
      else setResult(short ? "short" : "received");
    } finally {
      working.current = false;
      setBusy(false);
    }
  };

  if (result) {
    return (
      <>
        <h1 className="text-xl font-bold">{t.number}</h1>
        {result === "received" ? (
          <p role="status" className="text-lg font-semibold">Received</p>
        ) : (
          <>
            <p role="status" className="text-lg font-semibold">Received short — resolve on the desktop</p>
            <Link href={recordHref("transfers", t.id)} className={`${big} rounded-md border font-semibold underline`}>
              Open {t.number} on the desktop
            </Link>
          </>
        )}
        <Button variant="outline" className={big} onClick={onBack}>
          Back to the list
        </Button>
      </>
    );
  }

  return (
    <>
      <h1 className="text-xl font-bold">{t.number}</h1>
      <ScanField label="Scan a carton or an item" onScan={onScan} tone={error ? "error" : "default"} message={error} />
      <ul className="flex flex-col gap-2">
        {rows.map((r) => (
          <li key={r.skuId} className={`flex items-center justify-between gap-2 rounded-md border p-3 ${r.scanned === r.qty ? "" : "border-destructive"}`}>
            <span className="text-base">
              {name(r.skuId)}
              <br />
              <span className="font-mono">{r.scanned} of {r.qty}</span>
              {r.scanned < r.qty && <span className="font-semibold text-destructive"> · {r.qty - r.scanned} missing</span>}
            </span>
            <span className="flex gap-2">
              <Button variant="outline" className="size-14 text-xl" aria-label={`One fewer ${name(r.skuId)}`} onClick={() => bump(r.skuId, -1)}>
                -
              </Button>
              <Button variant="outline" className="size-14 text-xl" aria-label={`One more ${name(r.skuId)}`} onClick={() => bump(r.skuId, 1)}>
                +
              </Button>
            </span>
          </li>
        ))}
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
