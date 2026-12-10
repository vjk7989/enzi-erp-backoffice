"use client";

import { ContractInputSchema, type Contract } from "@enzi/domain/procurement/contract";
import { Button, EmptyState, Field, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Textarea, toast } from "@enzi/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { useLogActivity } from "@/src/data/activity";
import users from "@/src/data/seed/users.json";
import { useSession } from "@/src/data/session";
import { ReadOnlyNotice } from "../read-only";
import { PageHeader } from "@/src/shell/page-header";
import { ALL, supplierHooks } from "../suppliers/data";
import { contractHooks } from "./data";
import { recordHref } from "@/src/shell/links";

export function ContractForm({ id }: { id?: string }) {
  const { data: existing, isPending } = contractHooks.useOne(id);
  const { can } = useSession();
  if (!can("contract.manage")) return <ReadOnlyNotice back={{ label: "Back to contracts", href: "/buying/contracts" }} />;
  if (id && isPending) return <PageHeader eyebrow="Buying" title="Edit contract" />;
  if (id && !existing) {
    return <EmptyState title="We could not find this contract." action={<Link href="/buying/contracts" className="text-sm font-medium text-primary-text underline">Back to contracts</Link>} />;
  }
  return <FormBody existing={existing ?? undefined} />;
}

function FormBody({ existing }: { existing?: Contract }) {
  const router = useRouter();
  const { user } = useSession();
  const create = contractHooks.useCreate();
  const update = contractHooks.useUpdate();
  const { data: suppliers } = supplierHooks.useList(ALL);
  const log = useLogActivity();

  const [title, setTitle] = useState(existing?.title ?? "");
  const [supplierId, setSupplierId] = useState(existing?.supplierId ?? "");
  const [ownerId, setOwnerId] = useState(existing?.ownerId ?? user.id);
  const [startDate, setStartDate] = useState(existing?.startDate ?? "");
  const [endDate, setEndDate] = useState(existing?.endDate ?? "");
  const [value, setValue] = useState(existing?.valueInr?.toString() ?? "");
  const [terms, setTerms] = useState(existing?.terms ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const input = {
      title: title.trim(),
      supplierId,
      ownerId,
      startDate,
      endDate,
      valueInr: value.trim() === "" ? undefined : Number(value),
      terms: terms.trim() || undefined,
      renewedToId: existing?.renewedToId,
      renewedFromId: existing?.renewedFromId,
    };
    const parsed = ContractInputSchema.safeParse(input);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0])] ??= issue.message;
      if (next.supplierId) next.supplierId = "Choose the supplier this contract is with";
      setErrors(next);
      return;
    }
    setErrors({});
    if (existing) {
      await update.mutateAsync({ id: existing.id, patch: input });
      await log({ recordType: "contract", recordId: existing.id, by: user.name, text: "Edited the contract" });
      toast("The contract is saved.");
      router.push(recordHref("contracts", existing.id));
    } else {
      const row = await create.mutateAsync(input);
      await log({ recordType: "contract", recordId: row.id, by: user.name, text: `Added ${row.title}` });
      toast("The contract is added.");
      router.push(recordHref("contracts", row.id));
    }
  };

  const back = existing ? recordHref("contracts", existing.id) : "/buying/contracts";

  return (
    <form onSubmit={submit} noValidate className="flex max-w-2xl flex-col gap-6">
      <PageHeader
        eyebrow="Buying"
        title={existing ? `Edit ${existing.title}` : "New contract"}
        subtitle="We remind the owner 60 days before it ends."
        back={{ label: existing ? existing.title : "Buying · Contracts", href: back }}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="What the contract covers" htmlFor="c-title" error={errors.title} className="sm:col-span-2">
          <Input id="c-title" value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label="Supplier" htmlFor="c-supplier" error={errors.supplierId}>
          <Select value={supplierId} onValueChange={setSupplierId}>
            <SelectTrigger id="c-supplier">
              <SelectValue placeholder="Choose a supplier" />
            </SelectTrigger>
            <SelectContent>
              {(suppliers?.items ?? []).map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Owner" htmlFor="c-owner" hint="Gets the reminder.">
          <Select value={ownerId} onValueChange={setOwnerId}>
            <SelectTrigger id="c-owner">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {users.map((u) => (
                <SelectItem key={u.id} value={u.id}>
                  {u.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Starts on" htmlFor="c-start" error={errors.startDate}>
          <Input id="c-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </Field>
        <Field label="Ends on" htmlFor="c-end" error={errors.endDate}>
          <Input id="c-end" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
        </Field>
        <Field label="Value in rupees" htmlFor="c-value" hint="Leave blank if it has no fixed value." error={errors.valueInr}>
          <Input id="c-value" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} />
        </Field>
        <Field label="Terms" htmlFor="c-terms" className="sm:col-span-2">
          <Textarea id="c-terms" value={terms} onChange={(e) => setTerms(e.target.value)} />
        </Field>
      </div>
      <div className="flex gap-2">
        <Button type="submit">Save contract</Button>
        <Button variant="outline" asChild>
          <Link href={back}>Cancel</Link>
        </Button>
      </div>
    </form>
  );
}
