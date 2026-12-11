"use client";

import { ValidationError } from "@enzi/domain";
import { COUNTED_STATE, canCountAt, countLineKey, type Count, type CountLine } from "@enzi/domain/stock/count";
import { classify } from "@enzi/domain/warehouse/scan";
import { Button, ScanField, Skeleton } from "@enzi/ui";
import { useRef, useState } from "react";
import { useSession } from "@/src/data/session";
import { useMasters } from "@/src/modules/buying/masters";
import { ALL, countHooks, saveVisited, useCountAction } from "../../stock/counts/data";
import { OWNER_ID } from "../../stock/levels/data";
import { stylesHooks, useSkus, skuLabel, ALL as ALL_STYLES } from "../../stock/styles/data";

const big = "flex min-h-14 w-full items-center justify-center text-lg";

export function CountSheet() {
  const { user, can } = useSession();
  const m = useMasters();
  const { data, isPending } = countHooks.useList(ALL);
  const skus = useSkus();
  const [open, setOpen] = useState<Count | null>(null);

  if (!can("stock.count")) return <p className="text-lg">You can&apos;t count stock.</p>;
  if (isPending || m.loading || skus.isPending) return <Skeleton className="h-40 w-full" aria-busy />;
  if (open) return <Counting key={open.id} count={open} onBack={() => setOpen(null)} />;

  const mine = (data?.items ?? []).filter((c) => c.status === "counting" && canCountAt(user, c.locationId)).sort((a, b) => a.number.localeCompare(b.number));
  return (
    <>
      <h1 className="text-xl font-bold">Count stock</h1>
      {mine.length === 0 && <p className="text-base text-muted-foreground">No count is waiting for you.</p>}
      {mine.map((c) => (
        <Button key={c.id} variant="outline" className={big} onClick={() => setOpen(c)}>
          {c.number} · {m.location(c.locationId)?.name ?? c.locationId}
        </Button>
      ))}
    </>
  );
}

/** A blind count: expected quantities are never shown. */
function Counting({ count, onBack }: { count: Count; onBack: () => void }) {
  const m = useMasters();
  const skus = useSkus();
  const { data: styles } = stylesHooks.useList(ALL_STYLES);
  const save = useCountAction((a: { id: string; lines: CountLine[]; visited: string[] }) => saveVisited(a.id, a.lines, a.visited));
  const working = useRef(false);
  const placeBins = m.location(count.locationId)?.bins ?? [];
  const inScope = (b: { code: string; zone: string }) => (count.zones.length === 0 && count.bins.length === 0) || count.bins.includes(b.code) || count.zones.includes(b.zone);
  const wholePlace = count.zones.length === 0 && count.bins.length === 0;
  // A place without bins is counted as one loose heap, so there is no bin to scan. Loose pieces belong only to a count of the whole place.
  const [bin, setBin] = useState<string | null>(placeBins.length === 0 && wholePlace ? "" : null);
  // A bin counts as visited once it is scanned or a piece is counted in it; the loose heap only once a piece is counted there.
  const [visited, setVisited] = useState<string[]>([]);
  const [lines, setLines] = useState<CountLine[]>(count.lines);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");

  const name = (skuId: string) => skuLabel(skuId, styles?.items ?? []);
  const at = (l: CountLine) => l.binId ?? "";
  const here = bin === null ? [] : lines.filter((l) => at(l) === bin && l.counted !== undefined);

  const choose = (code: string) => {
    setBin(code);
    if (code !== "") setVisited((v) => (v.includes(code) ? v : [...v, code]));
    setError("");
    setNote("");
  };
  const bump = (skuId: string, by: number) => {
    setVisited((v) => (v.includes(bin ?? "") ? v : [...v, bin ?? ""]));
    const i = lines.findIndex((l) => l.skuId === skuId && at(l) === bin);
    if (i < 0) {
      if (by > 0) setLines([...lines, { skuId, ...(bin ? { binId: bin } : {}), state: COUNTED_STATE, ownerId: lines[0]?.ownerId ?? OWNER_ID, expected: 0, counted: 1 }]);
      return;
    }
    setLines(lines.map((l, j) => (j === i ? { ...l, counted: Math.max(0, (l.counted ?? 0) + by) } : l)));
  };

  const onScan = (code: string) => {
    setNote("");
    const kind = classify(code, skus.data, placeBins);
    if (kind === "bin") {
      const b = placeBins.find((x) => x.code.toLowerCase() === code.trim().toLowerCase())!;
      return inScope(b) ? choose(b.code) : setError("That bin is not part of this count");
    }
    if (kind === "sku") {
      if (bin === null) return setError("Scan a bin first");
      setError("");
      return bump(skus.data.find((s) => s.code.toLowerCase() === code.trim().toLowerCase() || s.id.toLowerCase() === code.trim().toLowerCase())!.id, 1);
    }
    setError("Unknown code");
  };

  const finish = async () => {
    if (working.current) return;
    working.current = true;
    try {
      const saved = await save.mutateAsync({ id: count.id, lines, visited });
      setLines(saved.lines);
      setError("");
      setNote("Saved");
    } catch (e) {
      setNote("");
      setError(e instanceof ValidationError ? Object.values(e.fieldErrors).flat().join(" ") : "The count could not be saved.");
    } finally {
      working.current = false;
    }
  };

  return (
    <>
      <h1 className="text-xl font-bold">{count.number}</h1>
      <ScanField label="Scan a bin or an item" onScan={onScan} tone={error ? "error" : "default"} message={error} />
      <p className="text-base font-semibold">{bin === null ? "No bin chosen yet" : bin === "" ? "No bin" : `Bin ${bin}`}</p>
      {placeBins.length > 0 && wholePlace && (
        <Button variant="outline" className={big} onClick={() => choose("")}>
          Count loose pieces (no bin)
        </Button>
      )}
      <ul className="flex flex-col gap-2">
        {here.map((l) => (
          <li key={countLineKey(l)} className="flex items-center justify-between gap-2 rounded-md border p-3">
            <span className="text-base">
              {name(l.skuId)}
              <br />
              <span className="font-mono">{l.counted}</span>
            </span>
            <span className="flex gap-2">
              <Button variant="outline" className="size-14 text-xl" aria-label={`One fewer ${name(l.skuId)}`} onClick={() => bump(l.skuId, -1)}>
                -
              </Button>
              <Button variant="outline" className="size-14 text-xl" aria-label={`One more ${name(l.skuId)}`} onClick={() => bump(l.skuId, 1)}>
                +
              </Button>
            </span>
          </li>
        ))}
      </ul>
      {note && <p role="status" className="text-base font-semibold">{note}</p>}
      <Button loading={save.isPending} className={big} onClick={finish}>
        Save counted
      </Button>
      <Button variant="outline" className={big} onClick={onBack}>
        Back
      </Button>
    </>
  );
}
