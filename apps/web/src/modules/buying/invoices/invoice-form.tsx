"use client";

import { localToday } from "@enzi/domain/dates";
import {
  canMatchInvoice,
  duplicateRefProblem,
  invoicedByLine,
  matchInvoice,
  runMatch,
  toleranceFigures,
  SupplierInvoiceSchema,
  type SupplierInvoice,
} from "@enzi/domain/procurement/supplier-invoice";
import { msmeDueProblem, msmePayBy, termDays } from "@enzi/domain/procurement/supplier-kyc";
import { nextNumber } from "@enzi/domain";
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
  formatDate,
  formatMoney,
  formatQty,
  toast,
} from "@enzi/ui";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";
import { useMasters } from "../masters";
import { ALL_ROWS, poHooks } from "../purchase-orders/data";
import { addDays } from "../purchase-orders/prefill";
import type { Receipt } from "@enzi/domain/procurement/receipt";
import type { PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import { receiptHooks } from "../receipts/data";
import { invoiceHooks, useCreateInvoice } from "./data";
import { recordHref } from "@/src/shell/links";
import { toastFailure } from "@/src/shell/toast-failure";

const InputSchema = SupplierInvoiceSchema.omit({ id: true, createdAt: true, updatedAt: true });
const num = (s: string) => (s.trim() === "" ? NaN : Number(s));

/** An order can be billed once something has arrived on it. */
const billable = (po: Pick<PurchaseOrder, "lines" | "status">) =>
  !["draft", "cancelled"].includes(po.status) && po.lines.some((l) => l.receivedQty > 0);

export function InvoiceForm() {
  const params = useSearchParams();
  const { user } = useSession();
  const { data, isLoading } = poHooks.useList(ALL_ROWS);
  const saved = invoiceHooks.useList({ pageSize: 10_000 });
  const receipts = receiptHooks.useList(ALL_ROWS);
  const m = useMasters();
  const [chosen, setChosen] = useState("");
  const back = { label: "Buying · Supplier invoices", href: "/buying/invoices" };

  if (!canMatchInvoice(user)) {
    return (
      <EmptyState
        title="You can view this but not change it."
        description="Only sourcing, finance or the founder can record an invoice."
        action={
          <Button asChild variant="outline">
            <Link href={back.href}>Back to supplier invoices</Link>
          </Button>
        }
      />
    );
  }
  if (isLoading || saved.isPending || receipts.isPending || m.loading) return <Skeleton className="h-64 w-full" aria-busy />;
  const all = data?.items ?? [];
  const poId = params.get("po") ?? chosen;
  const po = all.find((p) => p.id === poId);

  if (poId && (!po || !billable(po))) {
    return (
      <EmptyState
        title={
          po
            ? po.status === "cancelled"
              ? `${po.number}: This order was cancelled.`
              : `${po.number} has nothing received yet, so there is nothing to match an invoice against.`
            : "We can't find that purchase order."
        }
        action={
          <Button asChild variant="outline">
            <Link href={back.href}>Back to supplier invoices</Link>
          </Button>
        }
      />
    );
  }
  if (!po) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader eyebrow="Buying" title="Which order is the invoice for?" back={back} />
        <Card>
          <CardContent className="max-w-md">
            <Field label="Purchase order" htmlFor="iv-po">
              <Select value={chosen} onValueChange={setChosen}>
                <SelectTrigger id="iv-po">
                  <SelectValue placeholder="Choose an order that has had a delivery" />
                </SelectTrigger>
                <SelectContent>
                  {all.filter(billable).map((p) => (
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
  return <Body key={po.id} po={po} existing={saved.data?.items ?? []} receipts={receipts.data?.items ?? []} />;
}

function Body({ po, existing, receipts }: { po: PurchaseOrder; existing: SupplierInvoice[]; receipts: Receipt[] }) {
  const router = useRouter();
  const { user } = useSession();
  const m = useMasters();
  const create = useCreateInvoice();
  const update = invoiceHooks.useUpdate();
  const mine = (existing).filter((i) => i.poId === po.id);
  const billed = invoicedByLine(mine);

  const [supplierRef, setSupplierRef] = useState("");
  const [invoiceDate, setInvoiceDate] = useState(localToday());
  // MSME pay-by day: counted from the latest posted receipt of this order, or the invoice date when none.
  const supplier = m.supplier(po.supplierId);
  const arrived = receipts.filter((r) => r.poId === po.id && r.status === "posted").map((r) => r.receivedOn).sort().at(-1);
  const pay = supplier ? msmePayBy(supplier, po.paymentTerms, arrived ?? invoiceDate) : null;
  const termsDue = addDays(localToday(), termDays(po.paymentTerms) ?? 30);
  const [dueDate, setDueDate] = useState(pay && pay.payBy < termsDue ? pay.payBy : termsDue);
  const open = po.lines.filter((l) => l.receivedQty > 0);
  const [rows, setRows] = useState(() =>
    open.map((l) => ({ poLineId: l.id, qty: String(Math.max(0, Math.round((l.receivedQty - (billed[l.id] ?? 0)) * 100) / 100)), rate: String(l.rate) })),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const setRow = (i: number, patch: Partial<(typeof rows)[number]>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const draftLines = rows.map((r) => {
    const pl = po.lines.find((l) => l.id === r.poLineId)!;
    return { poLineId: pl.id, materialId: pl.materialId, uom: pl.uom, qty: num(r.qty), rate: num(r.rate) };
  });
  const preview = matchInvoice(po, { id: "new", lines: draftLines.map((l) => ({ ...l, qty: l.qty || 0, rate: l.rate || 0 })) }, mine);

  const submit = async (andMatch: boolean) => {
    const now = new Date().toISOString();
    const number = nextNumber("INV", (existing).map((i) => i.number));
    const lines = draftLines.filter((l) => !(l.qty === 0));
    const parsed = InputSchema.safeParse({
      number,
      supplierRef,
      poId: po.id,
      supplierId: po.supplierId,
      invoiceDate,
      dueDate,
      status: "draft",
      lines,
      history: [{ at: now, by: user.name, text: `${user.name} recorded the supplier's invoice ${supplierRef.trim()}.` }],
    });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[issue.path.join(".")] ??= issue.code === "invalid_type" ? "Fill this in." : issue.message;
      setErrors(next);
      toast("A few fields need another look before this can be saved.");
      return;
    }
    const duplicate = duplicateRefProblem(po.supplierId, supplierRef, existing);
    if (duplicate) {
      setErrors({ supplierRef: duplicate });
      toast("That invoice number is already recorded for this supplier.");
      return;
    }
    const tooLate = supplier ? msmeDueProblem(dueDate, supplier, pay, formatDate) : null;
    if (tooLate) {
      setErrors({ dueDate: tooLate });
      toast("The due date is later than the law allows for this supplier.");
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      const created = await create.mutateAsync(parsed.data);
      if (andMatch) {
        const siblings: SupplierInvoice[] = [...mine, created];
        const found = matchInvoice(po, created, siblings);
        const r = runMatch(created, found, { user, at: now }, { currency: po.currency });
        if (r.ok) await update.mutateAsync({ id: created.id, patch: r.patch });
        toast(
          r.ok && r.patch.status === "matched"
            ? found.status === "matched"
              ? `${supplierRef.trim()} agrees with the order and the delivery.`
              : `${supplierRef.trim()} is within the invoice tolerance (${toleranceFigures(found, po.currency).diff} of ${toleranceFigures(found, po.currency).band}).`
            : `${supplierRef.trim()} differs from the order or the delivery.`,
        );
      } else {
        toast(`${supplierRef.trim()} is saved as a draft.`);
      }
      router.push(recordHref("invoices", created.id));
    } catch (e) {
      toastFailure(e);
    } finally {
      setSaving(false);
    }
  };

  const e = (k: string) => errors[k];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={po.number}
        title={`Record the invoice from ${m.supplierName(po.supplierId)}`}
        subtitle="Quantities start at what arrived and has not been billed yet. Change them to what the invoice says."
        back={{ label: "Buying · Supplier invoices", href: "/buying/invoices" }}
      />
      {Object.keys(errors).length > 0 ? <FieldError>Some fields need another look. They are marked below.</FieldError> : null}
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="flex flex-col gap-6">
          <Card>
            <CardContent className="grid gap-4 md:grid-cols-3">
              <Field label="Number on their invoice" htmlFor="iv-ref" error={e("supplierRef")}>
                <Input id="iv-ref" value={supplierRef} onChange={(ev) => setSupplierRef(ev.target.value)} />
              </Field>
              <Field label="Invoice date" htmlFor="iv-date" error={e("invoiceDate")}>
                <Input id="iv-date" type="date" value={invoiceDate} onChange={(ev) => setInvoiceDate(ev.target.value)} />
              </Field>
              <Field label="Due date" htmlFor="iv-due" error={e("dueDate")} hint={pay ? `Terms: ${po.paymentTerms}. MSME: pay by ${formatDate(pay.payBy)} at the latest.` : po.paymentTerms ? `Terms: ${po.paymentTerms}.` : undefined}>
                <Input id="iv-due" type="date" value={dueDate} onChange={(ev) => setDueDate(ev.target.value)} />
              </Field>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="flex flex-col gap-4">
              {e("lines") ? <FieldError>{e("lines")}</FieldError> : null}
              {open.map((l, i) => (
                <div key={l.id} className="grid gap-2 md:grid-cols-[2fr_1fr_1fr] md:items-start">
                  <div className="flex flex-col">
                    <span className="font-semibold">{m.materialLabel(l.materialId)}</span>
                    <span className="text-xs text-muted-foreground">
                      Ordered {formatQty(l.qty, l.uom)} at {formatMoney(l.rate, po.currency)} · received {formatQty(l.receivedQty, l.uom)} · already billed {formatQty(billed[l.id] ?? 0, l.uom)}
                    </span>
                  </div>
                  <Field label={`Quantity billed, line ${i + 1}`} htmlFor={`iv-qty-${i}`} error={e(`lines.${i}.qty`)}>
                    <Input id={`iv-qty-${i}`} inputMode="decimal" value={rows[i].qty} onChange={(ev) => setRow(i, { qty: ev.target.value })} />
                  </Field>
                  <Field label={`Rate billed, line ${i + 1}`} htmlFor={`iv-rate-${i}`} error={e(`lines.${i}.rate`)}>
                    <Input id={`iv-rate-${i}`} inputMode="decimal" value={rows[i].rate} onChange={(ev) => setRow(i, { rate: ev.target.value })} />
                  </Field>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
        <aside className="flex flex-col gap-4 self-start">
          <Card>
            <CardContent className="flex flex-col gap-2">
              <p className="font-display text-base font-semibold">
                {preview.status === "matched" ? "This agrees with the order and the delivery." : `This is ${formatMoney(Math.abs(preview.difference), po.currency)} ${preview.difference > 0 ? "more" : "less"} than we owe.`}
              </p>
              <FieldHint>The check runs as you type. Matching it records the result.</FieldHint>
            </CardContent>
          </Card>
          <div className="flex flex-col gap-2">
            <Button loading={saving} onClick={() => void submit(true)}>
              Match it to the order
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
