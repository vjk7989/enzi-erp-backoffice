"use client";

import type { BusinessCustomer, Place } from "@enzi/domain/sales/business";
import { normalisePhone } from "@enzi/domain/sales/customer";
import { STATE_ABBRS, STATE_NAMES, type StateAbbr } from "@enzi/domain/sales/gst";
import { Field, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, toast } from "@enzi/ui";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useSession } from "@/src/data/session";
import { FormScreen } from "@/src/shell/form-screen";
import { recordHref } from "@/src/shell/links";
import { RecordGate } from "@/src/shell/record-gate";
import { toastFailure } from "@/src/shell/toast-failure";
import { businessHooks, useSaveBusiness } from "./data";

const LIST = "/selling/business-customers";
type PlaceText = Record<keyof Place, string>;
const placeText = (p?: Place): PlaceText => ({ line: p?.line ?? "", city: p?.city ?? "", stateCode: p?.stateCode ?? "", pin: p?.pin ?? "" });
const place = (p: PlaceText): Place => ({ line: p.line.trim(), city: p.city.trim(), stateCode: p.stateCode as StateAbbr, pin: p.pin.trim() });

export function BusinessCustomerForm({ id }: { id?: string }) {
  const { data: existing, isPending } = businessHooks.useOne(id);
  const { can } = useSession();
  return (
    <RecordGate
      allowed={can("customer.manage") || (!!id && can("money.post"))}
      id={id}
      isPending={isPending}
      record={existing}
      noun="business customer"
      back={{ label: "Back to business customers", href: LIST }}
      loading={{ eyebrow: "Selling", title: "Edit business customer" }}
      readOnlyText="Customer service, store managers and the founder keep this list."
    >
      {(record) => <FormBody existing={record} />}
    </RecordGate>
  );
}

function PlaceFields({ name, value, onChange, disabled }: { name: "Billing" | "Delivery"; value: PlaceText; onChange: (p: PlaceText) => void; disabled: boolean }) {
  const id = name.toLowerCase();
  const set = (patch: Partial<PlaceText>) => onChange({ ...value, ...patch });
  return (
    <section aria-labelledby={`bc-${id}`} className="flex flex-col gap-3">
      <h2 id={`bc-${id}`} className="font-display text-base font-semibold">{name} address</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={`${name} street and area`} htmlFor={`bc-${id}-line`} className="sm:col-span-2">
          <Input id={`bc-${id}-line`} disabled={disabled} value={value.line} onChange={(e) => set({ line: e.target.value })} />
        </Field>
        <Field label={`${name} city`} htmlFor={`bc-${id}-city`}>
          <Input id={`bc-${id}-city`} disabled={disabled} value={value.city} onChange={(e) => set({ city: e.target.value })} />
        </Field>
        <Field label={`${name} state`} htmlFor={`bc-${id}-state`}>
          <Select value={value.stateCode} disabled={disabled} onValueChange={(v) => set({ stateCode: v })}>
            <SelectTrigger id={`bc-${id}-state`}>
              <SelectValue placeholder="Choose" />
            </SelectTrigger>
            <SelectContent>
              {STATE_ABBRS.map((s) => (
                <SelectItem key={s} value={s}>
                  {STATE_NAMES[s]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label={`${name} PIN code`} htmlFor={`bc-${id}-pin`}>
          <Input id={`bc-${id}-pin`} inputMode="numeric" disabled={disabled} value={value.pin} onChange={(e) => set({ pin: e.target.value })} />
        </Field>
      </div>
    </section>
  );
}

function FormBody({ existing }: { existing?: BusinessCustomer }) {
  const router = useRouter();
  const { user, can } = useSession();
  const save = useSaveBusiness();
  const details = can("customer.manage");
  const terms = can("money.post");
  const [v, setV] = useState({
    name: existing?.name ?? "",
    phone: existing?.phone ?? "",
    contact: existing?.contact ?? "",
    email: existing?.email ?? "",
    gstin: existing?.gstin ?? "",
    termsDays: String(existing?.termsDays ?? 0),
    creditLimit: String(existing?.creditLimit ?? 0),
  });
  const [billing, setBilling] = useState(() => placeText(existing?.billing));
  const [delivery, setDelivery] = useState(() => placeText(existing?.delivery));
  const [error, setError] = useState("");
  /** What the form showed when it was opened; only what differs from this is saved over the record. */
  const [opened] = useState(() => ({ v, billing, delivery }));

  const field = (key: keyof typeof v, allowed = details) => ({
    id: `bc-${key}`,
    value: v[key],
    disabled: !allowed,
    onChange: (e: { target: { value: string } }) => setV((cur) => ({ ...cur, [key]: e.target.value })),
  });

  const read = ({ v, billing, delivery }: typeof opened) => ({
    name: v.name.trim(),
    phone: normalisePhone(v.phone) ?? v.phone,
    contact: v.contact.trim() || undefined,
    email: v.email.trim() || undefined,
    gstin: v.gstin.trim().toUpperCase() || undefined,
    billing: place(billing),
    delivery: place(delivery),
    // an emptied box is not zero
    termsDays: Number(v.termsDays.trim() || NaN),
    creditLimit: Number(v.creditLimit.replaceAll(",", "").trim() || NaN),
  });

  const submit = async () => {
    setError("");
    try {
      const result = await save(
        existing?.id,
        (before) => {
          const typed = read({ v, billing, delivery });
          if (!before) return { ...typed, active: true };
          const was = read(opened);
          const changed = (Object.keys(typed) as (keyof typeof typed)[]).filter((k) => JSON.stringify(typed[k]) !== JSON.stringify(was[k]));
          const { id: _id, createdAt: _c, updatedAt: _u, history: _h, ...stored } = before;
          return { ...stored, ...(Object.fromEntries(changed.map((k) => [k, typed[k]])) as Partial<typeof typed>) };
        },
        user,
      );
      if (!result.ok) return setError(result.error);
      toast(`${result.row.name} is saved.`);
      router.push(recordHref("business-customers", result.row.id));
    } catch (e) {
      toastFailure(e);
    }
  };

  const back = existing ? recordHref("business-customers", existing.id) : LIST;

  return (
    <FormScreen
      eyebrow="Selling"
      title={existing ? `Edit ${existing.name}` : "New business customer"}
      subtitle={existing ? "Change what we know about them." : "Add a business that buys from us."}
      back={{ label: existing ? existing.name : "Selling · Business customers", href: back }}
      onSubmit={submit}
      submitLabel="Save customer"
      cancelHref={back}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Business name" htmlFor="bc-name" className="sm:col-span-2">
          <Input {...field("name")} />
        </Field>
        <Field label="Mobile number" htmlFor="bc-phone">
          <Input type="tel" {...field("phone")} />
        </Field>
        <Field label="Contact person" htmlFor="bc-contact">
          <Input {...field("contact")} />
        </Field>
        <Field label="Email" htmlFor="bc-email">
          <Input type="email" {...field("email")} />
        </Field>
        <Field label="GSTIN" htmlFor="bc-gstin" hint="Leave empty if they have none. A branch in another state is a separate customer.">
          <Input {...field("gstin")} />
        </Field>
      </div>
      <PlaceFields name="Billing" value={billing} onChange={setBilling} disabled={!details} />
      <PlaceFields name="Delivery" value={delivery} onChange={setDelivery} disabled={!details} />
      <section aria-labelledby="bc-terms" className="flex flex-col gap-3">
        <h2 id="bc-terms" className="font-display text-base font-semibold">Payment terms</h2>
        <p className="text-sm text-muted-foreground">0 days and a limit of 0 mean they pay first. Only finance and the founder change these.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Days to pay" htmlFor="bc-termsDays">
            <Input inputMode="numeric" {...field("termsDays", terms)} />
          </Field>
          <Field label="Credit limit (₹)" htmlFor="bc-creditLimit">
            <Input inputMode="decimal" {...field("creditLimit", terms)} />
          </Field>
        </div>
      </section>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </FormScreen>
  );
}
