"use client";

import { BankAccountSchema, type BankAccount } from "@enzi/domain/finance/bank-account";
import { Field, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, toast } from "@enzi/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { z } from "zod";

import { useSession } from "@/src/data/session";
import { FormScreen } from "@/src/shell/form-screen";
import { RecordGate } from "@/src/shell/record-gate";
import { useZodForm } from "@/src/shell/use-zod-form";

import { useMasters } from "../../buying/masters";
import { journalHooks } from "../data";
import { bankHooks, HAS_ENTRIES, hasEntries, MAIN_CODE, saveBankAccount } from "./data";
import { lineHooks } from "./lines";

const back = { label: "Money · Bank and cash", href: "/money/bank" };

const FormSchema = BankAccountSchema.pick({ name: true, companyId: true, kind: true, bankName: true, last4: true }).extend({
  startOn: z.iso.date("Choose the start date."),
});

/** Money › Bank and cash › New, or Edit when `id` is given. */
export function BankForm({ id }: { id?: string }) {
  const { can } = useSession();
  const q = bankHooks.useOne(id);
  return (
    <RecordGate
      allowed={can("money.post")}
      id={id}
      isPending={q.isPending}
      record={q.data}
      noun="bank account"
      back={back}
      readOnlyText="Only finance or the founder can change bank accounts."
    >
      {(record) => <Fields record={record} />}
    </RecordGate>
  );
}

function Fields({ record }: { record?: BankAccount }) {
  const { user } = useSession();
  const router = useRouter();
  const qc = useQueryClient();
  const { companies } = useMasters();
  const [pending, setPending] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const { values, set, field, errors, parse } = useZodForm(FormSchema, {
    name: record?.name ?? "",
    companyId: record?.companyId ?? "co-in",
    kind: record?.kind ?? ("bank" as BankAccount["kind"]),
    bankName: record?.bankName ?? "",
    last4: record?.last4 ?? "",
    startOn: record?.startOn ?? "",
  });

  const main = record?.ledgerCode === MAIN_CODE;
  const lines = lineHooks.useList({ filters: { accountId: record?.id }, pageSize: 1 });
  // A new account has no id to filter by, so it must not count other accounts' lines.
  const imported = record !== undefined && (lines.data?.total ?? 0) > 0;
  const locked = "A statement has been imported, so this cannot change.";
  const journals = journalHooks.useList({ pageSize: 10_000 });
  const booked = record !== undefined && hasEntries(record, journals.data?.items ?? []);
  const companyHint = main ? "The main bank account stays with its company." : imported ? locked : booked ? HAS_ENTRIES : undefined;

  const save = async () => {
    const data = parse((v) => ({ ...v, bankName: v.bankName.trim() || undefined, last4: v.last4.trim() }));
    if (!data) return;
    setPending(true);
    try {
      const res = await saveBankAccount(data, { user, at: new Date().toISOString() }, record?.id);
      if (!res.ok) return void setRefusal(res.error);
      await Promise.all(["bank-accounts", "money-accounts"].map((key) => qc.invalidateQueries({ queryKey: [key] })));
      toast(`${res.account.name} is saved.`);
      router.push(back.href);
    } finally {
      setPending(false);
    }
  };

  return (
    <FormScreen
      eyebrow="Money"
      title={record ? `Edit ${record.name}` : "New account"}
      subtitle="Balances are kept in the company's book currency."
      back={back}
      onSubmit={save}
      pending={pending}
      submitLabel={record ? "Save changes" : "Add account"}
      cancelHref={back.href}
    >
      <Field label="Name" htmlFor="ba-name" error={errors.name}>
        <Input id="ba-name" {...field("name")} />
      </Field>
      <Field label="Company" htmlFor="ba-company" error={errors.companyId} hint={companyHint}>
        <Select value={values.companyId} onValueChange={(v) => set("companyId", v)} disabled={companyHint !== undefined}>
          <SelectTrigger id="ba-company">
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
      <Field label="Kind" htmlFor="ba-kind" hint={record ? "This cannot change." : undefined}>
        <Select value={values.kind} onValueChange={(v) => set("kind", v as BankAccount["kind"])} disabled={record !== undefined}>
          <SelectTrigger id="ba-kind">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="bank">Bank</SelectItem>
            <SelectItem value="cash">Cash</SelectItem>
          </SelectContent>
        </Select>
      </Field>
      <Field label="Bank name" htmlFor="ba-bank" hint="Optional.">
        <Input id="ba-bank" {...field("bankName")} />
      </Field>
      <Field label="Last 4 digits" htmlFor="ba-last4" hint="Optional. Never enter the full number." error={errors.last4}>
        <Input id="ba-last4" inputMode="numeric" {...field("last4")} />
      </Field>
      <Field label="Start date" htmlFor="ba-start" hint={imported ? locked : undefined} error={errors.startOn}>
        <Input id="ba-start" type="date" disabled={imported} {...field("startOn")} />
      </Field>
      {refusal && (
        <p role="alert" className="text-sm text-destructive">
          {refusal}
        </p>
      )}
    </FormScreen>
  );
}
