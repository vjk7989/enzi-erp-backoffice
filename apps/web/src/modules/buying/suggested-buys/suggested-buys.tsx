"use client";

import { nextNumber } from "@enzi/domain";
import { localToday } from "@enzi/domain/dates";
import { belowMoqText, buyingMoq } from "@enzi/domain/procurement/price-list";
import type { SuggestedBuy } from "@enzi/domain/procurement/suggested-buy";
import { salesVelocity, sizeCurve, sizeSplitText, splitBySizes } from "@enzi/domain/procurement/size-curve";
import { draftPos, type PickedBuy } from "@enzi/domain/procurement/suggested-po";
import {
  Button,
  Card,
  CardContent,
  DataTable,
  EmptyState,
  FieldError,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  StatusPill,
  toast,
} from "@enzi/ui";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useMemo, useRef, useState, type ComponentProps } from "react";
import { useSession } from "@/src/data/session";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { useMovements } from "../../stock/ledger/data";
import { useMasters } from "../masters";
import { priceListHooks } from "../price-lists/data";
import { poPrefix, poRepo } from "../purchase-orders/data";
import { companyOf, useSuggestedBuys } from "./data";

const SOURCES: Record<SuggestedBuy["source"], { label: string; tone: "blue" | "amber" | "neutral" }> = {
  "reorder-level": { label: "Reorder level", tone: "blue" },
  "order-shortage": { label: "Order shortage", tone: "amber" },
  "bom-shortage": { label: "Production need", tone: "neutral" },
};

const n = (x: number) => x.toLocaleString("en-IN");

export function SuggestedBuys() {
  const { user, can } = useSession();
  const qc = useQueryClient();
  const m = useMasters();
  const { lines, problems, isPending } = useSuggestedBuys();
  const priceLists = priceListHooks.useList({ pageSize: 10_000 });
  const [picked, setPicked] = useState<string[]>([]);
  const [qtys, setQtys] = useState<Record<string, string>>({});
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState<{ id: string; number: string; supplier: string }[]>([]);
  const inFlight = useRef(false);
  const canRaise = can("po.raise");
  const movements = useMovements();
  const velocities = useMemo(() => salesVelocity(movements.data ?? [], localToday()), [movements.data]);

  const qtyOf = (l: SuggestedBuy) => (qtys[l.id] !== undefined ? Number(qtys[l.id]) : l.qty);
  const supplierOf = (l: SuggestedBuy) => chosen[l.id] ?? l.supplierId;
  const code = (l: SuggestedBuy) => m.material(l.materialId)?.code ?? l.materialId;
  const placeName = (id: string) => m.location(id)?.name ?? id;
  const changed = (l: SuggestedBuy) => qtyOf(l) !== l.qty || (l.supplierId !== undefined && supplierOf(l) !== l.supplierId);
  /** The size sentence of a garment line for its current Buy qty; empty for other lines and for an invalid qty. */
  const sizesOf = (l: SuggestedBuy) => {
    const x = m.material(l.materialId);
    if (x?.kind !== "garment" || !x.styleCode || !x.colourCode) return "";
    const q = qtyOf(l);
    if (!Number.isInteger(q) || q <= 0) return "";
    return sizeSplitText(splitBySizes(q, sizeCurve(x.styleCode, x.colourCode, velocities)));
  };
  /** The warning for the supplier now chosen and the Buy qty now typed. */
  const belowOf = (l: SuggestedBuy) => {
    const id = supplierOf(l);
    return id ? belowMoqText(qtyOf(l), buyingMoq(priceLists.data?.items ?? [], id, l.materialId, l.uom, localToday()), l.uom) : undefined;
  };
  const ticked = lines.filter((l) => picked.includes(l.id));

  const create = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    try {
      await run();
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  };
  const run = async () => {
    const buys: PickedBuy[] = ticked.map((l) => ({
      materialId: l.materialId,
      materialCode: code(l),
      locationId: l.locationId,
      uom: l.uom,
      suggestedQty: l.qty,
      defaultSupplierId: l.supplierId,
      why: sizesOf(l) && !sizesOf(l).startsWith("No sales") ? `${l.why} ${sizesOf(l)}` : l.why,
      qty: qtyOf(l),
      supplierId: supplierOf(l),
      overrideReason: reasons[l.id],
    }));
    const pos = (await poRepo.list({ pageSize: 10_000 })).items;
    const now = new Date().toISOString();
    const r = draftPos(buys, {
      suppliers: m.suppliers,
      priceLists: priceLists.data?.items ?? [],
      pos,
      materials: m.materials,
      fx: m.fx,
      user: { id: user!.id, name: user!.name },
      at: now,
      today: localToday(),
      companyOf,
    });
    if (!r.ok) return setError(r.error);
    setError("");
    const numbers = pos.map((p) => p.number);
    const made: typeof created = [];
    for (const o of r.orders) {
      const number = nextNumber(poPrefix(o.companyId), numbers);
      numbers.push(number);
      const row = await poRepo.create({ ...o, number });
      made.push({ id: row.id, number: row.number, supplier: m.supplierName(row.supplierId) });
    }
    await qc.invalidateQueries({ queryKey: ["purchase-orders"] });
    setCreated(made);
    setPicked([]);
    setQtys({});
    setChosen({});
    setReasons({});
    toast(`${made.length} draft ${made.length === 1 ? "purchase order is" : "purchase orders are"} ready.`);
  };

  const columns: ComponentProps<typeof DataTable<SuggestedBuy>>["columns"] = [
    {
      id: "source",
      header: "Source",
      accessorFn: (l) => SOURCES[l.source].label,
      cell: ({ row: { original: l } }) => <StatusPill tone={SOURCES[l.source].tone}>{SOURCES[l.source].label}</StatusPill>,
    },
    { id: "material", header: "Material", accessorFn: (l) => `${code(l)} ${m.materialLabel(l.materialId)}`, cell: ({ row: { original: l } }) => <span className="flex flex-col"><span className="font-mono text-[13px] font-semibold">{code(l)}</span><span>{m.materialLabel(l.materialId)}</span></span> },
    { id: "to", header: "Deliver to", accessorFn: (l) => placeName(l.locationId) },
    { id: "ready", header: "Ready", meta: { numeric: true }, accessorFn: (l) => l.inputs.ready, cell: ({ row: { original: l } }) => n(l.inputs.ready) },
    { id: "onOrder", header: "On order", meta: { numeric: true }, accessorFn: (l) => l.inputs.onOrder, cell: ({ row: { original: l } }) => n(l.inputs.onOrder) },
    { id: "waiting", header: "Waiting", meta: { numeric: true }, accessorFn: (l) => l.inputs.waiting, cell: ({ row: { original: l } }) => n(l.inputs.waiting) },
    { id: "production", header: "For production", meta: { numeric: true }, accessorFn: (l) => l.inputs.production ?? 0, cell: ({ row: { original: l } }) => n(l.inputs.production ?? 0) },
    { id: "range", header: "Min–max", accessorFn: (l) => (l.inputs.min === undefined ? "" : `${n(l.inputs.min)}–${n(l.inputs.max ?? 0)}`), cell: ({ row: { original: l } }) => (l.inputs.min === undefined ? "None" : `${n(l.inputs.min)}–${n(l.inputs.max ?? 0)}`) },
    { id: "suggested", header: "Suggested", meta: { numeric: true }, accessorFn: (l) => l.qty, cell: ({ row: { original: l } }) => n(l.qty) },
    {
      id: "buy",
      header: "Buy",
      meta: { numeric: true },
      accessorFn: qtyOf,
      cell: ({ row: { original: l } }) =>
        canRaise ? (
          <Input aria-label={`Buy quantity for ${code(l)}`} className="ml-auto w-24" type="number" inputMode="decimal" min={0} value={qtys[l.id] ?? String(l.qty)} onChange={(e) => setQtys({ ...qtys, [l.id]: e.target.value })} />
        ) : (
          n(l.qty)
        ),
    },
    { id: "unit", header: "Unit", accessorFn: (l) => l.uom },
    {
      id: "supplier",
      header: "Supplier",
      accessorFn: (l) => (supplierOf(l) ? m.supplierName(supplierOf(l)!) : ""),
      cell: ({ row: { original: l } }) => {
        const id = supplierOf(l);
        const hold = (sid: string) => (m.supplier(sid)?.status === "on-hold" ? " (on hold)" : "");
        if (!canRaise) return id ? `${m.supplierName(id)}${hold(id)}` : "None yet";
        return (
          <Select value={id ?? ""} onValueChange={(v) => setChosen({ ...chosen, [l.id]: v })}>
            <SelectTrigger aria-label={`Supplier for ${code(l)}`} className="w-48">
              <SelectValue placeholder="Choose a supplier" />
            </SelectTrigger>
            <SelectContent>
              {m.suppliers.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name}
                  {hold(s.id)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        );
      },
    },
    {
      id: "price",
      header: "Price",
      meta: { numeric: true },
      accessorFn: (l) => l.rate,
      cell: ({ row: { original: l } }) => (l.rate > 0 && supplierOf(l) === l.supplierId ? l.rate.toLocaleString("en-IN") : "Set on the PO"),
    },
    {
      id: "why",
      header: "Why",
      accessorFn: (l) => l.why,
      cell: ({ row: { original: l } }) => (
        <span className="flex min-w-48 flex-col gap-2">
          <span>{l.why}</span>
          {sizesOf(l) && <span className="text-muted-foreground">{sizesOf(l)}</span>}
          {belowOf(l) && (
            <span role="status" className="text-status-amber-foreground">
              {belowOf(l)}
            </span>
          )}
          {canRaise && changed(l) && (
            <Input aria-label={`Why change ${code(l)}`} placeholder="Why change this?" value={reasons[l.id] ?? ""} onChange={(e) => setReasons({ ...reasons, [l.id]: e.target.value })} />
          )}
        </span>
      ),
    },
  ];

  if (isPending || m.loading) return <Skeleton className="h-64 w-full" aria-busy />;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Buying"
        title="Suggested buys"
        subtitle={`${lines.length} ${lines.length === 1 ? "line" : "lines"} to buy. Tick lines and create draft purchase orders, one per supplier.${canRaise ? "" : " You can view this but not raise purchase orders."}`}
        actions={
          <>
            <Button asChild variant="outline">
              <Link href="/buying/suggested-buys/levels">Reorder levels</Link>
            </Button>
            {canRaise && (
              <Button onClick={() => void create()} loading={saving} disabled={ticked.length === 0}>
                Create POs
              </Button>
            )}
          </>
        }
      />
      {problems.length > 0 && (
        <ul role="alert" className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      {error && <FieldError>{error}</FieldError>}
      {created.length > 0 && (
        <Card>
          <CardContent className="flex flex-col gap-1 pt-4" role="status">
            <p className="font-semibold">Draft purchase orders:</p>
            {created.map((p) => (
              <Link key={p.id} href={recordHref("purchase-orders", p.id)} className="text-[13px] font-semibold text-primary-text underline">
                {p.number} · {p.supplier}
              </Link>
            ))}
          </CardContent>
        </Card>
      )}
      {lines.length === 0 ? (
        <EmptyState title="Nothing to buy right now." description="Every material is at or above its minimum." />
      ) : (
        <DataTable
          data={lines}
          columns={columns}
          caption={`${lines.length} suggested buys`}
          searchable
          emptyText="No line matches."
          selection={
            canRaise
              ? {
                  selected: picked,
                  onChange: setPicked,
                  rowId: (l) => l.id,
                  label: (l) => `Select ${code(l)} for ${placeName(l.locationId)}`,
                  canSelect: (l) => !!supplierOf(l),
                }
              : undefined
          }
        />
      )}
    </div>
  );
}
