"use client";

import { can } from "@enzi/domain/access";
import type { PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import type { Arrival, ArrivalStatus } from "@enzi/domain/warehouse/arrival";
import { countedFrom, parsePackingList, scanCarton, type PackedCarton } from "@enzi/domain/warehouse/packing-list";
import { Button, Card, DataTable, Field, ScanField, Textarea, formatQty, toast } from "@enzi/ui";
import { useState } from "react";
import { useSession } from "@/src/data/session";
import { materialHooks } from "@/src/modules/buying/materials/data";
import type { Columns } from "@/src/modules/buying/purchase-orders/ui";
import { useReceiveGoods } from "@/src/modules/buying/receipts/data";
import { arrivalHooks } from "./data";

/** The supplier's packing list on an arrival: paste it, scan the cartons, receive what was scanned. */
export function PackingScan({ arrival, po, status }: { arrival: Arrival; po: PurchaseOrder | undefined; status: ArrivalStatus }) {
  const { user } = useSession();
  const { data: materials } = materialHooks.useList({ pageSize: 10_000 });
  const update = arrivalHooks.useUpdate();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);

  const list = arrival.packingList;
  const editable = status === "arrived" && can(user, "receipt.post");
  if (!po || (!list && !editable)) return null;

  const save = async () => {
    const r = parsePackingList(text, arrival, po, materials?.items ?? []);
    if (!r.ok) return setError(r.error);
    await update.mutateAsync({ id: arrival.id, patch: { packingList: r.list } });
    setError(null);
  };

  return (
    <Card className="gap-3 px-5 py-4" aria-label="Packing list">
      <h3 className="font-display text-base font-semibold">Packing list</h3>
      {list ? (
        <CartonScan arrival={arrival} po={po} list={list} status={status} editable={editable} codes={materials?.items ?? []} />
      ) : (
        <>
          <Field label="Cartons: carton, item code, quantity" htmlFor="pl-text" error={error}>
            <Textarea id="pl-text" value={text} onChange={(e) => { setText(e.target.value); setError(null); }} />
          </Field>
          <div>
            <Button onClick={() => void save()} disabled={update.isPending}>
              Save the packing list
            </Button>
          </div>
        </>
      )}
    </Card>
  );
}

function CartonScan({ arrival, po, list, status, editable, codes }: { arrival: Arrival; po: PurchaseOrder; list: PackedCarton[]; status: ArrivalStatus; editable: boolean; codes: readonly { id: string; code?: string }[] }) {
  const receive = useReceiveGoods();
  const [scanned, setScanned] = useState<string[]>([]);
  const [scanError, setScanError] = useState<string | undefined>();

  const scan = (code: string) => {
    const r = scanCarton(list, scanned, code, arrival.number);
    if (!r.ok) return setScanError(r.error);
    setScanError(undefined);
    setScanned((s) => [...s, r.carton]);
  };

  const finish = async () => {
    if (scanned.length === 0) return setScanError("Scan at least one carton.");
    try {
      const { receipt } = await receive.mutateAsync({ poId: arrival.poId, arrivalId: arrival.id, counted: countedFrom(list, scanned) });
      const missing = list.filter((c) => !scanned.some((s) => s.toLowerCase() === c.carton.toLowerCase())).map((c) => c.carton);
      toast(`${receipt.number} posted: ${scanned.length} of ${list.length} cartons.${missing.length > 0 ? ` Not scanned: ${missing.join(", ")}.` : ""}`);
      setScanError(undefined);
    } catch (e) {
      setScanError(e instanceof Error ? e.message : "That did not post. Try again.");
    }
  };

  const lineOf = (c: PackedCarton) => po.lines.find((l) => l.id === c.poLineId);
  const columns: Columns<PackedCarton> = [
    { id: "carton", header: "Carton", accessorFn: (c) => c.carton },
    { id: "item", header: "Item", accessorFn: (c) => lineOf(c)?.materialId ?? "", cell: ({ row }) => codes.find((m) => m.id === lineOf(row.original)?.materialId)?.code ?? lineOf(row.original)?.materialId ?? "" },
    { id: "qty", header: "Quantity", accessorFn: (c) => c.qty, cell: ({ row }) => formatQty(row.original.qty, lineOf(row.original)?.uom ?? ""), meta: { numeric: true } },
    { id: "scanned", header: "Scanned", accessorFn: (c) => scanned.includes(c.carton), cell: ({ row }) => (scanned.includes(row.original.carton) ? "Scanned" : status === "received" ? "—" : "To scan") },
  ];

  return (
    <>
      <DataTable data={list} columns={columns} caption="Cartons on the supplier's packing list." />
      <p className="text-sm font-semibold">{status === "received" ? `${list.length} cartons on the list` : `${scanned.length} of ${list.length} cartons`}</p>
      {editable ? (
        <>
          <ScanField label="Scan a carton" onScan={scan} tone={scanError ? "error" : "default"} message={scanError} />
          <div>
            <Button onClick={() => void finish()} disabled={receive.isPending}>
              Receive the scanned cartons
            </Button>
          </div>
        </>
      ) : null}
    </>
  );
}
