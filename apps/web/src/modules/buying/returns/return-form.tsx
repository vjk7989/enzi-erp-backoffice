"use client";

import { localToday } from "@enzi/domain/dates";
import {
  ReturnNoteSchema,
  RETURN_TYPES,
  RETURN_TYPE_LABELS,
  canRaiseReturn,
  nextReturnNumber,
  prefillLines,
  raisedHistory,
  rejectedLines,
  rejectedStock,
  returnProblems,
  returnTotals,
  type ReturnLine,
  type ReturnNote,
  type ReturnType,
} from "@enzi/domain/procurement/return-note";
import {
  Button,
  Card,
  CardContent,
  EmptyState,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Textarea,
  formatINR,
  formatMoney,
  formatQty,
  toast,
} from "@enzi/ui";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";
import { ALL_ROWS as PO_ROWS, poHooks } from "../purchase-orders/data";
import type { PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import { materialLabel } from "../purchase-orders/format";
import { useMasters } from "../masters";
import { receiptHooks } from "../receipts/data";
import type { Receipt } from "@enzi/domain/procurement/receipt";
import { ALL_ROWS, returnHooks, returnRepo } from "./data";
import { ALL as ALL_TYPES, defectTypeHooks } from "../../making/defects/data";
import { ledgerRepo, useMovements } from "../../stock/ledger/data";
import type { DefectType } from "@enzi/domain/production/defect-type";
import type { Movement } from "@enzi/domain/stock/ledger";
import { recordHref } from "@/src/shell/links";

const InputSchema = ReturnNoteSchema.omit({ id: true, createdAt: true, updatedAt: true });
const back = { label: "Buying · Returns and notes", href: "/buying/returns" };

/**
 * `?po=<id>&kind=short` (credit note request for the shortfall) or `?receipt=<id>` (goods return; with `&kind=rejected`, of the
 * rejected goods still here); with neither, pick an order.
 */
export function ReturnForm() {
  const params = useSearchParams();
  const { user } = useSession();
  const { data: pos, isLoading: poLoading } = poHooks.useList(PO_ROWS);
  const { data: receipts, isLoading: rcLoading } = receiptHooks.useList(PO_ROWS);
  const [chosen, setChosen] = useState("");

  if (!canRaiseReturn(user)) {
    return (
      <EmptyState
        title="You can view this but not change it."
        description="Only sourcing, finance, the warehouse or the founder can raise a return or note."
        action={
          <Button asChild variant="outline">
            <Link href={back.href}>Back to returns and notes</Link>
          </Button>
        }
      />
    );
  }
  if (poLoading || rcLoading) return <Skeleton className="h-64 w-full" aria-busy />;

  const receiptId = params.get("receipt") ?? "";
  const receipt = receiptId ? receipts?.items.find((r) => r.id === receiptId) : undefined;
  const poId = receipt?.poId ?? params.get("po") ?? chosen;
  const po = pos?.items.find((p) => p.id === poId);
  const withGoods = (pos?.items ?? []).filter((p) => p.lines.some((l) => l.receivedQty > 0));

  if ((receiptId && !receipt) || (poId && !po)) {
    return (
      <EmptyState
        title={receiptId && !receipt ? "We can't find that receipt." : "We can't find that purchase order."}
        action={
          <Button asChild variant="outline">
            <Link href={back.href}>Back to returns and notes</Link>
          </Button>
        }
      />
    );
  }
  if (!po) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader eyebrow="Buying" title="Which order is this about?" back={back} />
        <Card>
          <CardContent className="max-w-md">
            <Field label="Purchase order" htmlFor="rn-po">
              <Select value={chosen} onValueChange={setChosen}>
                <SelectTrigger id="rn-po">
                  <SelectValue placeholder="Choose an order that has had goods in" />
                </SelectTrigger>
                <SelectContent>
                  {withGoods.map((p) => (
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
  const initial: ReturnType = receipt ? "goods-return" : "credit-note-request";
  return <FormBody key={`${po.id}-${receipt?.id ?? ""}`} po={po} receipt={receipt} initialType={initial} />;
}

/** Waits for the existing notes (and the stock and names), so the starting quantities already take them into account. */
function FormBody(props: { po: PurchaseOrder; receipt?: Receipt; initialType: ReturnType }) {
  const { data: existing, isLoading } = returnHooks.useList(ALL_ROWS);
  const { data: movements, isLoading: loadingMoves } = useMovements();
  const { data: types, isLoading: loadingTypes } = defectTypeHooks.useList(ALL_TYPES);
  const { loading } = useMasters();
  if (isLoading || loadingMoves || loadingTypes || loading) return <Skeleton className="h-64 w-full" aria-busy />;
  return <FormFields {...props} others={existing?.items ?? []} movements={movements ?? []} types={types?.items ?? []} />;
}

function FormFields({ po, receipt, initialType, others, movements, types }: { po: PurchaseOrder; receipt?: Receipt; initialType: ReturnType; others: ReturnNote[]; movements: Movement[]; types: DefectType[] }) {
  const router = useRouter();
  const params = useSearchParams();
  const { user } = useSession();
  const m = useMasters();
  const create = returnHooks.useCreate();
  const describe = (id: string) => materialLabel(m.material(id));
  const fromRejects = receipt && params.get("kind") === "rejected" ? receipt : undefined;
  const rejected = fromRejects ? rejectedLines(fromRejects, movements, m.materials, others) : [];
  const startingLines = (t: ReturnType) => {
    const all = prefillLines(t, po, receipt, others, describe);
    if (t !== "goods-return" || !fromRejects) return all;
    return all.flatMap((l) => {
      const r = rejected.find((x) => x.poLineId === l.poLineId);
      return r ? [{ ...l, qty: Math.min(l.qty, r.qty) }] : [];
    });
  };
  const defects = fromRejects
    ? [...new Set(rejectedStock({ type: "receipt", id: fromRejects.id }, movements, others).flatMap((r) => r.defectTypeIds))].flatMap((id) => types.find((t) => t.id === id)?.name ?? [])
    : [];

  const [type, setType] = useState<ReturnType>(initialType);
  const [qtys, setQtys] = useState<Record<string, string>>(() =>
    Object.fromEntries(startingLines(initialType).map((l) => [l.poLineId!, String(l.qty)])),
  );
  // null until the user types, so the suggestion follows the type and quantities until then.
  const [typed, setTyped] = useState<string | null>(null);
  const [invoiceId, setInvoiceId] = useState(params.get("invoice") ?? "");
  const [problems, setProblems] = useState<string[]>([]);
  const [reasonError, setReasonError] = useState("");
  const [saving, setSaving] = useState(false);

  const base = startingLines(type);
  const lines: ReturnLine[] = base
    .map((l) => ({ ...l, qty: Number(qtys[l.poLineId!] ?? l.qty) }))
    .filter((l) => Number.isFinite(l.qty) && l.qty > 0);
  const suggested =
    type === "goods-return"
      ? fromRejects
        ? defects.join(", ")
        : receipt
        ? `Returning goods received on ${receipt.number}.`
        : ""
      : params.get("kind") === "short"
        ? lines.map((l) => `${l.qty} ${l.uom} of ${l.description} did not arrive on ${po.number}.`).join(" ")
        : "";
  const reason = typed ?? suggested;
  const totals = returnTotals({ lines, fxRate: po.fxRate });
  const supplier = m.supplier(po.supplierId);

  const changeType = (t: ReturnType) => {
    setType(t);
    setQtys(Object.fromEntries(startingLines(t).map((l) => [l.poLineId!, String(l.qty)])));
    setProblems([]);
  };

  const submit = async () => {
    setReasonError("");
    const now = new Date().toISOString();
    const number = nextReturnNumber(type, others.map((o) => o.number));
    const draft = {
      number,
      type,
      supplierId: po.supplierId,
      poId: po.id,
      receiptId: receipt?.id,
      invoiceId: invoiceId.trim() || undefined,
      lines,
      reason: reason.trim(),
      currency: po.currency,
      fxRate: po.fxRate,
      status: "raised" as const,
      raisedOn: localToday(),
      history: [raisedHistory({ user, at: now }, { type, number })],
    };
    const parsed = InputSchema.safeParse(draft);
    if (!parsed.success) {
      const msgs = parsed.error.issues.map((i) => ({ field: String(i.path[0]), message: i.message }));
      setReasonError(msgs.find((x) => x.field === "reason")?.message ?? "");
      setProblems(msgs.filter((x) => x.field !== "reason").map((x) => x.message));
      return;
    }
    const issues = returnProblems({ id: "", type, lines }, po, receipt, others);
    if (issues.length) {
      setProblems(issues);
      return;
    }
    setProblems([]);
    setSaving(true);
    try {
      if (fromRejects && type === "goods-return") {
        // R9: only rejected pieces, judged on the stock and notes as they are now.
        const [ledger, notes] = await Promise.all([ledgerRepo.list({ pageSize: Number.MAX_SAFE_INTEGER }), returnRepo.list(ALL_ROWS)]);
        const limits = rejectedLines(fromRejects, ledger.items, m.materials, notes.items);
        const over = lines.flatMap((l) => {
          const max = limits.find((x) => x.poLineId === l.poLineId)?.qty ?? 0;
          return l.qty > max ? [`${l.description}: at most ${max} ${l.uom} rejected can be returned, not ${l.qty}.`] : [];
        });
        if (over.length) {
          setProblems(over);
          return;
        }
      }
      const row = await create.mutateAsync(parsed.data);
      toast(`${row.number} is raised.`);
      router.push(recordHref("returns", row.id));
    } finally {
      setSaving(false);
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
      <PageHeader
        eyebrow="Buying"
        title={`New ${RETURN_TYPE_LABELS[type].toLowerCase()} for ${po.number}`}
        subtitle={`${supplier?.name ?? "The supplier"} · ${po.purpose || "No purpose noted"}`}
        back={back}
      />
      <Field label="What are you raising?" htmlFor="rn-type">
        <Select value={type} onValueChange={(v) => changeType(v as ReturnType)}>
          <SelectTrigger id="rn-type" className="w-64">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {RETURN_TYPES.map((t) => (
              <SelectItem key={t} value={t}>
                {RETURN_TYPE_LABELS[t]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>

      {base.length === 0 ? (
        <EmptyState
          title={type === "goods-return" ? "No goods are left to send back on this order." : "Nothing is short on this order, or it is already covered."}
          description="Pick another type, or check the order."
        />
      ) : (
        <Card>
          <CardContent className="flex flex-col gap-4 pt-4">
            {base.map((l) => (
              <div key={l.poLineId} className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <p className="text-sm font-medium">{l.description}</p>
                  <p className="text-xs text-muted-foreground">
                    Up to {formatQty(l.qty, l.uom)} · {formatMoney(l.rate, po.currency)} a {l.uom} plus {l.taxPct}% tax
                  </p>
                </div>
                <Field label={`Quantity in ${l.uom}`} htmlFor={`rn-q-${l.poLineId}`}>
                  <Input
                    id={`rn-q-${l.poLineId}`}
                    aria-label={`Quantity for ${l.description}`}
                    inputMode="decimal"
                    className="w-32"
                    value={qtys[l.poLineId!] ?? ""}
                    onChange={(e) => setQtys({ ...qtys, [l.poLineId!]: e.target.value })}
                  />
                </Field>
              </div>
            ))}
            <p data-numeric className="border-t border-border pt-3 text-right font-mono text-sm font-semibold">
              {formatMoney(totals.total, po.currency)}
              {po.currency !== "INR" && <span className="text-muted-foreground"> · {formatINR(totals.totalInr)}</span>}
            </p>
          </CardContent>
        </Card>
      )}

      {problems.length > 0 && (
        <ul role="alert" className="m-0 list-none rounded-md bg-highlight p-3 text-sm text-status-amber-foreground">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}

      <Field label="Why is this being raised?" htmlFor="rn-reason" error={reasonError}>
        <Textarea id="rn-reason" value={reason} onChange={(e) => setTyped(e.target.value)} />
      </Field>
      <Field label="Supplier invoice number" htmlFor="rn-inv" hint="Optional.">
        <Input id="rn-inv" value={invoiceId} onChange={(e) => setInvoiceId(e.target.value)} className="max-w-xs" />
      </Field>
      <div className="flex gap-2">
        <Button type="submit" disabled={base.length === 0 || saving}>
          Raise {RETURN_TYPE_LABELS[type].toLowerCase()}
        </Button>
        <Button variant="outline" asChild>
          <Link href={back.href}>Cancel</Link>
        </Button>
      </div>
    </form>
  );
}
