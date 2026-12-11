"use client";

import { can } from "@enzi/domain/access";
import { nextNumber } from "@enzi/domain";
import { canReceive, lineRemaining } from "@enzi/domain/procurement/purchase-order";
import { ARRIVAL_DOCUMENTS, ArrivalSchema, type Arrival } from "@enzi/domain/warehouse/arrival";
import { localToday } from "@enzi/domain/dates";
import { Button, Card, CardContent, EmptyState, Field, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Skeleton, Textarea, toast } from "@enzi/ui";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { useSession } from "@/src/data/session";
import { useMasters } from "@/src/modules/buying/masters";
import { ALL_ROWS, poHooks } from "@/src/modules/buying/purchase-orders/data";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { arrivalHooks, arrivalRepo } from "./data";

const back = { label: "Warehouse · Arrivals", href: "/warehouse/arrivals" };
const NO_DOCS = Object.fromEntries(ARRIVAL_DOCUMENTS.map((d) => [d.key, false])) as Arrival["documents"];

export function ArrivalForm() {
  const { user } = useSession();
  const router = useRouter();
  const m = useMasters();
  const create = arrivalHooks.useCreate();
  const working = useRef(false);
  const { data: pos } = poHooks.useList(ALL_ROWS);
  const [poId, setPoId] = useState("");
  const [vehicleNo, setVehicleNo] = useState("");
  const [carrier, setCarrier] = useState("");
  const [lrAwbNo, setLrAwbNo] = useState("");
  const [billOfEntryNo, setBillOfEntryNo] = useState("");
  const [cartons, setCartons] = useState("");
  const [documents, setDocuments] = useState(NO_DOCS);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (!can(user, "receipt.post")) return <EmptyState title="You cannot record an arrival." description="The warehouse, sourcing and the founder record deliveries." />;
  if (!pos) return <Skeleton className="h-64 w-full" aria-busy />;
  const open = pos.items.filter((p) => canReceive(p) && p.lines.some((l) => lineRemaining(l) > 0));

  const submit = async () => {
    if (working.current) return;
    if (!poId) return setError("Choose the order this delivery is for.");
    working.current = true;
    setBusy(true);
    try {
      const now = new Date().toISOString();
      const numbers = (await arrivalRepo.list({ pageSize: 10_000 })).items.map((a) => a.number);
      const parsed = ArrivalSchema.safeParse({
        id: "pending",
        createdAt: now,
        updatedAt: now,
        number: nextNumber("ARR", numbers),
        poId,
        arrivedAt: localToday(),
        vehicleNo,
        carrier,
        lrAwbNo,
        ...(billOfEntryNo.trim() ? { billOfEntryNo: billOfEntryNo.trim() } : {}),
        cartons: cartons.trim() === "" ? 0 : Number(cartons),
        documents,
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      if (!parsed.success) return setError(parsed.error.issues[0].message);
      const { id: _id, createdAt: _c, updatedAt: _u, ...input } = parsed.data;
      const saved = await create.mutateAsync(input as never);
      toast(`Arrival ${saved.number} recorded.`);
      router.push(recordHref("arrivals", saved.id));
    } finally {
      working.current = false;
      setBusy(false);
    }
  };

  return (
    <form
      noValidate
      className="flex max-w-3xl flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <PageHeader eyebrow="Warehouse" title="Record an arrival" subtitle="A delivery has reached the gate. Receiving the goods comes next." back={back} />
      <Card>
        <CardContent className="flex flex-col gap-4 pt-4">
          <Field label="Purchase order" htmlFor="arr-po">
            <Select value={poId} onValueChange={setPoId}>
              <SelectTrigger id="arr-po">
                <SelectValue placeholder="Choose an order" />
              </SelectTrigger>
              <SelectContent>
                {open.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.number} · {m.supplier(p.supplierId)?.name ?? "Supplier"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Vehicle number" htmlFor="arr-vehicle">
              <Input id="arr-vehicle" value={vehicleNo} onChange={(e) => setVehicleNo(e.target.value)} />
            </Field>
            <Field label="Carrier" htmlFor="arr-carrier">
              <Input id="arr-carrier" value={carrier} onChange={(e) => setCarrier(e.target.value)} />
            </Field>
            <Field label="LR or airway bill number" htmlFor="arr-lr">
              <Input id="arr-lr" value={lrAwbNo} onChange={(e) => setLrAwbNo(e.target.value)} />
            </Field>
            <Field label="Bill of entry number (optional)" htmlFor="arr-boe">
              <Input id="arr-boe" value={billOfEntryNo} onChange={(e) => setBillOfEntryNo(e.target.value)} />
            </Field>
            <Field label="Cartons" htmlFor="arr-cartons">
              <Input id="arr-cartons" inputMode="numeric" value={cartons} onChange={(e) => setCartons(e.target.value)} />
            </Field>
          </div>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">Documents that came with it</legend>
            {ARRIVAL_DOCUMENTS.map((d) => (
              <label key={d.key} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={documents[d.key]}
                  onChange={(e) => setDocuments({ ...documents, [d.key]: e.target.checked })}
                />
                {d.label}
              </label>
            ))}
          </fieldset>
          <Field label="Note (optional)" htmlFor="arr-note">
            <Textarea id="arr-note" value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </CardContent>
      </Card>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div>
        <Button type="submit" loading={busy}>
          Record arrival
        </Button>
      </div>
    </form>
  );
}
