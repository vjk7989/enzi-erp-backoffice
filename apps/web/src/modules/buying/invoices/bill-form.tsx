"use client";

import { localToday } from "@enzi/domain/dates";
import { poTotals, type PoLine } from "@enzi/domain/procurement/purchase-order";
import { billWithoutPo } from "@enzi/domain/procurement/service-bill";
import { canMatchInvoice } from "@enzi/domain/procurement/supplier-invoice";
import { msmePayBy, termDays } from "@enzi/domain/procurement/supplier-kyc";
import type { Supplier } from "@enzi/domain";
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
  formatINR,
  formatMoney,
  toast,
} from "@enzi/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";
import { recordHref } from "@/src/shell/links";
import { approvalRuleRepo } from "../../approvals/data";
import { useMasters } from "../masters";
import { ALL_ROWS, poHooks, poRepo } from "../purchase-orders/data";
import { addDays } from "../purchase-orders/prefill";
import { invoiceRepo, useCreateInvoice } from "./data";

const num = (s: string) => (s.trim() === "" ? NaN : Number(s));
const defaultTax = (s: Supplier | undefined) => (s && s.currency !== "INR" ? "0" : "18");
const blankLine = (tax: string) => ({ materialId: "", qty: "1", rate: "", taxPct: tax });
const headOffice = (companyId: string) => (companyId === "co-sg" ? "loc-sg" : "loc-hq");

/** The due date the terms give, capped by the MSME pay-by day counted from the bill date. */
function dueFor(s: Supplier | undefined, billDate: string): string {
  if (!s) return addDays(billDate, 30);
  const terms = addDays(billDate, termDays(s.paymentTerms) ?? 30);
  const pay = msmePayBy(s, s.paymentTerms, billDate);
  return pay && pay.payBy < terms ? pay.payBy : terms;
}

export function BillForm() {
  const router = useRouter();
  const { user } = useSession();
  const m = useMasters();
  const createPo = poHooks.useCreate();
  const createInvoice = useCreateInvoice();
  const back = { label: "Buying · Supplier invoices", href: "/buying/invoices" };
  const today = localToday();

  const [companyId, setCompanyId] = useState("co-in");
  const [supplierId, setSupplierId] = useState("");
  const [ref, setRef] = useState("");
  const [billDate, setBillDate] = useState(today);
  const [dueDate, setDueDate] = useState(dueFor(undefined, today));
  const [placeId, setPlaceId] = useState(headOffice("co-in"));
  const [lines, setLines] = useState([blankLine("18")]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);

  if (!canMatchInvoice(user)) {
    return (
      <EmptyState
        title="You can view this but not change it."
        description="Only sourcing, finance or the founder can record a bill."
        action={
          <Button asChild variant="outline">
            <Link href={back.href}>Back to supplier invoices</Link>
          </Button>
        }
      />
    );
  }
  if (m.loading) return <Skeleton className="h-64 w-full" aria-busy />;

  const supplier = m.supplier(supplierId);
  const currency = supplier?.currency ?? "INR";
  const services = m.materials.filter((x) => x.kind === "service");
  const setLine = (i: number, patch: Partial<(typeof lines)[number]>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  // The same totals the saved record carries (GST rounded to the paisa per line), so the screen and the record agree.
  const totals = poTotals({
    lines: lines.map((l) => ({ qty: num(l.qty) || 0, rate: num(l.rate) || 0, taxPct: num(l.taxPct) || 0 }) as PoLine),
    charges: { freight: 0, insurance: 0, duty: 0, other: 0 },
    fxRate: m.fxToInr(currency),
  });
  const pay = supplier ? msmePayBy(supplier, supplier.paymentTerms, billDate) : null;

  const chooseSupplier = (id: string) => {
    const s = m.supplier(id);
    setSupplierId(id);
    setDueDate(dueFor(s, billDate));
    setLines((ls) => ls.map((l) => ({ ...l, taxPct: defaultTax(s) })));
    setError(null);
  };
  const chooseCompany = (id: string) => {
    setCompanyId(id);
    setPlaceId(headOffice(id));
  };

  const submit = async () => {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    try {
      if (!supplier) {
        setError("Choose a supplier");
        return;
      }
      const [{ items: pos }, { items: invoices }, { items: rules }] = await Promise.all([poRepo.list({ pageSize: 10_000 }), invoiceRepo.list({ pageSize: 10_000 }), approvalRuleRepo.list(ALL_ROWS)]);
      const built = billWithoutPo(
        { companyId, supplier, supplierRef: ref, billDate, dueDate, deliverToId: placeId, lines: lines.map((l) => ({ materialId: l.materialId, qty: num(l.qty), rate: num(l.rate), taxPct: num(l.taxPct) })) },
        { user, at: new Date().toISOString() },
        { rules, materialOf: m.material, existingInvoices: invoices, poNumbers: pos.map((p) => p.number), invoiceNumbers: invoices.map((i) => i.number), rates: m.fx, today, fmt: formatDate },
      );
      if (!built.ok) {
        setError(built.error);
        return;
      }
      setError(null);
      const po = await createPo.mutateAsync(built.po);
      const invoice = await createInvoice.mutateAsync({ ...built.invoice, poId: po.id });
      toast(`Bill ${invoice.number} recorded. Its service record is ${po.number}.`);
      router.push(recordHref("invoices", invoice.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : "That did not save. Try again.");
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Buying" title="Bill without a PO" subtitle="For a one-off service bill. Bigger work needs a service order first." back={back} />
      {error ? <FieldError>{error}</FieldError> : null}
      <Card>
        <CardContent className="grid gap-4 md:grid-cols-3">
          <Field label="Buying company" htmlFor="bill-company">
            <Select value={companyId} onValueChange={chooseCompany}>
              <SelectTrigger id="bill-company">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {m.companies.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Supplier" htmlFor="bill-supplier">
            <Select value={supplierId} onValueChange={chooseSupplier}>
              <SelectTrigger id="bill-supplier">
                <SelectValue placeholder="Choose a supplier" />
              </SelectTrigger>
              <SelectContent>
                {m.suppliers.filter((s) => s.status === "active").map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Number on their bill" htmlFor="bill-ref">
            <Input id="bill-ref" value={ref} onChange={(e) => setRef(e.target.value)} />
          </Field>
          <Field label="Bill date" htmlFor="bill-date">
            <Input id="bill-date" type="date" value={billDate} onChange={(e) => setBillDate(e.target.value)} />
          </Field>
          <Field label="Due date" htmlFor="bill-due" hint={pay && supplier ? `Terms: ${supplier.paymentTerms}. MSME: pay by ${formatDate(pay.payBy)} at the latest.` : supplier ? `Terms: ${supplier.paymentTerms}.` : undefined}>
            <Input id="bill-due" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </Field>
          <Field label="Where the work was done" htmlFor="bill-place">
            <Select value={placeId} onValueChange={setPlaceId}>
              <SelectTrigger id="bill-place">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {m.locations.filter((l) => l.status !== "inactive").map((l) => (
                  <SelectItem key={l.id} value={l.id}>
                    {l.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="flex flex-col gap-4">
          {lines.map((l, i) => (
            <div key={i} className="grid gap-2 md:grid-cols-[2fr_1fr_1fr_1fr_auto] md:items-end">
              <Field label="Service" htmlFor={`bill-service-${i}`}>
                <Select value={l.materialId} onValueChange={(v) => setLine(i, { materialId: v })}>
                  <SelectTrigger id={`bill-service-${i}`}>
                    <SelectValue placeholder="Choose a service" />
                  </SelectTrigger>
                  <SelectContent>
                    {services.map((x) => (
                      <SelectItem key={x.id} value={x.id}>
                        {x.code} · {x.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Quantity" htmlFor={`bill-qty-${i}`}>
                <Input id={`bill-qty-${i}`} inputMode="decimal" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} />
              </Field>
              <Field label="Rate" htmlFor={`bill-rate-${i}`}>
                <Input id={`bill-rate-${i}`} inputMode="decimal" value={l.rate} onChange={(e) => setLine(i, { rate: e.target.value })} />
              </Field>
              <Field label="GST %" htmlFor={`bill-tax-${i}`}>
                <Input id={`bill-tax-${i}`} inputMode="decimal" value={l.taxPct} onChange={(e) => setLine(i, { taxPct: e.target.value })} />
              </Field>
              {lines.length > 1 ? (
                <Button variant="ghost" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>
                  Remove line {i + 1}
                </Button>
              ) : null}
            </div>
          ))}
          <div>
            <Button variant="outline" onClick={() => setLines((ls) => [...ls, blankLine(defaultTax(supplier))])}>
              Add a line
            </Button>
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="flex flex-col gap-1 text-sm">
          <div className="flex justify-between">
            <span>Subtotal</span>
            <span data-numeric className="font-mono">{formatMoney(totals.subtotal, currency)}</span>
          </div>
          <div className="flex justify-between">
            <span>GST</span>
            <span data-numeric className="font-mono">{formatMoney(totals.tax, currency)}</span>
          </div>
          <div className="flex justify-between font-semibold">
            <span>Total</span>
            <span data-numeric className="font-mono">{formatMoney(totals.total, currency)}</span>
          </div>
          {currency !== "INR" ? <FieldHint>≈ {formatINR(totals.totalInr)}</FieldHint> : null}
        </CardContent>
      </Card>
      <div>
        <Button loading={saving} disabled={saving} onClick={() => void submit()}>
          Record bill
        </Button>
      </div>
    </div>
  );
}
