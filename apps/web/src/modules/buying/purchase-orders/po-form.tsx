"use client";

import { nextNumber, UOMS } from "@enzi/domain";
import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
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
  StatusPill,
  Textarea,
  formatINR,
  formatMoney,
  formatQty,
  statusTone,
  toast,
} from "@enzi/ui";
import { Copy, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import { localToday } from "@enzi/domain/dates";
import { quoteHooks } from "../quotes/data";
import { useActor } from "../requisitions/ctx";
import { requisitionHooks } from "../requisitions/data";
import { transitionRequisition, type Requisition } from "@enzi/domain/procurement/requisition";
import { isTemplateUsable } from "@enzi/domain/procurement/po-template";
import { agreedRate, belowMoqText, buyingMoq, type PriceListEntry } from "@enzi/domain/procurement/price-list";
import { templateHooks } from "../templates/data";
import { priceListHooks } from "../price-lists/data";
import { prefillFromQuote, prefillFromRequisition, prefillFromTemplate, type PoPrefill } from "./prefill";
import { ALL_ROWS, poHooks, poPrefix, poRepo } from "./data";
import { PO_STATUS_LABELS, CHANGE_REASONS, CHANGE_REASON_LABELS, changeOrder, changeProblem, type ChangeReason, isJobWork, isService, serviceAccounts, serviceLinesProblem, canEditPrice, submitOrSend, canRaise, convertQty, isEditable, latestRateToInr, PurchaseOrderSchema, poTotals, type PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import { awaitingApproval } from "@enzi/domain/procurement/supplier-kyc";
import { formatRate, holdSentence, materialLabel } from "./format";
import { useMasters } from "../masters";
import { budgetUse, overBudgetReason } from "@enzi/domain/procurement/budget";
import { BudgetMeter, useBudgetLabels } from "./budget-meter";
import { approvalRuleRepo } from "../../approvals/data";
import { recordHref } from "@/src/shell/links";
import { toastFailure } from "@/src/shell/toast-failure";

type Uom = (typeof UOMS)[number];
type LineForm = { id: string; materialId: string; qty: string; uom: Uom; rate: string; taxPct: string; discountPct: string; tolerancePct: string; dueDate: string };
type ComponentForm = { materialId: string; qtyPerUnit: string; uom: Uom };
type FormState = {
  companyId: string;
  supplierId: string;
  deliverToId: string;
  currency: string;
  fxRate: string;
  paymentTerms: string;
  purpose: string;
  /** The budget id, or "" for none. */
  budgetId: string;
  orderDate: string;
  lines: LineForm[];
  components: ComponentForm[];
  freight: string;
  insurance: string;
  duty: string;
  other: string;
  notes: string;
};

const blankLine = (): LineForm => ({
  id: crypto.randomUUID(),
  materialId: "",
  qty: "",
  uom: "m",
  rate: "",
  taxPct: "5",
  discountPct: "",
  tolerancePct: "5",
  dueDate: "",
});

const blankComponent = (): ComponentForm => ({ materialId: "", qtyPerUnit: "", uom: "m" });

const toForm = (po: PurchaseOrder): FormState => ({
  companyId: po.companyId,
  supplierId: po.supplierId,
  deliverToId: po.deliverToId,
  currency: po.currency,
  fxRate: String(po.fxRate),
  paymentTerms: po.paymentTerms,
  purpose: po.purpose,
  budgetId: po.budgetId ?? "",
  orderDate: po.orderDate,
  lines: po.lines.map((l) => ({
    id: l.id,
    materialId: l.materialId,
    qty: String(l.qty),
    uom: l.uom,
    rate: String(l.rate),
    taxPct: String(l.taxPct),
    discountPct: l.discountPct === undefined ? "" : String(l.discountPct),
    tolerancePct: String(l.tolerancePct),
    dueDate: l.dueDate,
  })),
  components: (po.components ?? []).map((c) => ({ materialId: c.materialId, qtyPerUnit: String(c.qtyPerUnit), uom: c.uom })),
  freight: String(po.charges.freight),
  insurance: String(po.charges.insurance),
  duty: String(po.charges.duty),
  other: String(po.charges.other),
  notes: po.notes,
});

const num = (s: string) => (s.trim() === "" ? NaN : Number(s));

/** The editable fields as the schema will see them; received and invoiced quantities carry over from the saved order. */
function toFields(f: FormState, po?: PurchaseOrder, jobWork = false, service = false) {
  return {
    ...(service ? { kind: "service" as const } : {}),
    ...(jobWork ? { kind: "job-work" as const, components: f.components.map((c) => ({ materialId: c.materialId, qtyPerUnit: num(c.qtyPerUnit), uom: c.uom })) } : {}),
    companyId: f.companyId,
    supplierId: f.supplierId,
    deliverToId: f.deliverToId,
    currency: f.currency,
    fxRate: num(f.fxRate),
    paymentTerms: f.paymentTerms,
    purpose: f.purpose,
    ...(f.budgetId ? { budgetId: f.budgetId } : {}),
    orderDate: f.orderDate,
    lines: f.lines.map((l) => ({
      id: l.id,
      materialId: l.materialId,
      qty: num(l.qty),
      uom: l.uom,
      rate: num(l.rate),
      taxPct: num(l.taxPct),
      ...(l.discountPct.trim() === "" ? {} : { discountPct: num(l.discountPct) }),
      tolerancePct: num(l.tolerancePct),
      dueDate: l.dueDate,
      receivedQty: po?.lines.find((x) => x.id === l.id)?.receivedQty ?? 0,
      invoicedQty: po?.lines.find((x) => x.id === l.id)?.invoicedQty ?? 0,
      ...(po?.lines.find((x) => x.id === l.id)?.cancelledQty ? { cancelledQty: po.lines.find((x) => x.id === l.id)!.cancelledQty } : {}),
    })),
    charges: { freight: num(f.freight), insurance: num(f.insurance), duty: num(f.duty), other: num(f.other) },
    notes: f.notes,
  };
}

/** The agreed price list entry for this supplier and material on the order date, in the order's own currency. */
function findAgreed(items: PriceListEntry[], supplierId: string, materialId: string, date: string, qty: number, currency: string) {
  if (!supplierId || !materialId) return null;
  const e = agreedRate(items, supplierId, materialId, date, Number.isFinite(qty) ? qty : undefined);
  return e && e.currency === currency ? e : null;
}

const InputSchema = PurchaseOrderSchema.omit({ id: true, createdAt: true, updatedAt: true });

const NO_BUDGET = "none";

const CURRENCIES = ["INR", "USD", "EUR", "CNY", "SGD"];

export function PurchaseOrderForm({ id }: { id?: string }) {
  const params = useSearchParams();
  const fromQuote = params.get("fromQuote") ?? undefined;
  const fromTemplate = params.get("fromTemplate") ?? undefined;
  const template = templateHooks.useOne(fromTemplate);
  const prices = priceListHooks.useList(ALL_ROWS);
  const { data: po, isLoading } = poHooks.useOne(id);
  const rfq = quoteHooks.useOne(fromQuote);
  const reqId = fromTemplate ? undefined : (params.get("fromRequisition") ?? rfq.data?.requisitionId ?? undefined);
  const requisition = requisitionHooks.useOne(reqId);
  const { user } = useSession();
  const m = useMasters();
  const back = { label: "Buying · Purchase orders", href: "/buying/purchase-orders" };

  if (!canRaise(user)) {
    return (
      <EmptyState
        title="You can view this but not change it."
        description="Only sourcing or the founder can raise or change purchase orders."
        action={
          <Button asChild variant="outline">
            <Link href={back.href}>Back to purchase orders</Link>
          </Button>
        }
      />
    );
  }
  if (isLoading || m.loading || prices.isLoading || (fromTemplate && template.isPending) || (fromQuote && rfq.isPending) || (reqId && requisition.isPending)) return <Skeleton className="h-64 w-full" aria-busy />;
  if (id && !po) {
    return (
      <EmptyState
        title="We can't find that purchase order."
        description="It may have been deleted, or the link is out of date."
        action={
          <Button asChild variant="outline">
            <Link href={back.href}>Back to purchase orders</Link>
          </Button>
        }
      />
    );
  }
  if (po && !isEditable(po)) {
    return (
      <EmptyState
        title={`${po.number} is ${PO_STATUS_LABELS[po.status].toLowerCase()}, so it can't be changed.`}
        action={
          <Button asChild variant="outline">
            <Link href={recordHref("purchase-orders", po.id)}>Back to the order</Link>
          </Button>
        }
      />
    );
  }
  const fromReq = requisition.data ?? undefined;
  const prefill = po
    ? undefined
    : (rfq.data ? prefillFromQuote(rfq.data, localToday(), m.supplier(rfq.data.awardedSupplierId ?? "")?.paymentTerms) : undefined) ??
      (fromTemplate && template.data && isTemplateUsable(template.data)
        ? prefillFromTemplate(template.data, {
            fxRate: latestRateToInr(m.fx, template.data.currency),
            paymentTerms: m.supplier(template.data.supplierId ?? "")?.paymentTerms,
          })
        : undefined) ??
      (!fromQuote && !fromTemplate && fromReq ? prefillFromRequisition(fromReq) : undefined);
  const templateProblem =
    !po && fromTemplate && !prefill
      ? !template.data
        ? "This template could not be found."
        : "Only an approved template can start an order."
      : undefined;
  const quote = rfq.data;
  const quoteProblem =
    !po && fromQuote
      ? !quote
        ? "This quote request could not be found."
        : quote.status === "cancelled"
          ? "This quote request was cancelled."
          : prefill
            ? undefined
            : "This quote request has not been awarded yet."
      : undefined;
  return (
    <div className="flex flex-col gap-6">
      {templateProblem ? (
        <p role="status" className="rounded-md bg-highlight p-3 text-sm text-status-amber-foreground">
          {templateProblem} Nothing was filled in from it.
        </p>
      ) : null}
      {quoteProblem ? (
        <p role="status" className="rounded-md bg-highlight p-3 text-sm text-status-amber-foreground">
          {quoteProblem} Nothing was filled in from it.
        </p>
      ) : null}
      <FormBody key={po?.id ?? "new"} po={po ?? undefined} prefill={prefill} requisition={po ? undefined : fromReq} />
    </div>
  );
}

function FormBody({ po, prefill, requisition }: { po?: PurchaseOrder; prefill?: PoPrefill; requisition?: Requisition }) {
  const router = useRouter();
  const { ctx } = useActor();
  const updateReq = requisitionHooks.useUpdate();
  const { user } = useSession();
  const m = useMasters();
  const create = poHooks.useCreate();
  const update = poHooks.useUpdate();
  const { data: priceData } = priceListHooks.useList(ALL_ROWS);
  const prices = priceData?.items ?? [];
  const kindParam = useSearchParams().get("kind");
  const jobWork = po ? isJobWork(po) : kindParam === "job-work";
  const service = po ? isService(po) : kindParam === "service";
  const thing = jobWork ? "work order" : service ? "service order" : "purchase order";

  const [f, setF] = useState<FormState>(() =>
    po
      ? toForm(po)
      : {
          companyId: prefill?.companyId ?? "co-in",
          supplierId: prefill?.supplierId ?? "",
          deliverToId: "",
          currency: prefill?.currency ?? "INR",
          fxRate: String(prefill?.fxRate ?? 1),
          paymentTerms: prefill?.paymentTerms ?? "",
          purpose: prefill?.purpose ?? "",
          budgetId: "",
          orderDate: localToday(),
          lines: prefill && prefill.lines.length > 0
            ? prefill.lines.map((l) => {
              const agreed = l.rate === undefined ? findAgreed(prices, prefill.supplierId ?? "", l.materialId, localToday(), l.qty, prefill.currency ?? "INR") : null;
              return { ...blankLine(), materialId: l.materialId, qty: String(l.qty), uom: l.uom, rate: String(l.rate ?? agreed?.rate ?? ""), dueDate: l.dueDate };
            })
            : [blankLine()],
          components: [blankComponent()],
          freight: "0",
          insurance: "0",
          duty: "0",
          other: "0",
          notes: prefill?.notes ?? "",
        },
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [reason, setReason] = useState<ChangeReason | "">("");
  const [reasonNote, setReasonNote] = useState("");

  const why = { reason: reason || undefined, note: reasonNote };
  // Once an order has left draft, supplier and buying company are fixed for everyone.
  const partyLocked = !!po && po.status !== "draft";
  const priceLocked = po ? !canEditPrice(po, user) : false;
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setF((s) => ({ ...s, [key]: value }));
  const setLine = (i: number, patch: Partial<LineForm>) =>
    setF((s) => ({ ...s, lines: s.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) }));
  const err = (path: string) => errors[path];

  const holdMessage = (supplierId: string) => {
    const s = m.supplier(supplierId) as ((typeof m.suppliers)[number] & { holdReason?: string }) | undefined;
    if (!s) return undefined;
    return (s.status === "on-hold" ? holdSentence(s.name, s.holdReason) : awaitingApproval(s)) ?? undefined;
  };
  const pickSupplier = (supplierId: string) => {
    if (partyLocked) return;
    const s = m.supplier(supplierId);
    if (!s) return set("supplierId", supplierId);
    setF((x) => ({
      ...x,
      lines: x.lines.map((l) => {
        const agreed = l.rate.trim() === "" ? findAgreed(prices, supplierId, l.materialId, x.orderDate, num(l.qty), s.currency) : null;
        return agreed ? { ...l, rate: String(agreed.rate) } : l;
      }),
      supplierId,
      currency: s.currency,
      paymentTerms: s.paymentTerms,
      fxRate: String(latestRateToInr(m.fx, s.currency) ?? ""),
    }));
  };
  const pickCurrency = (currency: string) =>
    setF((x) => ({ ...x, currency, fxRate: String(latestRateToInr(m.fx, currency) ?? "") }));
  const pickMaterial = (i: number, materialId: string) => {
    const mat = m.material(materialId);
    const line = f.lines[i];
    const agreed = line.rate.trim() === "" ? findAgreed(prices, f.supplierId, materialId, f.orderDate, num(line.qty), f.currency) : null;
    setLine(i, { materialId, ...(mat ? { uom: mat.uom } : {}), ...(agreed ? { rate: String(agreed.rate) } : {}) });
  };

  const fields = toFields(f, po, jobWork, service);
  const totals = poTotals({
    lines: fields.lines.map((l) => ({ ...l, qty: l.qty || 0, rate: l.rate || 0, taxPct: l.taxPct || 0, discountPct: l.discountPct !== undefined && l.discountPct >= 0 && l.discountPct <= 100 ? l.discountPct : 0 })),
    charges: { freight: fields.charges.freight || 0, insurance: fields.charges.insurance || 0, duty: fields.charges.duty || 0, other: fields.charges.other || 0 },
    fxRate: fields.fxRate || 0,
  } as Pick<PurchaseOrder, "lines" | "charges" | "fxRate">);

  const { budgets, label: budgetLabel } = useBudgetLabels();
  const { data: allPoRows } = poHooks.useList(ALL_ROWS);
  const budget = budgets.find((b) => b.id === f.budgetId);
  const draftValue = (lines: typeof fields.lines) => ({
    id: po?.id,
    lines: lines.map((l) => ({ ...l, qty: l.qty || 0, rate: l.rate || 0, discountPct: l.discountPct !== undefined && l.discountPct >= 0 && l.discountPct <= 100 ? l.discountPct : 0 })),
    charges: { freight: fields.charges.freight || 0, insurance: fields.charges.insurance || 0, duty: fields.charges.duty || 0, other: fields.charges.other || 0 },
    fxRate: fields.fxRate || 0,
  });
  const liveUse = budget ? budgetUse(budget, allPoRows?.items ?? [], draftValue(fields.lines) as never) : undefined;
  /** The reason to send this order to the founder: set only when it is over its budget. */
  const overBudgetOf = async () => {
    if (!budget) return undefined;
    const { items } = await poRepo.list({ pageSize: 10_000 });
    return overBudgetReason(budgetLabel(budget), budgetUse(budget, items, draftValue(fields.lines) as never));
  };

  const busy = useRef(false); // set before any await, so a second click cannot reuse the number the first one is about to take
  const submit = async (send: boolean) => {
    if (busy.current) return;
    busy.current = true;
    try {
      await save(send);
    } finally {
      busy.current = false;
    }
  };
  const save = async (send: boolean) => {
    const now = new Date().toISOString();
    const base = {
      number: po?.number ?? nextNumber(poPrefix(f.companyId), (await poRepo.list({ pageSize: 10_000 })).items.map((p) => p.number)),
      status: po?.status ?? ("draft" as const),
      ownerId: po?.ownerId ?? user.id,
      history: po?.history ?? [],
    };
    const parsed = InputSchema.safeParse({ ...fields, ...base });
    const held = f.supplierId !== po?.supplierId ? holdMessage(f.supplierId) : undefined;
    const noComponents = jobWork && f.components.length === 0;
    const lineProblems: Record<string, string> = {};
    if (parsed.success) {
      parsed.data.lines.forEach((l, i) => {
        const problem = serviceLinesProblem({ kind: parsed.data.kind, lines: [l] }, m.material);
        if (problem) lineProblems[`lines.${i}.materialId`] = problem;
      });
    }
    const whyProblem = po && po.status !== "draft" ? changeProblem(why) : null;
    if (!parsed.success || held || noComponents || whyProblem || Object.keys(lineProblems).length > 0) {
      const next: Record<string, string> = { ...lineProblems };
      if (noComponents) next.components = "Add at least one material ENZI supplies";
      if (held) next.supplierId = held;
      if (whyProblem) next[reason ? "reasonNote" : "reason"] = whyProblem;
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          const key = issue.path.join(".");
          next[key] ??= issue.code === "invalid_type" ? "Fill this in." : issue.message;
        }
      }
      setErrors(next);
      toast("A few fields need another look before this can be saved.");
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      const input = service ? { ...parsed.data, lines: serviceAccounts(parsed.data.lines, m.material) } : parsed.data;
      if (po) {
        const { items: rules } = await approvalRuleRepo.list(ALL_ROWS);
        const changed = changeOrder(po, input, why, user, now, rules, (mid) => m.material(mid)?.kind, await overBudgetOf());
        const wait = changed.status === "pending-approval";
        await update.mutateAsync({ id: po.id, patch: { ...input, budgetId: input.budgetId, status: changed.status, history: changed.history, revision: changed.revision, amendments: changed.amendments, approval: changed.approval } });
        toast(wait ? `${po.number} saved and is waiting for approval.` : `${po.number} saved.`);
        router.push(recordHref("purchase-orders", po.id));
        return;
      }
      const created = await create.mutateAsync({
        ...input,
        history: [{ at: now, by: user.name, text: "Created the order" }],
      });
      if (requisition?.status === "approved") {
        const moved = transitionRequisition(requisition, "converted", ctx(), { via: `purchase order ${created.number}` });
        if (moved.ok) await updateReq.mutateAsync({ id: requisition.id, patch: moved.patch });
      }
      if (send) {
        const { items: rules } = await approvalRuleRepo.list(ALL_ROWS);
        const sent = submitOrSend(created, rules, user, now, (mid) => m.material(mid)?.kind, await overBudgetOf());
        await update.mutateAsync({ id: created.id, patch: { status: sent.status, history: sent.history, approval: sent.approval } });
        toast(sent.status === "sent" ? `${created.number} sent to ${m.supplier(created.supplierId)?.name ?? "the supplier"}.` : `${created.number} is waiting for approval.`);
      } else {
        toast(`${created.number} saved as a draft.`);
      }
      router.push(recordHref("purchase-orders", created.id));
    } catch (e) {
      toastFailure(e);
    } finally {
      setSaving(false);
    }
  };

  const cancelHref = po ? recordHref("purchase-orders", po.id) : "/buying/purchase-orders";
  const lockHint = priceLocked ? "Only the founder changes prices once an order is sent." : undefined;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={po ? po.number : "Buying"}
        title={po ? "Change this order" : `New ${thing}`}
        subtitle={po ? "Quantities and dates can change; prices stay with the founder once the order is sent." : jobWork ? "Choose the job worker, what they make and the materials ENZI supplies. Nothing goes out until you release it." : service ? "Choose the supplier and the services. Nothing goes out until you send it." : "Choose the supplier and the lines. Nothing goes out until you send it."}
        back={{ label: po ? "Back to the order" : "Buying · Purchase orders", href: cancelHref }}
      />
      {Object.keys(errors).length > 0 ? (
        <FieldError>Some fields need another look. They are marked below.</FieldError>
      ) : null}
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Who it is bought from and where it goes</h2>
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 md:grid-cols-2">
              <Field label="Buying company" htmlFor="po-company" error={err("companyId")}>
                <Select value={f.companyId} onValueChange={(v) => set("companyId", v)} disabled={partyLocked}>
                  <SelectTrigger id="po-company">
                    <SelectValue placeholder="Choose a company" />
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
              <Field label="Supplier" htmlFor="po-supplier" error={err("supplierId") ?? (f.supplierId !== po?.supplierId ? holdMessage(f.supplierId) : undefined)}>
                <Select value={f.supplierId} onValueChange={pickSupplier}>
                  <SelectTrigger id="po-supplier">
                    <SelectValue placeholder="Choose a supplier" />
                  </SelectTrigger>
                  <SelectContent>
                    {m.suppliers.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}
                        {s.status === "on-hold" ? " · on hold" : s.onboarding === "pending" ? " · awaiting approval" : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Deliver to" htmlFor="po-deliver" error={err("deliverToId")}>
                <Select value={f.deliverToId} onValueChange={(v) => set("deliverToId", v)}>
                  <SelectTrigger id="po-deliver">
                    <SelectValue placeholder="Choose where it goes" />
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
              <Field label="What it is for" htmlFor="po-purpose" hint="For example: Pace Tee · Ember, next run.">
                <Input id="po-purpose" value={f.purpose} onChange={(e) => set("purpose", e.target.value)} />
              </Field>
              <Field label="Budget" htmlFor="po-budget" hint={!po || po.status === "draft" ? undefined : "The budget is fixed once the order is sent."}>
                <Select value={f.budgetId || NO_BUDGET} onValueChange={(v) => set("budgetId", v === NO_BUDGET ? "" : v)} disabled={!!po && po.status !== "draft"}>
                  <SelectTrigger id="po-budget">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_BUDGET}>No budget</SelectItem>
                    {budgets.map((b) => (
                      <SelectItem key={b.id} value={b.id}>
                        {budgetLabel(b)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              {budget && liveUse ? <BudgetMeter label={budgetLabel(budget)} use={liveUse} /> : null}
              <Field label="Currency" htmlFor="po-currency">
                <Select value={f.currency} onValueChange={pickCurrency} disabled={priceLocked}>
                  <SelectTrigger id="po-currency">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CURRENCIES.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field
                label="Rate to rupees"
                htmlFor="po-fx"
                error={err("fxRate")}
                hint={lockHint ?? "Latest rate from the exchange rate list. You can change it."}
              >
                <Input id="po-fx" inputMode="decimal" value={f.fxRate} onChange={(e) => set("fxRate", e.target.value)} disabled={priceLocked} />
              </Field>
              <Field label="Payment terms" htmlFor="po-terms">
                <Input id="po-terms" value={f.paymentTerms} onChange={(e) => set("paymentTerms", e.target.value)} />
              </Field>
              <Field label="Order date" htmlFor="po-date">
                <Input id="po-date" type="date" value={f.orderDate} onChange={(e) => set("orderDate", e.target.value)} />
              </Field>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>
                <h2>{jobWork ? "What is to be made" : "What we are buying"}</h2>
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              {err("lines") ? <FieldError>{err("lines")}</FieldError> : null}
              {prefill && prefill.skipped > 0 ? (
                <FieldHint>
                  {prefill.skipped} free-text {prefill.skipped === 1 ? "line was" : "lines were"} not copied because there is no material to order. Add {prefill.skipped === 1 ? "it" : "them"} below.
                </FieldHint>
              ) : null}
              {f.lines.map((l, i) => {
                const mat = m.material(l.materialId);
                const qty = num(l.qty);
                const agreed = findAgreed(prices, f.supplierId, l.materialId, f.orderDate, qty, f.currency);
                const typed = num(l.rate);
                const above = agreed && Number.isFinite(typed) && typed > agreed.rate ? Math.round((typed - agreed.rate) * 100) / 100 : 0;
                const moq = !jobWork && !service && f.supplierId && mat?.uom === l.uom ? buyingMoq(prices, f.supplierId, mat.id, l.uom, f.orderDate) : undefined;
                const below = belowMoqText(qty, moq, l.uom);
                const orderMoq = () => {
                  const row = l.rate.trim() === "" ? findAgreed(prices, f.supplierId, l.materialId, f.orderDate, moq!, f.currency) : null;
                  setLine(i, { qty: String(moq), ...(row ? { rate: String(row.rate) } : {}) });
                };
                const hints = mat && Number.isFinite(qty)
                  ? (["m", "kg", "roll"] as const)
                      .filter((u) => u !== l.uom)
                      .map((u) => ({ u, v: convertQty(mat, qty, l.uom, u) }))
                      .filter((x): x is { u: "m" | "kg" | "roll"; v: number } => x.v !== undefined)
                  : [];
                return (
                  <div key={l.id} className="flex flex-col gap-2 border-b border-border pb-4 last:border-b-0 last:pb-0">
                    <div className="grid gap-2 md:grid-cols-[2fr_1fr_5rem_1fr_5rem_5rem_5rem_1fr]">
                      <div>
                        <Select value={l.materialId} onValueChange={(v) => pickMaterial(i, v)}>
                          <SelectTrigger aria-label={`Material, line ${i + 1}`}>
                            <SelectValue placeholder={jobWork ? "Choose a garment" : service ? "Choose a service" : "Choose a material"} />
                          </SelectTrigger>
                          <SelectContent>
                            {m.materials.filter((x) => (x.kind === "garment") === jobWork && (x.kind === "service") === service).map((x) => (
                              <SelectItem key={x.id} value={x.id}>
                                {x.code} · {materialLabel(x)}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {err(`lines.${i}.materialId`) ? <FieldError>{err(`lines.${i}.materialId`)}</FieldError> : null}
                      </div>
                      <div>
                        <Input aria-label={`Quantity, line ${i + 1}`} placeholder="Quantity" inputMode="decimal" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} />
                        {err(`lines.${i}.qty`) ? <FieldError>{err(`lines.${i}.qty`)}</FieldError> : null}
                        {below ? (
                          <div className="mt-1 flex flex-col items-start gap-1">
                            <p role="status" className="m-0 text-xs text-status-amber-foreground">
                              {below}
                            </p>
                            <Button type="button" variant="outline" size="sm" onClick={orderMoq}>
                              Order {moq!.toLocaleString("en-IN")}
                            </Button>
                          </div>
                        ) : null}
                      </div>
                      <Select value={l.uom} onValueChange={(v) => setLine(i, { uom: v as Uom })}>
                        <SelectTrigger aria-label={`Unit, line ${i + 1}`}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {UOMS.map((u) => (
                            <SelectItem key={u} value={u}>
                              {u}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <div>
                        <Input aria-label={`Rate, line ${i + 1}`} placeholder={`Rate per ${l.uom}`} inputMode="decimal" value={l.rate} onChange={(e) => setLine(i, { rate: e.target.value })} disabled={priceLocked} />
                        {err(`lines.${i}.rate`) ? <FieldError>{err(`lines.${i}.rate`)}</FieldError> : null}
                        {agreed ? (
                          <div className="mt-1 flex flex-col items-start gap-1">
                            <StatusPill tone={statusTone("agreed")}>Agreed rate {formatRate(agreed.rate, agreed.currency)}</StatusPill>
                            {above > 0 ? (
                              <p role="status" className="m-0 text-xs text-status-amber-foreground">
                                {formatRate(above, agreed.currency)} above the agreed rate
                              </p>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                      <Input aria-label={`Tax percent, line ${i + 1}`} placeholder="Tax %" inputMode="decimal" value={l.taxPct} onChange={(e) => setLine(i, { taxPct: e.target.value })} disabled={priceLocked} />
                      <div>
                        <Input aria-label={`Discount percent, line ${i + 1}`} placeholder="Discount %" inputMode="decimal" value={l.discountPct} onChange={(e) => setLine(i, { discountPct: e.target.value })} disabled={priceLocked} />
                        {err(`lines.${i}.discountPct`) ? <FieldError>{err(`lines.${i}.discountPct`)}</FieldError> : null}
                      </div>
                      <Input aria-label={`Tolerance percent, line ${i + 1}`} placeholder="Tolerance %" inputMode="decimal" value={l.tolerancePct} onChange={(e) => setLine(i, { tolerancePct: e.target.value })} />
                      <div>
                        <Input aria-label={`Due date, line ${i + 1}`} type="date" value={l.dueDate} onChange={(e) => setLine(i, { dueDate: e.target.value })} />
                        {err(`lines.${i}.dueDate`) ? <FieldError>{err(`lines.${i}.dueDate`)}</FieldError> : null}
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <FieldHint>
                        {hints.length > 0
                          ? `${formatQty(qty, l.uom)} is about ${hints.map((h) => formatQty(h.v, h.u)).join(" or ")}. Tax and tolerance are in percent.`
                          : "Tax and tolerance are in percent. Tolerance is how much over the quantity we accept."}
                      </FieldHint>
                      <div className="flex gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setF((s) => ({ ...s, lines: [...s.lines.slice(0, i + 1), { ...l, id: crypto.randomUUID() }, ...s.lines.slice(i + 1)] }))}
                        >
                          <Copy aria-hidden /> Duplicate line {i + 1}
                        </Button>
                        <Button
                          variant="destructive"
                          size="sm"
                          disabled={f.lines.length === 1}
                          onClick={() => setF((s) => ({ ...s, lines: s.lines.filter((_, j) => j !== i) }))}
                        >
                          <Trash2 aria-hidden /> Remove line {i + 1}
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
              <div>
                <Button variant="outline" onClick={() => setF((s) => ({ ...s, lines: [...s.lines, blankLine()] }))}>
                  <Plus aria-hidden /> Add a line
                </Button>
              </div>
            </CardContent>
          </Card>

          {jobWork ? (
            <Card>
              <CardHeader>
                <CardTitle>
                  <h2>What ENZI supplies</h2>
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <FieldHint>Materials ENZI hands to the job worker, per finished unit. The total needed is this times the order quantity.</FieldHint>
                {err("components") ? <FieldError>{err("components")}</FieldError> : null}
                {f.components.map((c, i) => (
                  <div key={i} className="grid gap-2 md:grid-cols-[2fr_1fr_5rem_auto]">
                    <div>
                      <Select
                        value={c.materialId}
                        onValueChange={(v) => setF((s) => ({ ...s, components: s.components.map((x, j) => (j === i ? { ...x, materialId: v, uom: m.material(v)?.uom ?? x.uom } : x)) }))}
                      >
                        <SelectTrigger aria-label={`Supplied material, row ${i + 1}`}>
                          <SelectValue placeholder="Choose a material" />
                        </SelectTrigger>
                        <SelectContent>
                          {m.materials.filter((x) => x.kind !== "garment" && x.kind !== "service").map((x) => (
                            <SelectItem key={x.id} value={x.id}>
                              {x.code} · {materialLabel(x)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {err(`components.${i}.materialId`) ? <FieldError>{err(`components.${i}.materialId`)}</FieldError> : null}
                    </div>
                    <div>
                      <Input
                        aria-label={`Quantity per unit, row ${i + 1}`}
                        placeholder="Per unit"
                        inputMode="decimal"
                        value={c.qtyPerUnit}
                        onChange={(e) => setF((s) => ({ ...s, components: s.components.map((x, j) => (j === i ? { ...x, qtyPerUnit: e.target.value } : x)) }))}
                      />
                      {err(`components.${i}.qtyPerUnit`) ? <FieldError>{err(`components.${i}.qtyPerUnit`)}</FieldError> : null}
                    </div>
                    <span className="self-center text-sm text-muted-foreground">{c.uom}</span>
                    <Button variant="destructive" size="sm" onClick={() => setF((s) => ({ ...s, components: s.components.filter((_, j) => j !== i) }))}>
                      <Trash2 aria-hidden /> Remove material {i + 1}
                    </Button>
                  </div>
                ))}
                <div>
                  <Button variant="outline" onClick={() => setF((s) => ({ ...s, components: [...s.components, blankComponent()] }))}>
                    <Plus aria-hidden /> Add a material
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Charges and notes</h2>
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <div className="grid gap-4 md:grid-cols-4">
                {(["freight", "insurance", "duty", "other"] as const).map((k) => (
                  <Field key={k} label={k[0].toUpperCase() + k.slice(1)} htmlFor={`po-${k}`} error={err(`charges.${k}`)} hint={lockHint}>
                    <Input id={`po-${k}`} inputMode="decimal" value={f[k]} onChange={(e) => set(k, e.target.value)} disabled={priceLocked} />
                  </Field>
                ))}
              </div>
              <Field label="Notes for the supplier" htmlFor="po-notes">
                <Textarea id="po-notes" value={f.notes} onChange={(e) => set("notes", e.target.value)} />
              </Field>
            </CardContent>
          </Card>
        </div>

        <aside className="flex flex-col gap-4 self-start lg:sticky lg:top-6">
          <Card className="gap-3">
            <CardHeader>
              <CardTitle>
                <h2>Totals</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="m-0 grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 text-[13.5px]">
                <dt className="text-muted-foreground">Lines</dt>
                <dd data-numeric className="m-0 font-mono">{formatMoney(totals.subtotal, f.currency)}</dd>
                <dt className="text-muted-foreground">Tax</dt>
                <dd data-numeric className="m-0 font-mono">{formatMoney(totals.tax, f.currency)}</dd>
                <dt className="text-muted-foreground">Charges</dt>
                <dd data-numeric className="m-0 font-mono">{formatMoney(totals.charges, f.currency)}</dd>
                <dt className="font-semibold">Total</dt>
                <dd data-numeric className="m-0 font-mono font-semibold">{formatMoney(totals.total, f.currency)}</dd>
                {f.currency !== "INR" ? (
                  <>
                    <dt className="text-muted-foreground">In rupees</dt>
                    <dd data-numeric className="m-0 font-mono">{formatINR(totals.totalInr)}</dd>
                  </>
                ) : null}
              </dl>
            </CardContent>
          </Card>
          <div className="flex flex-col gap-2">
            {po && po.status !== "draft" ? (
              <>
                <Field label="Why is it changing?" htmlFor="po-reason" error={err("reason")}>
                  <Select value={reason} onValueChange={(v) => setReason(v as ChangeReason)}>
                    <SelectTrigger id="po-reason">
                      <SelectValue placeholder="Pick one" />
                    </SelectTrigger>
                    <SelectContent>
                      {CHANGE_REASONS.map((r) => (
                        <SelectItem key={r} value={r}>{CHANGE_REASON_LABELS[r]}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field label={reason === "other" ? "Note on the change (required)" : "Note on the change"} htmlFor="po-reason-note" error={err("reasonNote")}>
                  <Textarea id="po-reason-note" value={reasonNote} onChange={(e) => setReasonNote(e.target.value)} />
                </Field>
              </>
            ) : null}
            {po ? (
              <Button loading={saving} onClick={() => void submit(false)}>
                Save changes
              </Button>
            ) : (
              <>
                <Button loading={saving} onClick={() => void submit(true)}>
                  {jobWork ? "Save and release" : "Save and send"}
                </Button>
                <Button variant="outline" loading={saving} onClick={() => void submit(false)}>
                  Save draft
                </Button>
              </>
            )}
            <Button variant="ghost" asChild>
              <Link href={cancelHref}>Leave without saving</Link>
            </Button>
          </div>
        </aside>
      </div>
    </div>
  );
}
