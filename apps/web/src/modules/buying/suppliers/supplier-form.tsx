"use client";

import { localToday } from "@enzi/domain/dates";
import { SUPPLIER_KINDS, SupplierInputBaseSchema, type Supplier } from "@enzi/domain";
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

const FormSchema = SupplierInputBaseSchema.omit({ id: true, createdAt: true, updatedAt: true });

type ContactRow = { name: string; role: string; email: string; phone: string };
const blankContact = (): ContactRow => ({ name: "", role: "", email: "", phone: "" });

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

  const [name, setName] = useState(existing?.name ?? "");
  const [kind, setKind] = useState<Supplier["kind"]>(existing?.kind ?? "mill");
  const [country, setCountry] = useState(existing?.country ?? "");
  const [currency, setCurrency] = useState(existing?.currency ?? "INR");
  const [paymentTerms, setPaymentTerms] = useState(existing?.paymentTerms ?? "");
  const [rating, setRating] = useState(String(existing?.rating ?? 3));
  const [contacts, setContacts] = useState<ContactRow[]>(
    existing?.contacts.length ? existing.contacts.map((c) => ({ name: c.name, role: c.role ?? "", email: c.email ?? "", phone: c.phone ?? "" })) : [blankContact()],
  );
  const setContact = (i: number, patch: Partial<ContactRow>) => setContacts((cs) => cs.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  const a = existing?.address;
  const [line1, setLine1] = useState(a?.line1 ?? "");
  const [line2, setLine2] = useState(a?.line2 ?? "");
  const [city, setCity] = useState(a?.city ?? "");
  const [state, setState] = useState(a?.state ?? "");
  const [pin, setPin] = useState(a?.pin ?? "");
  const [gstin, setGstin] = useState(existing?.gstin ?? "");
  const [pan, setPan] = useState(existing?.pan ?? "");
  const [msme, setMsme] = useState<string>(existing?.msme ?? "");
  const [udyam, setUdyam] = useState(existing?.udyam ?? "");
  const [accountName, setAccountName] = useState(existing?.bank?.accountName ?? "");
  const [accountNo, setAccountNo] = useState(existing?.bank?.accountNo ?? "");
  const [ifsc, setIfsc] = useState(existing?.bank?.ifsc ?? "");
  const [swift, setSwift] = useState(existing?.bank?.swift ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});

  const india = country.trim().toLowerCase() === "india";
  const needsUdyam = india && (msme === "micro" || msme === "small" || msme === "medium");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = FormSchema.safeParse({
      name: name.trim(),
      kind,
      country: country.trim(),
      currency: currency.trim().toUpperCase(),
      paymentTerms: paymentTerms.trim(),
      rating: Number(rating),
      contacts: contacts
        .filter((c) => c.name.trim() || c.role.trim() || c.email.trim() || c.phone.trim())
        .map((c) => ({ name: c.name.trim(), role: c.role.trim() || undefined, email: c.email.trim() || undefined, phone: c.phone.trim() || undefined })),
      address: line1.trim() || line2.trim() || city.trim() || state.trim() || pin.trim()
        ? { line1: line1.trim(), line2: line2.trim() || undefined, city: city.trim(), state: state.trim() || undefined, pin: pin.trim() || undefined, country: country.trim() }
        : undefined,
      gstin: gstin.trim().toUpperCase() || undefined,
      pan: pan.trim().toUpperCase() || undefined,
      msme: india && msme ? (msme as Supplier["msme"]) : undefined,
      // A blank Udyam goes in as "" so the schema gives the "Enter the Udyam registration number." sentence.
      udyam: needsUdyam ? udyam.trim() : undefined,
      bank: accountName.trim() || accountNo.trim() || ifsc.trim() || swift.trim()
        ? { ...existing?.bank, accountName: accountName.trim(), accountNo: accountNo.trim(), ifsc: ifsc.trim().toUpperCase() || undefined, swift: swift.trim().toUpperCase() || undefined }
        : undefined,
      status: existing?.status ?? "active",
      holdReason: existing?.holdReason,
    });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[issue.path.join(".")] ??= issue.message;
      setErrors(next);
      return;
    }
    setErrors({});
    if (existing) {
      const was = existing.bank;
      const now = parsed.data.bank;
      const changed = was?.accountName !== now?.accountName || was?.accountNo !== now?.accountNo || was?.ifsc !== now?.ifsc || was?.swift !== now?.swift;
      const patch = changed && now ? { ...parsed.data, bank: { ...now, changedBy: user.id, changedAt: localToday(), verifiedBy: undefined, verifiedAt: undefined } } : parsed.data;
      await update.mutateAsync({ id: existing.id, patch });
      await log({ recordType: "supplier", recordId: existing.id, by: user.name, text: "Edited the supplier details" });
      toast(`${parsed.data.name} is saved.`);
      router.push(recordHref("suppliers", existing.id));
    } else {
      const bank = parsed.data.bank && { ...parsed.data.bank, changedBy: user.id, changedAt: localToday() };
      const row = await create.mutateAsync({ ...parsed.data, bank, onboarding: "pending" });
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
      </div>
      <section aria-labelledby="s-contacts" className="flex flex-col gap-3">
        <h2 id="s-contacts" className="font-display text-base font-semibold">Contacts</h2>
        {contacts.map((c, i) => (
          <div key={i} className="grid gap-3 rounded-md border border-border p-3 sm:grid-cols-2">
            <Field label={i === 0 ? "Main contact" : `Contact ${i + 1}`} htmlFor={`s-contact-${i}`} error={errors[`contacts.${i}.name`]}>
              <Input id={`s-contact-${i}`} value={c.name} onChange={(e) => setContact(i, { name: e.target.value })} />
            </Field>
            <Field label={`Role ${i + 1}`} htmlFor={`s-role-${i}`}>
              <Input id={`s-role-${i}`} value={c.role} onChange={(e) => setContact(i, { role: e.target.value })} />
            </Field>
            <Field label={`Contact email ${i + 1}`} htmlFor={`s-email-${i}`} error={errors[`contacts.${i}.email`]}>
              <Input id={`s-email-${i}`} type="email" value={c.email} onChange={(e) => setContact(i, { email: e.target.value })} />
            </Field>
            <Field label={`Contact phone ${i + 1}`} htmlFor={`s-phone-${i}`}>
              <Input id={`s-phone-${i}`} value={c.phone} onChange={(e) => setContact(i, { phone: e.target.value })} />
            </Field>
            {contacts.length > 1 && (
              <Button type="button" variant="outline" className="w-fit" onClick={() => setContacts((cs) => cs.filter((_, j) => j !== i))}>
                Remove contact {i + 1}
              </Button>
            )}
          </div>
        ))}
        <Button type="button" variant="outline" className="w-fit" onClick={() => setContacts((cs) => [...cs, blankContact()])}>
          Add a contact
        </Button>
      </section>
      <section aria-labelledby="s-address" className="flex flex-col gap-3">
        <h2 id="s-address" className="font-display text-base font-semibold">Address</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Address line 1" htmlFor="s-line1" error={errors["address.line1"]} className="sm:col-span-2">
            <Input id="s-line1" value={line1} onChange={(e) => setLine1(e.target.value)} />
          </Field>
          <Field label="Address line 2" htmlFor="s-line2" className="sm:col-span-2">
            <Input id="s-line2" value={line2} onChange={(e) => setLine2(e.target.value)} />
          </Field>
          <Field label="City" htmlFor="s-city" error={errors["address.city"]}>
            <Input id="s-city" value={city} onChange={(e) => setCity(e.target.value)} />
          </Field>
          <Field label="State" htmlFor="s-state">
            <Input id="s-state" value={state} onChange={(e) => setState(e.target.value)} />
          </Field>
          <Field label="PIN or postal code" htmlFor="s-pin">
            <Input id="s-pin" value={pin} onChange={(e) => setPin(e.target.value)} />
          </Field>
        </div>
      </section>
      <section aria-labelledby="s-pay" className="flex flex-col gap-3">
        <h2 id="s-pay" className="font-display text-base font-semibold">Payments and tax</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="GSTIN" htmlFor="s-gstin" hint="Indian suppliers only." error={errors.gstin}>
            <Input id="s-gstin" value={gstin} onChange={(e) => setGstin(e.target.value)} />
          </Field>
          <Field label="PAN" htmlFor="s-pan" error={errors.pan}>
            <Input id="s-pan" value={pan} onChange={(e) => setPan(e.target.value)} />
          </Field>
          {india && (
            <Field label="MSME status" htmlFor="s-msme" error={errors.msme}>
              <Select value={msme} onValueChange={setMsme}>
                <SelectTrigger id="s-msme">
                  <SelectValue placeholder="Choose" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="no">Not an MSME</SelectItem>
                  <SelectItem value="micro">Micro</SelectItem>
                  <SelectItem value="small">Small</SelectItem>
                  <SelectItem value="medium">Medium</SelectItem>
                </SelectContent>
              </Select>
            </Field>
          )}
          {needsUdyam && (
            <Field label="Udyam number" htmlFor="s-udyam" hint="Like UDYAM-MH-19-0012345." error={errors.udyam}>
              <Input id="s-udyam" value={udyam} onChange={(e) => setUdyam(e.target.value)} />
            </Field>
          )}
          <Field label="Bank account name" htmlFor="s-bank-name" error={errors["bank.accountName"]}>
            <Input id="s-bank-name" value={accountName} onChange={(e) => setAccountName(e.target.value)} />
          </Field>
          <Field label="Bank account number" htmlFor="s-bank-no" error={errors["bank.accountNo"]}>
            <Input id="s-bank-no" value={accountNo} onChange={(e) => setAccountNo(e.target.value)} />
          </Field>
          <Field label="IFSC" htmlFor="s-ifsc" hint="Indian suppliers. Enter an IFSC or a SWIFT code." error={errors["bank.ifsc"]}>
            <Input id="s-ifsc" value={ifsc} onChange={(e) => setIfsc(e.target.value)} />
          </Field>
          <Field label="SWIFT code" htmlFor="s-swift" hint="Foreign suppliers." error={errors["bank.swift"]}>
            <Input id="s-swift" value={swift} onChange={(e) => setSwift(e.target.value)} />
          </Field>
        </div>
      </section>
      <div className="flex gap-2">
        <Button type="submit">Save supplier</Button>
        <Button variant="outline" asChild>
          <Link href={back}>Cancel</Link>
        </Button>
      </div>
    </form>
  );
}
