"use client";

import { isJobWork } from "@enzi/domain/procurement/purchase-order";
import { bulkSampleApproved } from "@enzi/domain/procurement/sample";
import {
  FABRIC_BY,
  SUPPLY_MODES,
  createProductionOrder,
  defaultPlan,
  piecesFromRatio,
  planProblems,
  type FabricBy,
  type Plan,
  type SupplyMode,
} from "@enzi/domain/production/order";
import { stageLabel, styleStageLists, type StageListKey } from "@enzi/domain/production/stages";
import { parseSkuId, type StyleSize } from "@enzi/domain/product/style";
import {
  Button,
  Card,
  CardContent,
  EmptyState,
  Field,
  FieldError,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  formatDate,
  toast,
} from "@enzi/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { useSession } from "@/src/data/session";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";

import { useMasters } from "../../buying/masters";
import { ALL_ROWS, poHooks } from "../../buying/purchase-orders/data";
import { useActor } from "../../buying/requisitions/ctx";
import { ViewOnly } from "../../buying/requisitions/shared";
import { sampleHooks } from "../../buying/samples/data";
import { orderHooks } from "../../selling/orders/data";
import { ALL, stylesHooks } from "../../stock/styles/data";
import { serial, techPackHooks, versionLabel } from "../tech-packs/data";
import { FABRIC_LABELS, colourName, productionOrderHooks, productionOrderRepo } from "./data";

const MADE_FOR_LABELS: Record<SupplyMode, string> = { "to-stock": "Stock", "to-order": "Customer order" };

export function ProductionOrderForm({ po: poParam, line: lineParam }: { po?: string; line?: string }) {
  const { can } = useSession();
  const router = useRouter();
  const { ctx } = useActor();
  const m = useMasters();
  const pos = poHooks.useList(ALL_ROWS);
  const orders = productionOrderHooks.useList(ALL);
  const styles = stylesHooks.useList(ALL);
  const packs = techPackHooks.useList(ALL);
  const samples = sampleHooks.useList(ALL);
  const salesOrders = orderHooks.useList(ALL);
  const create = productionOrderHooks.useCreate();
  const busy = useRef(false);

  const [pick, setPick] = useState(poParam && lineParam ? `${poParam}|${lineParam}` : "");
  const [fabric, setFabric] = useState<FabricBy | "">("");
  const [parts, setParts] = useState<Record<string, string>>({});
  const [listKey, setListKey] = useState<StageListKey>("standard");
  const [supply, setSupply] = useState<SupplyMode>("to-stock");
  const [salesOrderId, setSalesOrderId] = useState("");
  const [plan, setPlan] = useState<Plan | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!can("production.manage")) {
    return <ViewOnly backHref="/making" backLabel="Production" description="Only sourcing or the founder can plan production." />;
  }
  if ([pos, orders, styles, packs, samples, salesOrders].some((q) => q.isPending) || m.loading) return <Skeleton className="h-40 w-full" />;

  const taken = new Set((orders.data?.items ?? []).map((o) => `${o.poId}|${o.poLineId}`));
  const lines = (pos.data?.items ?? [])
    .filter((p) => isJobWork(p) && !["draft", "pending-approval", "cancelled", "received", "closed"].includes(p.status))
    .flatMap((p) => p.lines.map((l) => ({ po: p, line: l, material: m.material(l.materialId) })))
    .filter((x) => x.material?.kind === "garment" && x.material.styleCode && !taken.has(`${x.po.id}|${x.line.id}`));
  const chosen = lines.find((x) => `${x.po.id}|${x.line.id}` === pick);
  const label = (x: (typeof lines)[number]) => `${x.po.number} · ${m.materialLabel(x.line.materialId)} · ${x.line.qty} pcs`;

  const style = chosen ? styles.data?.items.find((s) => s.code === chosen.material!.styleCode) : undefined;
  const mine = (packs.data?.items ?? []).filter((t) => t.styleId === style?.id).sort((a, b) => b.version - a.version);
  const pinned = mine.find((t) => t.status === "approved");
  const bulk = chosen && pinned ? bulkSampleApproved(samples.data?.items ?? [], chosen.material!.id, pinned.version) : false;
  const sizes: readonly StyleSize[] = style?.sizes ?? [];
  const fabricBy: FabricBy = fabric || (chosen?.po.components?.length ? "enzi" : "factory");
  const partOf = (s: string) => parts[s] ?? "1";
  const ratio = piecesFromRatio(sizes.map((s) => ({ size: s, parts: Number(partOf(s)) })), chosen?.line.qty ?? 0);
  const lists = style ? styleStageLists(style) : [];
  const list = lists.find((l) => l.key === listKey) ?? lists[0];
  const stages = list?.stages;
  const thePlan = plan ?? (chosen ? defaultPlan(chosen.line.dueDate, stages) : null);
  const problems = thePlan ? planProblems(thePlan, stages) : [];
  const planFields = [...(stages ?? []).map((s) => [s.name, stageLabel(s.name)] as const), ["final", "Final inspection"] as const, ["exFactory", "Ex-factory"] as const];
  const colour = chosen?.material?.colourCode;
  const forOrders = (salesOrders.data?.items ?? []).filter((o) =>
    o.lines.some((l) => {
      const sku = parseSkuId(l.skuId);
      return sku?.styleCode === style?.code && sku?.colourCode === colour && l.qty - l.cancelledQty - l.shippedQty > 0;
    }),
  );
  const salesOrder = supply === "to-order" ? forOrders.find((o) => o.id === salesOrderId) : undefined;
  const total = ratio.ok ? ratio.patch.reduce((s, r) => s + r.qty, 0) : 0;

  const choose = (v: string) => {
    setPick(v);
    setFabric("");
    setParts({});
    setPlan(null);
    setListKey("standard");
    setSupply("to-stock");
    setSalesOrderId("");
    setError(null);
  };

  const save = async () => {
    if (busy.current || !chosen || !style || !thePlan) return;
    if (!ratio.ok) return void setError(ratio.error);
    busy.current = true;
    try {
      const done = await serial(async () => {
        const existing = (await productionOrderRepo.list({ pageSize: 10_000 })).items;
        const r = createProductionOrder(
          {
            po: chosen.po,
            poLineId: chosen.line.id,
            material: chosen.material!,
            style,
            techPack: pinned ?? mine[0] ?? { id: "", version: 0, status: "none" },
            bulkSampleApproved: bulk,
            fabricBy,
            sizeRatio: ratio.patch,
            stageList: list.key,
            supply,
            salesOrder,
            plan: thePlan,
            existing,
          },
          ctx(),
        );
        return r.ok ? { ok: true as const, made: await create.mutateAsync(r.patch) } : r;
      });
      if (!done.ok) return void setError(done.error);
      setError(null);
      toast(`${done.made.number} is planned.`);
      router.push(recordHref("production-orders", done.made.id));
    } finally {
      busy.current = false;
    }
  };

  return (
    <>
      <PageHeader
        eyebrow="Making"
        title="Plan production"
        subtitle="Pick a job-work order line. The approved tech pack is pinned, you set the size split and the dates, and the factory starts cutting."
        back={{ label: "Production", href: "/making" }}
      />
      <div className="mt-6 flex max-w-3xl flex-col gap-4">
        {lines.length === 0 ? (
          <EmptyState title="No job-work line is waiting to be planned." description="Release a work order to a factory first, or every line already has a production order." />
        ) : (
          <Card>
            <CardContent className="flex flex-col gap-5 pt-6">
              <Field label="Job-work order line" htmlFor="prd-line">
                <Select value={pick} onValueChange={choose}>
                  <SelectTrigger id="prd-line" aria-label="Job-work order line">
                    <SelectValue placeholder="Choose a line" />
                  </SelectTrigger>
                  <SelectContent>
                    {lines.map((x) => (
                      <SelectItem key={`${x.po.id}|${x.line.id}`} value={`${x.po.id}|${x.line.id}`}>
                        {label(x)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>

              {chosen && style && thePlan ? (
                <>
                  <dl className="grid gap-3 text-sm sm:grid-cols-2">
                    <div>
                      <dt className="text-muted-foreground">Style</dt>
                      <dd className="font-semibold">
                        {style.name} · {colourName(chosen.material!.colourCode ?? "")}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Factory</dt>
                      <dd className="font-semibold">{m.supplierName(chosen.po.supplierId)}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Tech pack</dt>
                      <dd className="font-semibold">
                        {pinned ? (
                          <Link href={recordHref("tech-packs", pinned.id)} className="text-primary-text underline">
                            {pinned.number} {versionLabel(pinned)}, approved
                          </Link>
                        ) : (
                          "No approved version yet"
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Bulk sample</dt>
                      <dd className="font-semibold">{!pinned ? "Needs an approved tech pack" : bulk ? "Approved" : "Not approved yet"}</dd>
                    </div>
                  </dl>

                  <Field label="Stage list" htmlFor="prd-stage-list">
                    <Select value={list.key} onValueChange={(v) => {
                      setListKey(v as StageListKey);
                      setPlan(null);
                      setError(null);
                    }}>
                      <SelectTrigger id="prd-stage-list" aria-label="Stage list">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {lists.map((l) => (
                          <SelectItem key={l.key} value={l.key}>
                            {`${l.name} (${l.stages.map((s) => s.name).join(", ")})`}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>

                  <Field label="Made for" htmlFor="prd-made-for">
                    <Select value={supply} onValueChange={(v) => {
                      setSupply(v as SupplyMode);
                      setError(null);
                    }}>
                      <SelectTrigger id="prd-made-for" aria-label="Made for">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {SUPPLY_MODES.map((m2) => (
                          <SelectItem key={m2} value={m2}>
                            {MADE_FOR_LABELS[m2]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>

                  {supply === "to-order" ? (
                    <Field label="Customer order" htmlFor="prd-customer-order">
                      <Select value={salesOrderId} onValueChange={(v) => {
                        setSalesOrderId(v);
                        setError(null);
                      }}>
                        <SelectTrigger id="prd-customer-order" aria-label="Customer order">
                          <SelectValue placeholder="Choose a customer order" />
                        </SelectTrigger>
                        <SelectContent>
                          {forOrders.map((o) => (
                            <SelectItem key={o.id} value={o.id}>
                              {o.number}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Field>
                  ) : null}

                  <Field label="Who supplies the fabric" htmlFor="prd-fabric">
                    <Select value={fabricBy} onValueChange={(v) => {
                      setFabric(v as FabricBy);
                      setError(null);
                    }}>
                      <SelectTrigger id="prd-fabric" aria-label="Who supplies the fabric">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {FABRIC_BY.map((f) => (
                          <SelectItem key={f} value={f}>
                            {FABRIC_LABELS[f]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>

                  <fieldset className="flex flex-col gap-2">
                    <legend className="text-sm font-semibold">Size split ({chosen.line.qty} pieces)</legend>
                    <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
                      {sizes.map((s) => (
                        <Field key={s} label={`${s} parts`} htmlFor={`prd-parts-${s}`}>
                          <Input
                            id={`prd-parts-${s}`}
                            inputMode="decimal"
                            value={partOf(s)}
                            onChange={(e) => {
                              setParts((p) => ({ ...p, [s]: e.target.value }));
                              setError(null);
                            }}
                          />
                          <span data-numeric className="font-mono text-xs text-muted-foreground">
                            {ratio.ok ? ratio.patch.find((r) => r.size === s)?.qty : 0} pcs
                          </span>
                        </Field>
                      ))}
                    </div>
                    <p aria-live="polite" className="text-sm">
                      Total <span data-numeric className="font-mono font-semibold">{total}</span> of {chosen.line.qty}
                    </p>
                    {!ratio.ok ? <FieldError>{ratio.error}</FieldError> : null}
                  </fieldset>

                  <fieldset className="flex flex-col gap-2">
                    <legend className="text-sm font-semibold">Time and action (due {formatDate(chosen.line.dueDate)} on the order)</legend>
                    <div className="grid gap-3 sm:grid-cols-3">
                      {planFields.map(([k, name]) => (
                        <Field key={k} label={name} htmlFor={`prd-plan-${k.replace(/\s+/g, "-")}`}>
                          <Input id={`prd-plan-${k.replace(/\s+/g, "-")}`} type="date" value={thePlan[k]} onChange={(e) => {
                            setPlan({ ...thePlan, [k]: e.target.value });
                            setError(null);
                          }} />
                        </Field>
                      ))}
                    </div>
                    {problems.map((p) => (
                      <FieldError key={p}>{p}</FieldError>
                    ))}
                  </fieldset>

                  {error ? <FieldError>{error}</FieldError> : null}
                  <div className="flex gap-2">
                    <Button onClick={() => void save()} loading={create.isPending}>
                      Plan production
                    </Button>
                    <Button variant="outline" asChild>
                      <Link href="/making">Cancel</Link>
                    </Button>
                  </div>
                </>
              ) : null}
            </CardContent>
          </Card>
        )}
      </div>
    </>
  );
}

