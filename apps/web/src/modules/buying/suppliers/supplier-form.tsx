"use client";

import { localToday } from "@enzi/domain/dates";
import { isIndia, TDS_SECTION_CODES, TDS_SECTIONS } from "@enzi/domain/finance/tds";
import { SUPPLIER_KINDS, SupplierInputBaseSchema, type Supplier } from "@enzi/domain";
import { Button, Field, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, toast } from "@enzi/ui";
import { useRouter } from "next/navigation";
import { useLogActivity } from "@/src/data/activity";
import { useSession } from "@/src/data/session";
import { FormScreen } from "@/src/shell/form-screen";
import { RecordGate } from "@/src/shell/record-gate";
import { useZodForm } from "@/src/shell/use-zod-form";
import { supplierHooks } from "./data";
import { recordHref } from "@/src/shell/links";

const FormSchema = SupplierInputBaseSchema.omit({ id: true, createdAt: true, updatedAt: true });

type ContactRow = { name: string; role: string; email: string; phone: string };
const blankContact = (): ContactRow => ({ name: "", role: "", email: "", phone: "" });

export function SupplierForm({ id }: { id?: string }) {
  const { data: existing, isPending } = supplierHooks.useOne(id);
  const { can } = useSession();
  return (
    <RecordGate
      allowed={can("supplier.manage")}
      id={id}
      isPending={isPending}
      record={existing}
      noun="supplier"
      back={{ label: "Back to suppliers", href: "/buying/suppliers" }}
      loading={{ eyebrow: "Buying", title: "Edit supplier" }}
    >
      {(record) => <FormBody existing={record} />}
    </RecordGate>
  );
}

function FormBody({ existing }: { existing?: Supplier }) {
  const router = useRouter();
  const { user } = useSession();
  const create = supplierHooks.useCreate();
  const update = supplierHooks.useUpdate();
  const log = useLogActivity();

  const a = existing?.address;
  const f = useZodForm(FormSchema, {
    name: existing?.name ?? "",
    kind: existing?.kind ?? ("mill" as Supplier["kind"]),
    country: existing?.country ?? "",
    currency: existing?.currency ?? "INR",
    paymentTerms: existing?.paymentTerms ?? "",
    rating: String(existing?.rating ?? 3),
    contacts: existing?.contacts.length ? existing.contacts.map((c) => ({ name: c.name, role: c.role ?? "", email: c.email ?? "", phone: c.phone ?? "" })) : [blankContact()],
    line1: a?.line1 ?? "",
    line2: a?.line2 ?? "",
    city: a?.city ?? "",
    state: a?.state ?? "",
    pin: a?.pin ?? "",
    gstin: existing?.gstin ?? "",
    pan: existing?.pan ?? "",
    msme: existing?.msme ?? "",
    udyam: existing?.udyam ?? "",
    tdsSection: existing?.tdsSection ?? "none",
    accountName: existing?.bank?.accountName ?? "",
    accountNo: existing?.bank?.accountNo ?? "",
    ifsc: existing?.bank?.ifsc ?? "",
    swift: existing?.bank?.swift ?? "",
  });
  const { contacts, country, msme } = f.values;
  const setContact = (i: number, patch: Partial<ContactRow>) => f.set("contacts", contacts.map((c, j) => (j === i ? { ...c, ...patch } : c)));

  const india = isIndia(country);
  const needsUdyam = india && (msme === "micro" || msme === "small" || msme === "medium");

  const submit = async () => {
    const data = f.parse((v) => ({
      name: v.name.trim(),
      kind: v.kind,
      country: v.country.trim(),
      currency: v.currency.trim().toUpperCase(),
      paymentTerms: v.paymentTerms.trim(),
      rating: Number(v.rating),
      contacts: v.contacts
        .filter((c) => c.name.trim() || c.role.trim() || c.email.trim() || c.phone.trim())
        .map((c) => ({ name: c.name.trim(), role: c.role.trim() || undefined, email: c.email.trim() || undefined, phone: c.phone.trim() || undefined })),
      address: v.line1.trim() || v.line2.trim() || v.city.trim() || v.state.trim() || v.pin.trim()
        ? { line1: v.line1.trim(), line2: v.line2.trim() || undefined, city: v.city.trim(), state: v.state.trim() || undefined, pin: v.pin.trim() || undefined, country: v.country.trim() }
        : undefined,
      gstin: v.gstin.trim().toUpperCase() || undefined,
      pan: v.pan.trim().toUpperCase() || undefined,
      msme: india && v.msme ? (v.msme as Supplier["msme"]) : undefined,
      // A blank Udyam goes in as "" so the schema gives the "Enter the Udyam registration number." sentence.
      udyam: needsUdyam ? v.udyam.trim() : undefined,
      tdsSection: india && v.tdsSection !== "none" ? (v.tdsSection as Supplier["tdsSection"]) : undefined,
      bank: v.accountName.trim() || v.accountNo.trim() || v.ifsc.trim() || v.swift.trim()
        ? { ...existing?.bank, accountName: v.accountName.trim(), accountNo: v.accountNo.trim(), ifsc: v.ifsc.trim().toUpperCase() || undefined, swift: v.swift.trim().toUpperCase() || undefined }
        : undefined,
      status: existing?.status ?? "active",
      holdReason: existing?.holdReason,
    }));
    if (!data) return;
    if (existing) {
      const was = existing.bank;
      const now = data.bank;
      const changed = was?.accountName !== now?.accountName || was?.accountNo !== now?.accountNo || was?.ifsc !== now?.ifsc || was?.swift !== now?.swift;
      const patch = changed && now ? { ...data, bank: { ...now, changedBy: user.id, changedAt: localToday(), verifiedBy: undefined, verifiedAt: undefined } } : data;
      await update.mutateAsync({ id: existing.id, patch });
      await log({ recordType: "supplier", recordId: existing.id, by: user.name, text: "Edited the supplier details" });
      toast(`${data.name} is saved.`);
      router.push(recordHref("suppliers", existing.id));
    } else {
      const bank = data.bank && { ...data.bank, changedBy: user.id, changedAt: localToday() };
      const row = await create.mutateAsync({ ...data, bank, onboarding: "pending" });
      await log({ recordType: "supplier", recordId: row.id, by: user.name, text: `Added ${row.name} as a supplier` });
      toast(`${row.name} is added to your suppliers.`);
      router.push(recordHref("suppliers", row.id));
    }
  };

  const back = existing ? recordHref("suppliers", existing.id) : "/buying/suppliers";

  return (
    <FormScreen
      eyebrow="Buying"
      title={existing ? `Edit ${existing.name}` : "New supplier"}
      subtitle={existing ? "Change what we know about them." : "Add someone we buy from."}
      back={{ label: existing ? existing.name : "Buying · Suppliers", href: back }}
      onSubmit={submit}
      submitLabel="Save supplier"
      cancelHref={back}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Supplier name" htmlFor="s-name" error={f.errors.name} className="sm:col-span-2">
          <Input id="s-name" {...f.field("name")} />
        </Field>
        <Field label="What they supply" htmlFor="s-kind">
          <Select value={f.values.kind} onValueChange={(v) => f.set("kind", v as Supplier["kind"])}>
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
        <Field label="Country" htmlFor="s-country" error={f.errors.country}>
          <Input id="s-country" {...f.field("country")} />
        </Field>
        <Field label="Currency they bill in" htmlFor="s-currency" hint="Three letters, like INR or USD." error={f.errors.currency}>
          <Input id="s-currency" {...f.field("currency")} />
        </Field>
        <Field label="Payment terms" htmlFor="s-terms" hint="For example Net 45 days." error={f.errors.paymentTerms}>
          <Input id="s-terms" {...f.field("paymentTerms")} />
        </Field>
        <Field label="Rating from 1 to 5" htmlFor="s-rating" error={f.errors.rating}>
          <Input id="s-rating" type="number" min={1} max={5} {...f.field("rating")} />
        </Field>
      </div>
      <section aria-labelledby="s-contacts" className="flex flex-col gap-3">
        <h2 id="s-contacts" className="font-display text-base font-semibold">Contacts</h2>
        {f.values.contacts.map((c, i) => (
          <div key={i} className="grid gap-3 rounded-md border border-border p-3 sm:grid-cols-2">
            <Field label={i === 0 ? "Main contact" : `Contact ${i + 1}`} htmlFor={`s-contact-${i}`} error={f.errors[`contacts.${i}.name`]}>
              <Input id={`s-contact-${i}`} value={c.name} onChange={(e) => setContact(i, { name: e.target.value })} />
            </Field>
            <Field label={`Role ${i + 1}`} htmlFor={`s-role-${i}`}>
              <Input id={`s-role-${i}`} value={c.role} onChange={(e) => setContact(i, { role: e.target.value })} />
            </Field>
            <Field label={`Contact email ${i + 1}`} htmlFor={`s-email-${i}`} error={f.errors[`contacts.${i}.email`]}>
              <Input id={`s-email-${i}`} type="email" value={c.email} onChange={(e) => setContact(i, { email: e.target.value })} />
            </Field>
            <Field label={`Contact phone ${i + 1}`} htmlFor={`s-phone-${i}`}>
              <Input id={`s-phone-${i}`} value={c.phone} onChange={(e) => setContact(i, { phone: e.target.value })} />
            </Field>
            {f.values.contacts.length > 1 && (
              <Button type="button" variant="outline" className="w-fit" onClick={() => f.set("contacts", f.values.contacts.filter((_, j) => j !== i))}>
                Remove contact {i + 1}
              </Button>
            )}
          </div>
        ))}
        <Button type="button" variant="outline" className="w-fit" onClick={() => f.set("contacts", [...f.values.contacts, blankContact()])}>
          Add a contact
        </Button>
      </section>
      <section aria-labelledby="s-address" className="flex flex-col gap-3">
        <h2 id="s-address" className="font-display text-base font-semibold">Address</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Address line 1" htmlFor="s-line1" error={f.errors["address.line1"]} className="sm:col-span-2">
            <Input id="s-line1" {...f.field("line1")} />
          </Field>
          <Field label="Address line 2" htmlFor="s-line2" className="sm:col-span-2">
            <Input id="s-line2" {...f.field("line2")} />
          </Field>
          <Field label="City" htmlFor="s-city" error={f.errors["address.city"]}>
            <Input id="s-city" {...f.field("city")} />
          </Field>
          <Field label="State" htmlFor="s-state">
            <Input id="s-state" {...f.field("state")} />
          </Field>
          <Field label="PIN or postal code" htmlFor="s-pin">
            <Input id="s-pin" {...f.field("pin")} />
          </Field>
        </div>
      </section>
      <section aria-labelledby="s-pay" className="flex flex-col gap-3">
        <h2 id="s-pay" className="font-display text-base font-semibold">Payments and tax</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="GSTIN" htmlFor="s-gstin" hint="Indian suppliers only." error={f.errors.gstin}>
            <Input id="s-gstin" {...f.field("gstin")} />
          </Field>
          <Field label="PAN" htmlFor="s-pan" error={f.errors.pan}>
            <Input id="s-pan" {...f.field("pan")} />
          </Field>
          {india && (
            <Field label="MSME status" htmlFor="s-msme" error={f.errors.msme}>
              <Select value={f.values.msme} onValueChange={(v) => f.set("msme", v)}>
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
            <Field label="Udyam number" htmlFor="s-udyam" hint="Like UDYAM-MH-19-0012345." error={f.errors.udyam}>
              <Input id="s-udyam" {...f.field("udyam")} />
            </Field>
          )}
          {india && (
            <Field label="TDS section" htmlFor="s-tds" error={f.errors.tdsSection}>
              <Select value={f.values.tdsSection} onValueChange={(v) => f.set("tdsSection", v)}>
                <SelectTrigger id="s-tds">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">None</SelectItem>
                  {TDS_SECTION_CODES.map((code) => (
                    <SelectItem key={code} value={code}>
                      {TDS_SECTIONS[code].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}
          <Field label="Bank account name" htmlFor="s-bank-name" error={f.errors["bank.accountName"]}>
            <Input id="s-bank-name" {...f.field("accountName")} />
          </Field>
          <Field label="Bank account number" htmlFor="s-bank-no" error={f.errors["bank.accountNo"]}>
            <Input id="s-bank-no" {...f.field("accountNo")} />
          </Field>
          <Field label="IFSC" htmlFor="s-ifsc" hint="Indian suppliers. Enter an IFSC or a SWIFT code." error={f.errors["bank.ifsc"]}>
            <Input id="s-ifsc" {...f.field("ifsc")} />
          </Field>
          <Field label="SWIFT code" htmlFor="s-swift" hint="Foreign suppliers." error={f.errors["bank.swift"]}>
            <Input id="s-swift" {...f.field("swift")} />
          </Field>
        </div>
      </section>
    </FormScreen>
  );
}
