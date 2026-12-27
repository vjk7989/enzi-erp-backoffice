"use client";

/** Plan an incoming shipment from one or more orders of a supplier (E33.3). `?po=` starts from one order. */
import { can } from "@enzi/domain/access";
import { canReceive, type PoLine, type PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import { shippable, type IncomingShipment } from "@enzi/domain/warehouse/incoming";
import { Button, Card, CardContent, Checkbox, EmptyState, Field, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Skeleton, toast } from "@enzi/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import { useSession } from "@/src/data/session";
import { useMasters } from "@/src/modules/buying/masters";
import { ALL_ROWS, poHooks } from "@/src/modules/buying/purchase-orders/data";
import { receiptHooks } from "@/src/modules/buying/receipts/data";
import { useActor } from "@/src/modules/buying/requisitions/ctx";
import { arrivalHooks } from "@/src/modules/warehouse/arrivals/data";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { toastFailure } from "@/src/shell/toast-failure";
import { createIncomingNow, incomingHooks } from "./data";

const back = { label: "Buying · Incoming shipments", href: "/buying/shipments" };
type Offered = { po: PurchaseOrder; line: PoLine; offer: number };
type Chosen = { supplierId: string; qty: Record<string, string> };
const PLANNED = { departed: "", landed: "", cleared: "", arrives: "" };

export function IncomingForm() {
  const { user } = useSession();
  const { ctx } = useActor();
  const router = useRouter();
  const fromPo = useSearchParams().get("po");
  const qc = useQueryClient();
  const m = useMasters();
  const { data: pos } = poHooks.useList(ALL_ROWS);
  const { data: shipments } = incomingHooks.useList(ALL_ROWS);
  const { data: arrivals } = arrivalHooks.useList(ALL_ROWS);
  const { data: receipts } = receiptHooks.useList(ALL_ROWS);
  const [picked, setPicked] = useState<Chosen>();
  const [mode, setMode] = useState<IncomingShipment["mode"]>("road");
  const [carrier, setCarrier] = useState("");
  const [transportNo, setTransportNo] = useState("");
  const [planned, setPlanned] = useState(PLANNED);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const working = useRef(false);

  if (!can(user, "po.transition")) return <EmptyState title="You cannot plan a shipment." description="Sourcing and the founder plan incoming shipments." />;
  if (!pos || !shipments || !arrivals || !receipts || m.loading) return <Skeleton className="h-64 w-full" aria-busy />;

  const offered: Offered[] = pos.items.filter(canReceive).flatMap((po) =>
    po.lines
      .map((line) => ({ po, line, offer: shippable(line, shipments.items, arrivals.items, receipts.items).offer }))
      .filter((o) => o.offer > 0),
  );
  // Until the person changes something, the form starts from the order in the address.
  const start = offered.filter((o) => o.po.id === fromPo);
  const chosen: Chosen = picked ?? { supplierId: start[0]?.po.supplierId ?? "", qty: Object.fromEntries(start.map((o) => [o.line.id, String(o.offer)])) };
  const supplierIds = [...new Set(offered.map((o) => o.po.supplierId))];
  const mine = offered.filter((o) => o.po.supplierId === chosen.supplierId);
  const ticked = mine.filter((o) => chosen.qty[o.line.id] !== undefined);
  const first = ticked[0]?.po;
  const country = m.supplier(chosen.supplierId)?.country;
  const crossBorder = !!first && m.location(first.deliverToId)?.country !== country;

  const setQty = (lineId: string, value: string | undefined) => {
    const qty = { ...chosen.qty };
    if (value === undefined) delete qty[lineId];
    else qty[lineId] = value;
    setPicked({ supplierId: chosen.supplierId, qty });
  };
  const date = (key: keyof typeof PLANNED, label: string) => (
    <Field label={label} htmlFor={`ish-${key}`}>
      <Input id={`ish-${key}`} type="date" value={planned[key]} onChange={(e) => setPlanned({ ...planned, [key]: e.target.value })} />
    </Field>
  );

  const submit = async () => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError("");
    let saved = false;
    try {
      const lines = ticked.map((o) => ({ poId: o.po.id, poLineId: o.line.id, qty: Number(chosen.qty[o.line.id]) }));
      const r = await createIncomingNow({ mode, carrier, transportNo, lines, planned }, ctx());
      if (!r.ok) return setError(r.error);
      saved = true;
      await qc.invalidateQueries();
      toast(`Shipment ${r.patch.number} is planned.`);
      router.push(recordHref("incoming-shipments", r.patch.id));
    } catch (e) {
      toastFailure(e);
    } finally {
      // After a save the button stays locked while the next page opens.
      working.current = saved;
      setBusy(saved);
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
      <PageHeader eyebrow="Buying" title="Plan a shipment" subtitle="What a supplier will send, how it travels and when it should arrive." back={back} />
      <Card>
        <CardContent className="flex flex-col gap-4 pt-4">
          <Field label="Supplier" htmlFor="ish-supplier">
            <Select value={chosen.supplierId} onValueChange={(supplierId) => setPicked({ supplierId, qty: {} })}>
              <SelectTrigger id="ish-supplier">
                <SelectValue placeholder="Choose a supplier" />
              </SelectTrigger>
              <SelectContent>
                {supplierIds.map((id) => (
                  <SelectItem key={id} value={id}>
                    {m.supplierName(id)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {mine.length > 0 && (
            <fieldset className="flex flex-col gap-3">
              <legend className="mb-1 text-sm font-medium">What is being sent</legend>
              {mine.map(({ po, line, offer }) => {
                const name = `${po.number} · ${m.material(line.materialId)?.name ?? line.materialId}`;
                const value = chosen.qty[line.id];
                return (
                  <div key={line.id} className="flex flex-wrap items-center gap-3 text-sm">
                    <label className="flex flex-1 items-center gap-2">
                      <Checkbox checked={value !== undefined} onChange={(e) => setQty(line.id, e.target.checked ? String(offer) : undefined)} />
                      {name} · {offer} {line.uom} to ship, to {m.location(po.deliverToId)?.name ?? "—"}
                    </label>
                    {value !== undefined && <Input aria-label={`Quantity of ${name}`} type="number" min="0" step="0.01" className="w-32" value={value} onChange={(e) => setQty(line.id, e.target.value)} />}
                  </div>
                );
              })}
            </fieldset>
          )}
          {supplierIds.length === 0 && <p className="text-sm text-muted-foreground">No order has anything left to ship.</p>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="How it travels" htmlFor="ish-mode">
              <Select value={mode} onValueChange={(v) => setMode(v as IncomingShipment["mode"])}>
                <SelectTrigger id="ish-mode">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="road">Road</SelectItem>
                  <SelectItem value="sea">Sea</SelectItem>
                  <SelectItem value="air">Air</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field label="Carrier" htmlFor="ish-carrier">
              <Input id="ish-carrier" value={carrier} onChange={(e) => setCarrier(e.target.value)} />
            </Field>
            <Field label="Transport number (optional)" htmlFor="ish-transport">
              <Input id="ish-transport" value={transportNo} onChange={(e) => setTransportNo(e.target.value)} />
            </Field>
            {date("departed", "Planned departure")}
            {crossBorder && date("landed", "Planned landing")}
            {crossBorder && date("cleared", "Planned customs clearance")}
            {date("arrives", "Planned arrival")}
          </div>
        </CardContent>
      </Card>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div>
        <Button type="submit" loading={busy}>
          Save shipment
        </Button>
      </div>
    </form>
  );
}
