"use client";

import { can } from "@enzi/domain/access";
import { nextNumber } from "@enzi/domain";
import {
  CHARGE_KINDS,
  LandedChargeSchema,
  editRefusal,
  newLandedCostRefusal,
  type ChargeKind,
  type LandedCharge,
  type LandedCost,
  type LandedCostAllocation,
} from "@enzi/domain/finance/landed-cost";
import { localToday } from "@enzi/domain/dates";
import { fromMinor, toMinor } from "@enzi/domain/finance/money";
import type { Material } from "@enzi/domain";
import { historyEntry } from "@enzi/domain/procurement/requisition";
import type { PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import type { Receipt } from "@enzi/domain/procurement/receipt";
import type { Style } from "@enzi/domain/product/style";
import { Button, Card, CardContent, CardHeader, CardTitle, DataTable, EmptyState, Field, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Skeleton, StatusPill, formatMoney, toast } from "@enzi/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";

import { useSession } from "@/src/data/session";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";

import { materialHooks } from "../../buying/materials/data";
import { useMasters } from "../../buying/masters";
import { ALL_ROWS, poHooks } from "../../buying/purchase-orders/data";
import { formatRate } from "../../buying/purchase-orders/format";
import { receiptHooks } from "../../buying/receipts/data";
import { skuLabel, stylesHooks } from "../../stock/styles/data";
import { journalHooks } from "../data";
import { allocation, goneCosts, journalsOf, landedCostHooks, loadValuationInputs, postLandedCostNow } from "./data";

const back = { label: "Money · Landed cost", href: "/money/landed-costs" };
const KIND_LABELS: Record<ChargeKind, string> = { freight: "Freight", insurance: "Insurance", duty: "Duty", other: "Other", "import-igst": "Import IGST" };
const ALL = { pageSize: 10_000 } as const;

type Row = { kind: ChargeKind; amount: string; currency: string; payerCompanyId: string };

/** Freight and insurance are paid by the buying company; duty and import IGST are paid in India. */
const defaultPayer = (kind: ChargeKind, po: PurchaseOrder) => (kind === "duty" || kind === "import-igst" ? "co-in" : po.companyId);
const defaultCurrency = (kind: ChargeKind, po: PurchaseOrder) => (kind === "duty" || kind === "import-igst" ? "INR" : po.currency);
const rowOf = (kind: ChargeKind, po: PurchaseOrder): Row => ({ kind, amount: "", currency: defaultCurrency(kind, po), payerCompanyId: defaultPayer(kind, po) });

function toCharge(r: Row): LandedCharge | undefined {
  const n = Number(r.amount);
  if (r.amount.trim() === "" || !Number.isFinite(n)) return undefined;
  try {
    return { kind: r.kind, amount: toMinor(n, r.currency), currency: r.currency, payerCompanyId: r.payerCompanyId };
  } catch {
    return undefined;
  }
}

/** Receipts that have no landed cost yet, to start one from. */
export function LandedCostNew() {
  const params = useSearchParams();
  const router = useRouter();
  const { user } = useSession();
  const receipts = receiptHooks.useList(ALL_ROWS);
  const pos = poHooks.useList(ALL_ROWS);
  const lcs = landedCostHooks.useList(ALL);
  const materials = materialHooks.useList(ALL);
  if ([receipts, pos, lcs, materials].some((q) => q.isPending)) return <Skeleton className="h-64 w-full" aria-busy />;
  if (!can(user, "money.post")) return <NoAccess />;
  const receiptId = params.get("receipt") ?? "";
  const receipt = receipts.data?.items.find((r) => r.id === receiptId);
  const po = receipt && pos.data?.items.find((p) => p.id === receipt.poId);
  const all = lcs.data?.items ?? [];
  if (!receiptId || !receipt || !po) {
    const open = (receipts.data?.items ?? []).filter((r) => r.status === "posted" && !newLandedCostRefusal(all, r.id));
    return (
      <div className="flex flex-col gap-6">
        <PageHeader eyebrow="Money" title="Which receipt is this for?" back={back} />
        {receiptId && <p role="alert" className="text-sm text-status-amber-foreground">We could not find that receipt.</p>}
        <Card>
          <CardContent className="max-w-md">
            <Field label="Posted receipt" htmlFor="lc-receipt">
              <Select value="" onValueChange={(id) => router.push(`/money/landed-costs/new?receipt=${encodeURIComponent(id)}`)}>
                <SelectTrigger id="lc-receipt">
                  <SelectValue placeholder="Choose a receipt without landed cost" />
                </SelectTrigger>
                <SelectContent>
                  {open.map((r) => (
                    <SelectItem key={r.id} value={r.id}>
                      {r.number} · {pos.data?.items.find((p) => p.id === r.poId)?.number ?? r.poId}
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
  const refusal = receipt.status !== "posted" ? `${receipt.number} is not posted yet.` : newLandedCostRefusal(all, receipt.id);
  if (refusal) {
    return (
      <EmptyState
        title={refusal}
        action={
          <Button asChild variant="outline">
            <Link href={back.href}>Back to landed cost</Link>
          </Button>
        }
      />
    );
  }
  return <Editor receipt={receipt} po={po} materials={materials.data?.items ?? []} all={all} />;
}

const NoAccess = () => (
  <EmptyState
    title="You can view this but not change it."
    description="Only finance or the founder can write or post a landed cost."
    action={
      <Button asChild variant="outline">
        <Link href={back.href}>Back to landed cost</Link>
      </Button>
    }
  />
);

/** A landed cost: a draft can be edited and posted here; a posted one is read-only with its journals. */
export function LandedCostView({ id }: { id: string }) {
  const lc = landedCostHooks.useOne(id);
  const receipts = receiptHooks.useList(ALL_ROWS);
  const pos = poHooks.useList(ALL_ROWS);
  const materials = materialHooks.useList(ALL);
  const lcs = landedCostHooks.useList(ALL);
  if ([lc, receipts, pos, materials, lcs].some((q) => q.isPending)) return <Skeleton className="h-64 w-full" aria-busy />;
  const rec = lc.data;
  const receipt = rec && receipts.data?.items.find((r) => r.id === rec.receiptId);
  const po = receipt && pos.data?.items.find((p) => p.id === receipt.poId);
  if (!rec || !receipt || !po) {
    return (
      <EmptyState
        title="We could not find that landed cost."
        action={
          <Button asChild variant="outline">
            <Link href={back.href}>Back to landed cost</Link>
          </Button>
        }
      />
    );
  }
  return <Editor key={`${rec.id}-${rec.status}-${rec.updatedAt}`} receipt={receipt} po={po} materials={materials.data?.items ?? []} all={lcs.data?.items ?? []} existing={rec} />;
}

function Editor({ receipt, po, materials, all, existing }: { receipt: Receipt; po: PurchaseOrder; materials: Material[]; all: LandedCost[]; existing?: LandedCost }) {
  const router = useRouter();
  const qc = useQueryClient();
  const { user } = useSession();
  const m = useMasters();
  const styles = stylesHooks.useList(ALL).data?.items ?? [];
  const journals = journalHooks.useList(ALL).data?.items ?? [];
  const create = landedCostHooks.useCreate();
  const update = landedCostHooks.useUpdate();

  const readOnly = !can(user, "money.post") || (existing ? !!editRefusal(existing) : false);
  const [rows, setRows] = useState<Row[]>(() =>
    existing ? existing.charges.map((c) => ({ kind: c.kind, amount: String(fromMinor(c.amount, c.currency)), currency: c.currency, payerCompanyId: c.payerCompanyId })) : [rowOf("freight", po), rowOf("duty", po)],
  );
  const [kg, setKg] = useState<Record<string, string>>(() =>
    Object.fromEntries(receipt.lines.map((l) => [l.poLineId, existing?.lineWeights[l.poLineId] !== undefined ? String(existing.lineWeights[l.poLineId]) : ""])),
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const charges = rows.map(toCharge).filter((c): c is LandedCharge => c !== undefined);
  const weights = Object.fromEntries(Object.entries(kg).filter(([, v]) => v.trim() !== "" && Number.isFinite(Number(v))).map(([k, v]) => [k, Number(v)]));
  const alloc = allocation(receipt, po, materials, charges, weights);
  const chargeProblem = charges.map((c) => LandedChargeSchema.safeParse(c)).flatMap((r) => (r.success ? [] : r.error.issues.map((i) => i.message)))[0];
  const dirty = !existing || JSON.stringify({ c: charges, w: weights }) !== JSON.stringify({ c: existing.charges, w: existing.lineWeights });
  const currencies = [...new Set([po.currency, "INR", ...m.fx.flatMap((f) => [f.from, f.to])])].sort();
  const companies = m.companies;
  const lineLabel = (id: string) => m.materialLabel(receipt.lines.find((l) => l.poLineId === id)?.materialId);
  const inputs = useQuery({ queryKey: ["money-landed-costs", "inputs"], queryFn: loadValuationInputs }).data;
  // Before posting: what part of these charges is for pieces already gone, as posting today would split it.
  const gone =
    inputs && existing?.status !== "posted" && alloc.ok && charges.length > 0 && !chargeProblem
      ? goneCosts(inputs, { ...existing, id: existing?.id ?? "new", receiptId: receipt.id, charges, lineWeights: weights } as LandedCost, localToday())
      : [];

  const save = async (): Promise<LandedCost | undefined> => {
    setError("");
    if (chargeProblem) return void setError(chargeProblem);
    if (charges.length === 0) return void setError("Add at least one charge.");
    const ctx = { user, at: new Date().toISOString() };
    if (existing) {
      const refusal = editRefusal(existing);
      if (refusal) return void setError(refusal);
      return update.mutateAsync({ id: existing.id, patch: { charges, lineWeights: weights, history: [...existing.history, historyEntry(ctx, `${user.name} edited the landed cost.`)] } });
    }
    const refusal = newLandedCostRefusal(all, receipt.id);
    if (refusal) return void setError(refusal);
    return create.mutateAsync({
      number: nextNumber("LC", all.map((x) => x.number)),
      receiptId: receipt.id,
      charges,
      lineWeights: weights,
      status: "draft",
      history: [historyEntry(ctx, `${user.name} started the landed cost.`)],
    });
  };

  const onSave = async () => {
    setBusy(true);
    try {
      const row = await save();
      if (row) {
        toast(`${row.number} is saved as a draft.`);
        if (!existing) router.push(recordHref("landed-costs", row.id));
      }
    } finally {
      setBusy(false);
    }
  };

  const onPost = async () => {
    if (!existing) return;
    setBusy(true);
    setError("");
    try {
      const res = await postLandedCostNow(existing.id, { user, at: new Date().toISOString() });
      if (!res.ok) return void setError(res.error);
      await qc.invalidateQueries();
      toast(`${existing.number} is posted to ${res.journals.length === 1 ? "the book" : "both books"}.`);
    } finally {
      setBusy(false);
    }
  };

  const mine = existing ? journalsOf(existing, journals) : [];
  const set = (i: number, patch: Partial<Row>) => setRows(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)));

  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <PageHeader
        eyebrow="Money"
        title={existing ? existing.number : "New landed cost"}
        subtitle={`For ${receipt.number} · ${po.number} · ${m.supplierName(po.supplierId)}`}
        back={back}
        actions={existing ? <StatusPill tone={existing.status === "posted" ? "green" : "blue"}>{existing.status === "posted" ? "Posted" : "Draft"}</StatusPill> : undefined}
      />
      {!can(user, "money.post") && <p className="text-sm text-muted-foreground">You can view this but not change it. Only finance or the founder can write or post a landed cost.</p>}

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Charges</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {rows.map((r, i) => (
            <div key={i} className="flex flex-wrap items-end gap-3">
              <Field label="Kind" htmlFor={`lc-kind-${i}`}>
                <Select disabled={readOnly} value={r.kind} onValueChange={(v) => set(i, { kind: v as ChargeKind, currency: defaultCurrency(v as ChargeKind, po), payerCompanyId: defaultPayer(v as ChargeKind, po) })}>
                  <SelectTrigger id={`lc-kind-${i}`} className="w-40">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CHARGE_KINDS.map((k) => (
                      <SelectItem key={k} value={k}>
                        {KIND_LABELS[k]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Amount" htmlFor={`lc-amount-${i}`}>
                <Input id={`lc-amount-${i}`} aria-label={`Amount ${i + 1}`} inputMode="decimal" className="w-32" disabled={readOnly} value={r.amount} onChange={(e) => set(i, { amount: e.target.value })} />
              </Field>
              <Field label="Currency" htmlFor={`lc-ccy-${i}`}>
                <Select disabled={readOnly} value={r.currency} onValueChange={(v) => set(i, { currency: v })}>
                  <SelectTrigger id={`lc-ccy-${i}`} className="w-24">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {currencies.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Paid by" htmlFor={`lc-payer-${i}`}>
                <Select disabled={readOnly} value={r.payerCompanyId} onValueChange={(v) => set(i, { payerCompanyId: v })}>
                  <SelectTrigger id={`lc-payer-${i}`} className="w-56">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {companies.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              {!readOnly && (
                <Button type="button" variant="outline" onClick={() => setRows(rows.filter((_, k) => k !== i))}>
                  Remove
                </Button>
              )}
            </div>
          ))}
          {!readOnly && (
            <div>
              <Button type="button" variant="outline" onClick={() => setRows([...rows, rowOf("freight", po)])}>
                Add a charge
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Weights</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <p className="text-sm text-muted-foreground">Freight and insurance are shared by weight; duty and other charges by value.</p>
          {receipt.lines.map((l) => (
            <Field key={l.poLineId} label={`${lineLabel(l.poLineId)} (kg)`} htmlFor={`lc-kg-${l.poLineId}`}>
              <Input id={`lc-kg-${l.poLineId}`} inputMode="decimal" className="w-32" disabled={readOnly} value={kg[l.poLineId] ?? ""} onChange={(e) => setKg({ ...kg, [l.poLineId]: e.target.value })} />
            </Field>
          ))}
        </CardContent>
      </Card>

      {chargeProblem && <p role="alert" className="rounded-md bg-highlight p-3 text-sm text-status-amber-foreground">{chargeProblem}</p>}
      {charges.length > 0 && !alloc.ok && <p role="alert" className="rounded-md bg-highlight p-3 text-sm text-status-amber-foreground">{alloc.error}</p>}
      {alloc.ok && charges.length > 0 && <AllocationTables a={alloc.patch} lineLabel={lineLabel} skuName={(id) => skuName(id, styles, m.material)} />}

      {gone.map((g) => (
        <p key={g.companyId} className="text-sm">
          {gone.length > 1 ? `${m.company(g.companyId)?.name ?? g.companyId}: ` : ""}
          {formatRate(fromMinor(g.amountMinor, g.currency), g.currency)} goes to cost of sales, because {g.gone} of the {g.total} received are gone.
        </p>
      ))}

      {existing?.status === "posted" && (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Journals</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {mine.length === 0 ? (
              <p className="text-sm text-muted-foreground">Journals pending: the posting runner will post them to the books.</p>
            ) : (
              <ul className="m-0 flex list-none flex-col gap-1 p-0 text-sm">
                {mine.map((j) => (
                  <li key={j.number}>
                    <Link href={recordHref("journals", j.number)} className="font-semibold text-primary-text underline">
                      {j.number}
                    </Link>{" "}
                    · {m.company(j.companyId)?.name ?? j.companyId} · {j.memo}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}

      {error && <p role="alert" className="rounded-md bg-highlight p-3 text-sm text-status-amber-foreground">{error}</p>}
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" disabled={busy} onClick={() => void onSave()}>
            Save as draft
          </Button>
          {existing && (
            <Button type="button" variant="outline" disabled={busy || dirty} onClick={() => void onPost()}>
              Post to the books
            </Button>
          )}
          {existing && dirty && <span className="text-sm text-muted-foreground">Save your changes before posting.</span>}
          <Button variant="outline" asChild>
            <Link href={back.href}>Cancel</Link>
          </Button>
        </div>
      )}
    </div>
  );
}

function skuName(id: string, styles: readonly Style[], material: (id: string) => Material | undefined): string {
  const s = skuLabel(id, styles);
  return s !== id ? s : (material(id)?.name ?? id);
}

type Flat = { label: string; [key: string]: string | number };

function AllocationTables({ a, lineLabel, skuName }: { a: LandedCostAllocation; lineLabel: (id: string) => string; skuName: (id: string) => string }) {
  const keys = [...new Map(a.lines.flatMap((l) => l.shares).map((s) => [`${s.kind}|${s.currency}`, s])).values()];
  const cell = (shares: { kind: string; currency: string; amount: number }[], k: { kind: string; currency: string }) => {
    const s = shares.find((x) => x.kind === k.kind && x.currency === k.currency);
    return s ? formatMoney(fromMinor(s.amount, s.currency), s.currency) : "—";
  };
  const columns = (title: string) => [
    { id: "label", header: title, accessorFn: (r: Flat) => r.label },
    ...keys.map((k) => ({ id: `${k.kind}|${k.currency}`, header: `${KIND_LABELS[k.kind]} (${k.currency})`, accessorFn: (r: Flat) => r[`${k.kind}|${k.currency}`] })),
  ];
  const lineRows: Flat[] = a.lines.map((l) => ({ label: lineLabel(l.lineId), ...Object.fromEntries(keys.map((k) => [`${k.kind}|${k.currency}`, cell(l.shares, k)])) }));
  const skuRows: Flat[] = a.lines.flatMap((l) => l.skus.map((s) => ({ label: skuName(s.skuId), ...Object.fromEntries(keys.map((k) => [`${k.kind}|${k.currency}`, cell(s.shares, k)])) })));
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Allocation by line</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <DataTable caption="Allocation by line" data={lineRows} columns={columns("Line")} emptyText="Nothing to allocate." />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Allocation by SKU</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <DataTable caption="Allocation by SKU" data={skuRows} columns={columns("SKU")} emptyText="Nothing to allocate." />
          {a.igst.length > 0 && (
            <p className="text-sm text-muted-foreground">
              Import IGST, kept out of cost: {a.igst.map((g) => `${formatMoney(fromMinor(g.amount, g.currency), g.currency)} paid by ${g.payerCompanyId}`).join("; ")}.
            </p>
          )}
        </CardContent>
      </Card>
    </>
  );
}
