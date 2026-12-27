"use client";

import { nextNumber } from "@enzi/domain";
import { arrivalRepo } from "../../warehouse/arrivals/data";
import { incomingRepo } from "../shipments/data";
import { useQuery } from "@tanstack/react-query";
import { expectedFrom } from "@enzi/domain/warehouse/incoming";
import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";
import {
  Button,
  Card,
  CardContent,
  EmptyState,
  Field,
  FieldError,
  FieldHint,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Textarea,
  formatDate,
  formatQty,
  toast,
} from "@enzi/ui";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import { localToday } from "@enzi/domain/dates";
import { ALL_ROWS, poHooks } from "../purchase-orders/data";
import { canReceive, convertQty, lineMaxReceivable, withinTolerance, type PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import { materialLabel } from "../purchase-orders/format";
import { useMasters } from "../masters";
import { receiptHooks, receiptRepo, usePostReceipt } from "./data";
import { receiptGate } from "@enzi/domain/production/gate";
import { productionOrderHooks, } from "../../making/production-orders/data";
import { inspectionHooks } from "../../making/inspections/data";
import { garmentSizes } from "./garment";
import { RollRows, type RollInput } from "./roll-rows";
import { canPostReceipt, receiptLinesFromPo, receiptProblems, ReceiptSchema, rollsProblem, withStockQty } from "@enzi/domain/procurement/receipt";
import { recordHref } from "@/src/shell/links";
import { toastFailure } from "@/src/shell/toast-failure";
import { ALL as ALL_STYLES, stylesHooks } from "../../stock/styles/data";

type Unit = "m" | "kg" | "roll" | "pcs";

const InputSchema = ReceiptSchema.omit({ id: true, createdAt: true, updatedAt: true });

export function ReceiptForm() {
  const params = useSearchParams();
  const { user } = useSession();
  const { data, isLoading } = poHooks.useList(ALL_ROWS);
  const arrivalParam = params.get("arrival");
  // Read from storage when the form opens: lists in memory can be older than the truck just recorded, and the quantities
  // are set once. It is never dropped from memory while the form is open, so a later refetch keeps what was typed.
  const { data: truck, isLoading: truckLoading } = useQuery({
    queryKey: ["receipts", "truck", arrivalParam],
    queryFn: async () => {
      const arrivals = (await arrivalRepo.list(ALL_ROWS)).items;
      const arrival = arrivals.find((a) => a.id === arrivalParam);
      if (!arrival) return null;
      const shipment = arrival.shipmentId ? await incomingRepo.get(arrival.shipmentId) : undefined;
      return { arrival, expected: expectedFrom(arrival, shipment ?? undefined, arrivals, (await receiptRepo.list(ALL_ROWS)).items) };
    },
    enabled: !!arrivalParam,
    staleTime: Infinity,
    gcTime: 0,
  });
  const [chosen, setChosen] = useState("");
  const back = { label: "Buying · Receipts", href: "/buying/receipts" };

  if (!canPostReceipt(user)) {
    return (
      <EmptyState
        title="You can view this but not change it."
        description="Only warehouse, sourcing or the founder can record a delivery."
        action={
          <Button asChild variant="outline">
            <Link href={back.href}>Back to receipts</Link>
          </Button>
        }
      />
    );
  }
  if (isLoading || truckLoading) return <Skeleton className="h-64 w-full" aria-busy />;

  const poId = params.get("po") ?? chosen;
  const all = data?.items ?? [];
  const po = all.find((p) => p.id === poId);
  const receivable = all.filter(canReceive);

  if (poId && (!po || !canReceive(po))) {
    return (
      <EmptyState
        title={po ? `${po.number} is ${po.status.replace("-", " ")}, so it cannot take a delivery.` : "We can't find that purchase order."}
        action={
          <Button asChild variant="outline">
            <Link href={back.href}>Back to receipts</Link>
          </Button>
        }
      />
    );
  }

  if (!po) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader eyebrow="Buying" title="Which order did the delivery come against?" back={back} />
        <Card>
          <CardContent className="max-w-md">
            <Field label="Purchase order" htmlFor="rc-po">
              <Select value={chosen} onValueChange={setChosen}>
                <SelectTrigger id="rc-po">
                  <SelectValue placeholder="Choose an order that is on its way" />
                </SelectTrigger>
                <SelectContent>
                  {receivable.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.number} · {p.purpose || "No purpose noted"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </CardContent>
        </Card>
      </div>
    );
  }
  const mine = truck?.arrival.poId === po.id ? truck : undefined;
  return <FormBody key={po.id} po={po} arrivalId={mine?.arrival.id} expected={mine?.expected} />;
}

/** `expected`: what the arrival's shipment still has on the way per order line; "Received" and "Shipped" start from it. */
function FormBody({ po, arrivalId, expected }: { po: PurchaseOrder; arrivalId?: string; expected?: ReadonlyMap<string, number> }) {
  const router = useRouter();
  const { user } = useSession();
  const m = useMasters();
  const create = receiptHooks.useCreate();
  const post = usePostReceipt();

  const { data: styles } = stylesHooks.useList(ALL_STYLES);
  const open = receiptLinesFromPo(po);
  const { data: prodOrders } = productionOrderHooks.useList(ALL_ROWS);
  const { data: inspections } = inspectionHooks.useList(ALL_ROWS);
  const { data: receipts } = receiptHooks.useList(ALL_ROWS);
  const startOf = (l: (typeof open)[number]) => (expected ? (expected.get(l.poLineId) ?? 0) : l.qty);
  const [qtys, setQtys] = useState<string[]>(() => open.map((l) => String(startOf(l))));
  const [units, setUnits] = useState<Unit[]>(() => open.map((l) => l.uom));
  const [shipped, setShipped] = useState<string[]>(() => open.map((l) => String(startOf(l))));
  const [damaged, setDamaged] = useState<string[]>(() => open.map(() => "0"));
  /** The exact PO-unit number of each field the user has not typed in (the prefill); typing in a field drops it. */
  const [exact, setExact] = useState<Record<string, number>>(() =>
    Object.fromEntries(open.flatMap((l, i) => [[`qty-${i}`, startOf(l)], [`shipped-${i}`, startOf(l)], [`damaged-${i}`, 0]])),
  );
  const typed = (key: string, set: (f: (q: string[]) => string[]) => void, i: number, value: string) => {
    setExact((x) => Object.fromEntries(Object.entries(x).filter(([k]) => k !== `${key}-${i}`)));
    set((q) => q.map((v, j) => (j === i ? value : v)));
  };
  const [rollInputs, setRollInputs] = useState<Record<number, RollInput[]>>({});
  const [sizeQtys, setSizeQtys] = useState<Record<string, string>>({});
  const [locationId, setLocationId] = useState(po.deliverToId);
  const [receivedOn, setReceivedOn] = useState(localToday());
  const [notes, setNotes] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [lineErrors, setLineErrors] = useState<Record<number, string>>({});
  const [saving, setSaving] = useState(false);

  const supplier = m.supplier(po.supplierId);
  const poLineOf = (id: string) => po.lines.find((l) => l.id === id)!;
  const isGarment = (materialId: string) => m.material(materialId)?.kind === "garment";
  const isFabric = (materialId: string) => m.material(materialId)?.kind === "fabric";
  /** The sizes a garment can come in, or the reason it cannot go into stock (not linked, or not in the style catalogue). */
  const garment = (materialId: string) => garmentSizes(m.material(materialId), styles?.items);
  /** The units a line can be counted in: its own, plus the other metre, kilo or roll units this material converts to. */
  const unitsFor = (materialId: string, uom: Unit): Unit[] => {
    const mat = m.material(materialId);
    if (!mat) return [uom];
    return [uom, ...(["m", "kg", "roll"] as const).filter((u) => u !== uom && convertQty(mat, 1, uom, u) !== undefined)];
  };
  /** What was counted (or shipped, or damaged: `text`), in the order line's unit (two decimals); NaN when it is not a number. */
  const inPoUnit = (i: number, materialId: string, uom: Unit, text = qtys[i], key = "qty") => {
    const kept = exact[`${key}-${i}`];
    if (kept !== undefined) return kept;
    const typed = text.trim() === "" ? NaN : Number(text);
    const mat = m.material(materialId);
    return units[i] === uom || !mat ? typed : (convertQty(mat, typed, units[i], uom) ?? NaN);
  };
  /** Counting in another unit: show what is already there in the new unit (8.33 roll for 500 m); a field not typed in still posts its exact order-unit value. */
  const switchUnit = (i: number, materialId: string, to: Unit) => {
    const mat = m.material(materialId);
    const from = units[i];
    const carry = (text: string) => {
      const n = Number(text);
      const v = mat && text.trim() !== "" && Number.isFinite(n) ? convertQty(mat, n, from, to) : undefined;
      return v === undefined ? text : String(v);
    };
    setQtys((q) => q.map((v, j) => (j === i ? carry(v) : v)));
    setShipped((q) => q.map((v, j) => (j === i ? carry(v) : v)));
    setDamaged((q) => q.map((v, j) => (j === i ? carry(v) : v)));
    setUnits((u) => u.map((x, j) => (j === i ? to : x)));
  };
  const sizesOf = (materialId: string) => garment(materialId).sizes;

  const gateMessage =
    prodOrders && inspections && receipts
      ? receiptGate({
          po,
          lines: open.map((l, i) => ({ poLineId: l.poLineId, qty: inPoUnit(i, l.materialId, l.uom) })).map((l) => ({ ...l, qty: Number.isFinite(l.qty) ? l.qty : 0 })),
          productionOrders: prodOrders.items,
          inspections: inspections.items,
          receipts: receipts.items,
          garmentIds: new Set(m.materials.filter((x) => x.kind === "garment").map((x) => x.id)),
        })
      : null;

  const busy = useRef(false); // set before any await, so a second click cannot reuse the number the first one is about to take
  const submit = async (andPost: boolean) => {
    if (busy.current) return;
    busy.current = true;
    try {
      await save(andPost);
    } finally {
      busy.current = false;
    }
  };
  const save = async (andPost: boolean) => {
    const now = new Date().toISOString();
    /** Rolls are typed in the unit the line is counted in; they are saved in the order line's unit, like the quantity. */
    const rollsOf = (i: number, l: (typeof open)[number]) => {
      const typedRolls = isFabric(l.materialId) ? (rollInputs[i] ?? []) : [];
      const mat = m.material(l.materialId);
      return typedRolls.map((r) => {
        const n = r.qty.trim() === "" ? NaN : Number(r.qty);
        const v = units[i] === l.uom || !mat ? n : (convertQty(mat, n, units[i], l.uom) ?? NaN);
        return { qty: Number.isFinite(v) && units[i] !== l.uom ? Math.round(v * 1000) / 1000 : v, dyeLot: r.lot.trim(), ...(r.shade.trim() ? { shade: r.shade.trim() } : {}) };
      });
    };
    const lines = open.map((l, i) => ({
      ...l,
      qty: inPoUnit(i, l.materialId, l.uom),
      shippedQty: inPoUnit(i, l.materialId, l.uom, shipped[i], "shipped"),
      damagedQty: inPoUnit(i, l.materialId, l.uom, damaged[i], "damaged"),
      ...(isGarment(l.materialId)
        ? { sizes: sizesOf(l.materialId).flatMap((z) => (Number(sizeQtys[`${i}-${z}`] || 0) > 0 ? [{ size: z, qty: Number(sizeQtys[`${i}-${z}`]) }] : [])) }
        : {}),
      ...(rollsOf(i, l).length > 0 ? { rolls: rollsOf(i, l) } : {}),
    }));
    const draft = {
      number: nextNumber("GRN", (await receiptRepo.list({ pageSize: 10_000 })).items.map((r) => r.number)),
      status: "draft" as const,
      poId: po.id,
      ...(arrivalId ? { arrivalId } : {}),
      locationId,
      receivedOn,
      receivedBy: user.name,
      notes,
      lines,
      history: [{ at: now, by: user.name, text: `Started against ${po.number}` }],
    };
    const perLine: Record<number, string> = {};
    lines.forEach((l, i) => {
      const rollProblem = l.rolls ? rollsProblem({ ...l, uom: units[i] === "roll" || units[i] === "pcs" ? units[i] : l.uom }) : null;
      if (!Number.isFinite(l.qty) || l.qty < 0) perLine[i] = "Enter a quantity of zero or more.";
      else if (!withinTolerance(poLineOf(l.poLineId), l.qty))
        perLine[i] = `That is more than the ${formatQty(lineMaxReceivable(poLineOf(l.poLineId)) - poLineOf(l.poLineId).receivedQty, l.uom)} this line can still take.`;
      else if (!Number.isFinite(l.shippedQty) || l.shippedQty < 0 || !Number.isFinite(l.damagedQty) || l.damagedQty < 0)
        perLine[i] = "Shipped and damaged pieces must be zero or more.";
      else if (l.sizes) {
        const given = sizesOf(l.materialId).map((z) => sizeQtys[`${i}-${z}`] ?? "");
        const problem = garment(l.materialId).problem;
        if (problem) perLine[i] = problem;
        else if (given.some((v) => v.trim() !== "" && !(Number.isInteger(Number(v)) && Number(v) >= 0))) perLine[i] = "Enter whole pieces for each size.";
        else if (l.sizes.reduce((t, x) => t + x.qty, 0) !== l.qty) perLine[i] = `The sizes add up to ${l.sizes.reduce((t, x) => t + x.qty, 0)}, not the ${l.qty} received.`;
      } else if (rollProblem) perLine[i] = rollProblem;
    });
    const parsed = InputSchema.safeParse(draft);
    const messages = [
      ...(parsed.success ? [] : parsed.error.issues.filter((i) => i.path[0] !== "lines").map((i) => i.message)),
      ...(Object.keys(perLine).length === 0 ? receiptProblems(draft, po, user) : []),
    ];
    // a draft may wait for the material to be completed; posting may not
    const stocked = andPost && Object.keys(perLine).length === 0 ? withStockQty(lines, m.materials) : undefined;
    if (stocked && !stocked.ok) messages.push(stocked.error);
    setLineErrors(perLine);
    setErrors(messages);
    if (messages.length > 0 || Object.keys(perLine).length > 0) {
      toast("This delivery can't be saved yet. The problems are shown on the page.");
      return;
    }
    setSaving(true);
    try {
      const created = await create.mutateAsync(draft);
      if (andPost) {
        const out = await post.mutateAsync(created.id);
        toast(`${out.receipt.number} posted. ${out.po.number} is now ${out.po.status.replace("-", " ")}.`);
      } else {
        toast(`${created.number} saved as a draft.`);
      }
      router.push(recordHref("receipts", created.id));
    } catch (e) {
      toastFailure(e);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={po.number}
        title={`Record what arrived from ${supplier?.name ?? "the supplier"}`}
        subtitle={`Quantities start at what ${expected ? "the shipment still has on the way" : "is still owed"}. Change them to what was actually counted.`}
        back={{ label: "Buying · Receipts", href: "/buying/receipts" }}
      />
      {errors.length > 0 ? (
        <div className="flex flex-col gap-1">
          {errors.map((e) => (
            <FieldError key={e}>{e}</FieldError>
          ))}
        </div>
      ) : null}
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <Card>
          <CardContent className="flex flex-col gap-4">
            {open.map((l, i) => {
              const pl = poLineOf(l.poLineId);
              const choices = unitsFor(l.materialId, l.uom);
              const readout = (text: string, key: string) => {
                const v = units[i] !== l.uom ? inPoUnit(i, l.materialId, l.uom, text, key) : NaN;
                return Number.isFinite(v) ? <span className="text-sm text-muted-foreground">= {formatQty(v, l.uom)}</span> : null;
              };
              return (
                <div key={l.poLineId} className="grid gap-2 md:grid-cols-[2fr_1fr_1fr_1fr] md:items-start">
                  <div className="flex flex-col">
                    <span className="font-semibold">{materialLabel(m.material(l.materialId))}</span>
                    <span className="text-xs text-muted-foreground">
                      Ordered {formatQty(pl.qty, pl.uom)} · received so far {formatQty(pl.receivedQty, pl.uom)} · due {formatDate(pl.dueDate)}
                    </span>
                  </div>
                  <Field
                    label={`Quantity received, line ${i + 1}`}
                    htmlFor={`rc-qty-${i}`}
                    error={lineErrors[i]}
                    hint={`Up to ${formatQty(Math.round((lineMaxReceivable(pl) - pl.receivedQty) * 100) / 100, pl.uom)} with ${pl.tolerancePct}% tolerance.`}
                  >
                    <Input
                      id={`rc-qty-${i}`}
                      inputMode="decimal"
                      value={qtys[i]}
                      onChange={(e) => typed("qty", setQtys, i, e.target.value)}
                    />
                    {choices.length > 1 ? (
                      <div className="mt-1 flex items-center gap-2">
                        <Select value={units[i]} onValueChange={(v) => switchUnit(i, l.materialId, v as Unit)}>
                          <SelectTrigger aria-label={`Counted in, line ${i + 1}`} className="w-28">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {choices.map((u) => (
                              <SelectItem key={u} value={u}>
                                {u}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {readout(qtys[i], "qty")}
                      </div>
                    ) : null}
                  </Field>
                  <Field label={`Shipped per dispatch note, line ${i + 1}`} htmlFor={`rc-shipped-${i}`}>
                    <Input id={`rc-shipped-${i}`} inputMode="decimal" value={shipped[i]} onChange={(e) => typed("shipped", setShipped, i, e.target.value)} />
                    {readout(shipped[i], "shipped")}
                  </Field>
                  <Field label={`Damaged, line ${i + 1}`} htmlFor={`rc-damaged-${i}`}>
                    <Input id={`rc-damaged-${i}`} inputMode="decimal" value={damaged[i]} onChange={(e) => typed("damaged", setDamaged, i, e.target.value)} />
                    {readout(damaged[i], "damaged")}
                  </Field>
                  {isGarment(l.materialId) && garment(l.materialId).problem ? <FieldError>{garment(l.materialId).problem}</FieldError> : null}
                  {isGarment(l.materialId) && !garment(l.materialId).problem ? (
                    <div className="flex flex-wrap gap-2 md:col-span-4">
                      {sizesOf(l.materialId).map((z) => (
                        <Field key={z} label={`Size ${z}, line ${i + 1}`} htmlFor={`rc-size-${i}-${z}`}>
                          <Input
                            id={`rc-size-${i}-${z}`}
                            className="w-20"
                            inputMode="numeric"
                            value={sizeQtys[`${i}-${z}`] ?? ""}
                            onChange={(e) => setSizeQtys((q) => ({ ...q, [`${i}-${z}`]: e.target.value }))}
                          />
                        </Field>
                      ))}
                    </div>
                  ) : null}
                  {isFabric(l.materialId) ? (
                    <RollRows line={i} uom={units[i]} rolls={rollInputs[i] ?? []} onChange={(next) => setRollInputs((r) => ({ ...r, [i]: next }))} />
                  ) : null}
                </div>
              );
            })}
          </CardContent>
        </Card>
        <aside className="flex flex-col gap-4 self-start">
          <Card>
            <CardContent className="flex flex-col gap-4">
              <Field label="Received at" htmlFor="rc-location">
                <Select value={locationId} onValueChange={setLocationId}>
                  <SelectTrigger id="rc-location">
                    <SelectValue placeholder="Choose a place" />
                  </SelectTrigger>
                  <SelectContent>
                    {m.locations.map((l) => (
                      <SelectItem key={l.id} value={l.id}>
                        {l.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Date it arrived" htmlFor="rc-date">
                <Input id="rc-date" type="date" value={receivedOn} onChange={(e) => setReceivedOn(e.target.value)} />
              </Field>
              <Field label="Notes" htmlFor="rc-notes">
                <Textarea id="rc-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
              </Field>
              <FieldHint>Every line starts as awaiting inspection.</FieldHint>
            </CardContent>
          </Card>
          <div className="flex flex-col gap-2">
            {gateMessage ? <FieldHint>{gateMessage}</FieldHint> : null}
            <Button loading={saving} disabled={!!gateMessage} onClick={() => void submit(true)}>
              Post this receipt
            </Button>
            <Button variant="outline" loading={saving} onClick={() => void submit(false)}>
              Save as draft
            </Button>
            <Button variant="ghost" asChild>
              <Link href={recordHref("purchase-orders", po.id)}>Leave without saving</Link>
            </Button>
          </div>
        </aside>
      </div>
    </div>
  );
}
