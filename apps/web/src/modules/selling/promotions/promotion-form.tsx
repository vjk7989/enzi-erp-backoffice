"use client";

import { can } from "@enzi/domain/access";
import { localToday } from "@enzi/domain/dates";
import { PROMOTION_KINDS, PromotionSchema } from "@enzi/domain/sales/promotion";
import { EmptyState, Field, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Skeleton, toast } from "@enzi/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { useSession } from "@/src/data/session";
import { FormScreen } from "@/src/shell/form-screen";
import { useZodForm } from "@/src/shell/use-zod-form";
import { toastFailure } from "@/src/shell/toast-failure";
import { ReadOnlyNotice } from "../../buying/read-only";
import { ALL as ALL_STYLES, stylesHooks } from "../../stock/styles/data";
import { ALL, promotionHooks, promotionRepo, type PromotionRow } from "./data";
import { KIND_LABEL } from "./promotions-list";

const BACK = { label: "Back to promotions", href: "/selling/promotions" };

export function PromotionForm({ id }: { id?: string }) {
  const { user } = useSession();
  const { data: existing, isPending } = promotionHooks.useOne(id);
  if (!can(user, "promotion.manage")) return <ReadOnlyNotice back={BACK} description="The founder sets up promotions." />;
  if (id && isPending) return <Skeleton className="h-40 w-full" aria-busy />;
  if (id && !existing) return <EmptyState title="We could not find this promotion." action={<Link href={BACK.href} className="text-sm font-medium text-primary-text underline">{BACK.label}</Link>} />;
  return <FormBody existing={existing ?? undefined} />;
}

function FormBody({ existing }: { existing?: PromotionRow }) {
  const router = useRouter();
  const create = promotionHooks.useCreate();
  const update = promotionHooks.useUpdate();
  const styles = stylesHooks.useList(ALL_STYLES);
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);
  const f = useZodForm(PromotionSchema, {
    name: existing?.name ?? "",
    kind: (existing?.kind ?? "code") as string,
    pct: existing?.pct.toString() ?? "",
    code: existing?.code ?? "",
    buyQty: existing?.buyQty?.toString() ?? "",
    getQty: existing?.getQty?.toString() ?? "",
    styleCodes: (existing?.styleCodes ?? []) as string[],
    startsOn: existing?.startsOn ?? localToday(),
    endsOn: existing?.endsOn ?? "",
    birthday: existing?.birthday ?? false,
  });
  const { kind, birthday, styleCodes } = f.values;
  const num = (s: string) => (s.trim() === "" ? undefined : Number(s));

  const submit = async () => {
    const parsed = f.parse((v) => ({
      id: existing?.id ?? "new",
      name: v.name.trim(),
      kind: v.kind,
      pct: num(v.pct) ?? NaN,
      code: v.kind === "code" ? v.code.trim() : undefined,
      buyQty: v.kind === "buy-x-get-y" ? num(v.buyQty) : undefined,
      getQty: v.kind === "buy-x-get-y" ? num(v.getQty) : undefined,
      styleCodes: v.styleCodes,
      startsOn: v.startsOn,
      endsOn: v.endsOn,
      birthday: v.kind === "member" && v.birthday ? true : undefined,
    }));
    if (!parsed) return;
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    try {
      // The stored rows at save time, not the list query, which may not have loaded yet.
      const stored = parsed.code ? (await promotionRepo.list(ALL)).items : [];
      const taken = stored.find(
        (o) => o.id !== existing?.id && o.code?.trim().toLowerCase() === parsed.code!.toLowerCase() && o.startsOn <= parsed.endsOn && parsed.startsOn <= o.endsOn,
      );
      if (taken) {
        f.setErrors({ code: `Code ${parsed.code} is already used by ${taken.name} on those dates.` });
        saving.current = false;
        setBusy(false);
        return;
      }
      const { id: _id, ...rest } = parsed;
      if (existing) {
        await update.mutateAsync({ id: existing.id, patch: rest });
        toast("The promotion is saved.");
      } else {
        await create.mutateAsync(rest);
        toast("The promotion is added.");
      }
      router.push(BACK.href);
    } catch (err) {
      toastFailure(err, "The promotion could not be saved.");
      saving.current = false;
      setBusy(false);
    }
  };

  const toggle = (c: string) => f.set("styleCodes", styleCodes.includes(c) ? styleCodes.filter((x) => x !== c) : [...styleCodes, c]);

  return (
    <FormScreen
      eyebrow="Selling"
      title={existing ? "Edit this promotion" : "Add a promotion"}
      subtitle="Applies at the till and on web orders while it is live."
      back={{ label: "Selling · Promotions", href: BACK.href }}
      onSubmit={submit}
      pending={busy}
      submitLabel="Save promotion"
      cancelHref={BACK.href}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" htmlFor="pr-name" error={f.errors.name && "Enter a name."}>
          <Input id="pr-name" {...f.field("name")} />
        </Field>
        <Field label="Kind" htmlFor="pr-kind">
          <Select value={kind} onValueChange={(v) => f.set("kind", v)}>
            <SelectTrigger id="pr-kind">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PROMOTION_KINDS.map((k) => (
                <SelectItem key={k} value={k}>{KIND_LABEL[k]}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Percent off" htmlFor="pr-pct" hint={kind === "buy-x-get-y" ? "100 makes the free pieces free." : undefined} error={f.errors.pct && "Enter a percent from 1 to 100."}>
          <Input id="pr-pct" inputMode="decimal" {...f.field("pct")} />
        </Field>
        {kind === "code" && (
          <Field label="Code" htmlFor="pr-code" error={f.errors.code}>
            <Input id="pr-code" {...f.field("code")} />
          </Field>
        )}
        {kind === "buy-x-get-y" && (
          <>
            <Field label="Buy quantity" htmlFor="pr-buy" error={f.errors.buyQty && "Enter a whole number, 1 or more."}>
              <Input id="pr-buy" inputMode="numeric" {...f.field("buyQty")} />
            </Field>
            <Field label="Get quantity" htmlFor="pr-get" error={f.errors.getQty && "Enter a whole number, 1 or more."}>
              <Input id="pr-get" inputMode="numeric" {...f.field("getQty")} />
            </Field>
          </>
        )}
        <Field label="Starts on" htmlFor="pr-from" error={f.errors.startsOn}>
          <Input id="pr-from" type="date" {...f.field("startsOn")} />
        </Field>
        <Field label="Ends on" htmlFor="pr-to" hint="The last day it applies." error={f.errors.endsOn}>
          <Input id="pr-to" type="date" {...f.field("endsOn")} />
        </Field>
      </div>
      {kind === "member" && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={birthday} onChange={(e) => f.set("birthday", e.target.checked)} />
          Only in the member&apos;s birthday month
        </label>
      )}
      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium">Styles</legend>
        <p className="text-xs text-muted-foreground">Leave all unticked for every style.</p>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {(styles.data?.items ?? []).map((s) => (
            <label key={s.code} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={styleCodes.includes(s.code)} onChange={() => toggle(s.code)} />
              {s.name}
            </label>
          ))}
        </div>
      </fieldset>
    </FormScreen>
  );
}
