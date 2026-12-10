"use client";

import { SUPPLIER_KINDS, SupplierSchema, type Supplier } from "@enzi/domain";
import { Button, EmptyState, Field, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, toast } from "@enzi/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { useLogActivity } from "@/src/data/activity";
import { useSession } from "@/src/data/session";
import { ReadOnlyNotice } from "../read-only";
import { PageHeader } from "@/src/shell/page-header";
import { supplierHooks } from "./data";
import { recordHref } from "@/src/shell/links";

const FormSchema = SupplierSchema.omit({ id: true, createdAt: true, updatedAt: true });

export function SupplierForm({ id }: { id?: string }) {
  const { data: existing, isPending } = supplierHooks.useOne(id);
  const { can } = useSession();
  if (!can("supplier.manage")) return <ReadOnlyNotice back={{ label: "Back to suppliers", href: "/buying/suppliers" }} />;
  if (id && isPending) return <PageHeader eyebrow="Buying" title="Edit supplier" />;
  if (id && !existing) {
    return <EmptyState title="We could not find this supplier." action={<Link href="/buying/suppliers" className="text-sm font-medium text-primary-text underline">Back to suppliers</Link>} />;
  }
  return <FormBody existing={existing ?? undefined} />;
}

function FormBody({ existing }: { existing?: Supplier }) {
  const router = useRouter();
  const { user } = useSession();
  const create = supplierHooks.useCreate();
  const update = supplierHooks.useUpdate();
  const log = useLogActivity();
  const first = existing?.contacts[0];

  const [name, setName] = useState(existing?.name ?? "");
  const [kind, setKind] = useState<Supplier["kind"]>(existing?.kind ?? "mill");
  const [country, setCountry] = useState(existing?.country ?? "");
  const [currency, setCurrency] = useState(existing?.currency ?? "INR");
  const [paymentTerms, setPaymentTerms] = useState(existing?.paymentTerms ?? "");
  const [rating, setRating] = useState(String(existing?.rating ?? 3));
  const [contactName, setContactName] = useState(first?.name ?? "");
  const [email, setEmail] = useState(first?.email ?? "");
  const [phone, setPhone] = useState(first?.phone ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = FormSchema.safeParse({
      name: name.trim(),
      kind,
      country: country.trim(),
      currency: currency.trim().toUpperCase(),
      paymentTerms: paymentTerms.trim(),
      rating: Number(rating),
      contacts: [
        ...(contactName.trim() ? [{ name: contactName.trim(), email: email.trim() || undefined, phone: phone.trim() || undefined }] : []),
        ...(existing?.contacts.slice(1) ?? []),
      ],
      status: existing?.status ?? "active",
      holdReason: existing?.holdReason,
    });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0])] ??= issue.message;
      setErrors(next);
      return;
    }
    setErrors({});
    if (existing) {
      await update.mutateAsync({ id: existing.id, patch: parsed.data });
      await log({ recordType: "supplier", recordId: existing.id, by: user.name, text: "Edited the supplier details" });
      toast(`${parsed.data.name} is saved.`);
      router.push(recordHref("suppliers", existing.id));
    } else {
      const row = await create.mutateAsync(parsed.data);
      await log({ recordType: "supplier", recordId: row.id, by: user.name, text: `Added ${row.name} as a supplier` });
      toast(`${row.name} is added to your suppliers.`);
      router.push(recordHref("suppliers", row.id));
    }
  };

  const back = existing ? recordHref("suppliers", existing.id) : "/buying/suppliers";

  return (
    <form onSubmit={submit} noValidate className="flex max-w-2xl flex-col gap-6">
      <PageHeader
        eyebrow="Buying"
        title={existing ? `Edit ${existing.name}` : "New supplier"}
        subtitle={existing ? "Change what we know about them." : "Add someone we buy from."}
        back={{ label: existing ? existing.name : "Buying · Suppliers", href: back }}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Supplier name" htmlFor="s-name" error={errors.name} className="sm:col-span-2">
          <Input id="s-name" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="What they supply" htmlFor="s-kind">
          <Select value={kind} onValueChange={(v) => setKind(v as Supplier["kind"])}>
            <SelectTrigger id="s-kind">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SUPPLIER_KINDS.map((k) => (
                <SelectItem key={k} value={k} className="capitalize">
                  {k}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Country" htmlFor="s-country" error={errors.country}>
          <Input id="s-country" value={country} onChange={(e) => setCountry(e.target.value)} />
        </Field>
        <Field label="Currency they bill in" htmlFor="s-currency" hint="Three letters, like INR or USD." error={errors.currency}>
          <Input id="s-currency" value={currency} onChange={(e) => setCurrency(e.target.value)} />
        </Field>
        <Field label="Payment terms" htmlFor="s-terms" hint="For example Net 45 days." error={errors.paymentTerms}>
          <Input id="s-terms" value={paymentTerms} onChange={(e) => setPaymentTerms(e.target.value)} />
        </Field>
        <Field label="Rating from 1 to 5" htmlFor="s-rating" error={errors.rating}>
          <Input id="s-rating" type="number" min={1} max={5} value={rating} onChange={(e) => setRating(e.target.value)} />
        </Field>
        <Field label="Main contact" htmlFor="s-contact">
          <Input id="s-contact" value={contactName} onChange={(e) => setContactName(e.target.value)} />
        </Field>
        <Field label="Contact email" htmlFor="s-email">
          <Input id="s-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Contact phone" htmlFor="s-phone">
          <Input id="s-phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </Field>
      </div>
      <div className="flex gap-2">
        <Button type="submit">Save supplier</Button>
        <Button variant="outline" asChild>
          <Link href={back}>Cancel</Link>
        </Button>
      </div>
    </form>
  );
}
