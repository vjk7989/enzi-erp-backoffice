"use client";

import { localToday } from "@enzi/domain/dates";
import { findOverlap, PriceListInputSchema, type PriceListEntry } from "@enzi/domain/procurement/price-list";
import { Button, EmptyState, Field, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Skeleton, toast } from "@enzi/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { useSession } from "@/src/data/session";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { formatDay } from "../contracts/format";
import { useMasters } from "../masters";
import { formatRate } from "../purchase-orders/format";
import { ReadOnlyNotice } from "../read-only";
import { canManagePriceLists } from "../templates/access";
import { priceListHooks } from "./data";

const CURRENCIES = ["INR", "USD", "EUR", "CNY", "SGD"];
const BACK = { label: "Back to price lists", href: "/buying/price-lists" };

export function PriceListForm({ id }: { id?: string }) {
  const { user } = useSession();
  const m = useMasters();
  const { data: existing, isPending } = priceListHooks.useOne(id);
  if (!canManagePriceLists(user)) return <ReadOnlyNotice back={BACK} description="Sourcing and the founder keep the price lists." />;
  if (m.loading || (id && isPending)) return <Skeleton className="h-40 w-full" aria-busy />;
  if (id && !existing) return <EmptyState title="We could not find this rate." action={<Link href={BACK.href} className="text-sm font-medium text-primary-text underline">{BACK.label}</Link>} />;
  return <FormBody existing={existing ?? undefined} />;
}

function FormBody({ existing }: { existing?: PriceListEntry }) {
  const router = useRouter();
  const m = useMasters();
  const create = priceListHooks.useCreate();
  const update = priceListHooks.useUpdate();
  const { data } = priceListHooks.useList({ pageSize: 10_000 });
  const [supplierId, setSupplierId] = useState(existing?.supplierId ?? "");
  const [materialId, setMaterialId] = useState(existing?.materialId ?? "");
  const [rate, setRate] = useState(existing?.rate.toString() ?? "");
  const [currency, setCurrency] = useState(existing?.currency ?? "INR");
  const [validFrom, setValidFrom] = useState(existing?.validFrom ?? localToday());
  const [validTo, setValidTo] = useState(existing?.validTo ?? "");
  const [minQty, setMinQty] = useState(existing?.minQty?.toString() ?? "");
  const [moq, setMoq] = useState(existing?.moq?.toString() ?? "");
  const [leadDays, setLeadDays] = useState(existing?.leadDays?.toString() ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const input = {
      supplierId,
      materialId,
      rate: rate.trim() === "" ? NaN : Number(rate),
      currency,
      validFrom,
      validTo: validTo || undefined,
      minQty: minQty.trim() === "" ? undefined : Number(minQty),
      moq: moq.trim() === "" ? undefined : Number(moq),
      leadDays: leadDays.trim() === "" ? undefined : Number(leadDays),
    };
    const parsed = PriceListInputSchema.safeParse(input);
    const next: Record<string, string> = {};
    if (!parsed.success) {
      for (const issue of parsed.error.issues) next[String(issue.path[0])] ??= issue.code === "invalid_type" && issue.expected !== "int" ? "Fill this in." : issue.message;
    } else {
      const clash = findOverlap(data?.items ?? [], { ...parsed.data, id: existing?.id });
      if (clash) next.validFrom = `This overlaps ${formatRate(clash.rate, clash.currency)} from ${formatDay(clash.validFrom)}${clash.validTo ? ` to ${formatDay(clash.validTo)}` : ""}. End that rate first.`;
    }
    if (Object.keys(next).length > 0 || !parsed.success) {
      setErrors(next);
      return;
    }
    setErrors({});
    if (existing) {
      await update.mutateAsync({ id: existing.id, patch: parsed.data });
      toast("The rate is saved.");
      router.push(recordHref("price-lists", existing.id));
    } else {
      const row = await create.mutateAsync(parsed.data);
      toast("The rate is added.");
      router.push(recordHref("price-lists", row.id));
    }
  };

  const back = existing ? recordHref("price-lists", existing.id) : BACK.href;

  return (
    <form onSubmit={submit} noValidate className="flex max-w-2xl flex-col gap-6">
      <PageHeader eyebrow="Buying" title={existing ? "Edit this rate" : "Add a rate"} subtitle="New orders fill the rate from here." back={{ label: existing ? "Back to the rate" : "Buying · Price lists", href: back }} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Supplier" htmlFor="pl-supplier" error={errors.supplierId && "Choose a supplier"}>
          <Select
            value={supplierId}
            onValueChange={(v) => {
              setSupplierId(v);
              const s = m.supplier(v);
              if (s) setCurrency(s.currency);
            }}
          >
            <SelectTrigger id="pl-supplier">
              <SelectValue placeholder="Choose a supplier" />
            </SelectTrigger>
            <SelectContent>
              {m.suppliers.map((s) => (
                <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Material" htmlFor="pl-material" error={errors.materialId && "Choose a material"}>
          <Select value={materialId} onValueChange={setMaterialId}>
            <SelectTrigger id="pl-material">
              <SelectValue placeholder="Choose a material" />
            </SelectTrigger>
            <SelectContent>
              {m.materials.map((x) => (
                <SelectItem key={x.id} value={x.id}>{x.code} · {m.materialLabel(x.id)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Rate per unit" htmlFor="pl-rate" error={errors.rate}>
          <Input id="pl-rate" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} />
        </Field>
        <Field label="Currency" htmlFor="pl-currency">
          <Select value={currency} onValueChange={setCurrency}>
            <SelectTrigger id="pl-currency">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CURRENCIES.map((c) => (
                <SelectItem key={c} value={c}>{c}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Valid from" htmlFor="pl-from" error={errors.validFrom}>
          <Input id="pl-from" type="date" value={validFrom} onChange={(e) => setValidFrom(e.target.value)} />
        </Field>
        <Field label="Valid to" htmlFor="pl-to" hint="Leave blank if it has no end date." error={errors.validTo}>
          <Input id="pl-to" type="date" value={validTo} onChange={(e) => setValidTo(e.target.value)} />
        </Field>
        <Field label="From quantity" htmlFor="pl-min" hint="Leave blank if the rate holds for any quantity." error={errors.minQty}>
          <Input id="pl-min" inputMode="decimal" value={minQty} onChange={(e) => setMinQty(e.target.value)} />
        </Field>
        <Field label="Smallest order" htmlFor="pl-moq" hint="The least the supplier sells, in the material's unit. Leave blank if there is none." error={errors.moq}>
          <Input id="pl-moq" inputMode="decimal" value={moq} onChange={(e) => setMoq(e.target.value)} />
        </Field>
        <Field label="Lead time in days" htmlFor="pl-lead" hint="Days from order to arrival. Suggested buys use it for the due date; blank means 21." error={errors.leadDays}>
          <Input id="pl-lead" inputMode="numeric" value={leadDays} onChange={(e) => setLeadDays(e.target.value)} />
        </Field>
      </div>
      <div className="flex gap-2">
        <Button type="submit">Save rate</Button>
        <Button variant="outline" asChild>
          <Link href={back}>Cancel</Link>
        </Button>
      </div>
    </form>
  );
}
