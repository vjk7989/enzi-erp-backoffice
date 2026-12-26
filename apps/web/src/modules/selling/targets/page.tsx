"use client";

import { can, canSee } from "@enzi/domain/access";
import { localToday } from "@enzi/domain/dates";
import { CHANNELS, progress } from "@enzi/domain/sales/target";
import { Button, Field, Input, SimpleTable, Skeleton, formatINR, toast } from "@enzi/ui";
import { useState, type FormEvent } from "react";
import { useSession } from "@/src/data/session";
import { AccessDenied } from "@/src/shell/access-denied";
import { PageHeader } from "@/src/shell/page-header";
import { toastFailure } from "@/src/shell/toast-failure";
import { salesByChannel } from "../reports/aggregate";
import { useSellingData } from "../reports/use-selling-data";
import { salesTargetHooks, useSaveTargets, type TargetChange } from "./data";

const monthBefore = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
};

export function SalesTargetsPage() {
  const { user } = useSession();
  const d = useSellingData();
  const targets = salesTargetHooks.useList({ pageSize: 10_000 });
  const save = useSaveTargets();
  const [month, setMonth] = useState(() => localToday().slice(0, 7));
  /** What the founder has typed and not saved yet, by place. */
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  if (!canSee(user, "selling")) return <AccessDenied area="Selling" />;
  if (d.loading || targets.isPending) return <Skeleton className="h-40 w-full" aria-busy />;

  const sets = can(user, "policy.manage");
  const targetOf = (m: string, place: string) => targets.data?.items.find((t) => t.id === `${m}:${place}`)?.amount;
  const valueOf = (place: string) => typed[place] ?? targetOf(month, place)?.toString() ?? "";
  const sold = salesByChannel(d.invoices, d.notes, `${month}-01`, `${month}-31`);
  const copyable = CHANNELS.filter((c) => valueOf(c.key).trim() === "" && targetOf(monthBefore(month), c.key) !== undefined);
  const copy = () => setTyped((t) => ({ ...t, ...Object.fromEntries(copyable.map((c) => [c.key, String(targetOf(monthBefore(month), c.key))])) }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (save.isPending) return;
    const changes: TargetChange[] = [];
    const wrong: Record<string, string> = {};
    for (const { key } of CHANNELS) {
      // commas out: amounts are shown as 5,00,000
      const text = typed[key]?.replaceAll(",", "").trim();
      if (text === undefined) continue;
      const amount = text === "" ? undefined : Number(text);
      if (amount !== undefined && !(/^\d+(\.\d{1,2})?$/.test(text) && amount > 0)) wrong[key] = "Enter an amount above zero.";
      else changes.push({ place: key, amount });
    }
    setErrors(wrong);
    if (Object.keys(wrong).length > 0) return;
    try {
      await save.mutateAsync({ month, changes });
      setTyped({});
      toast("The targets are saved.");
    } catch (err) {
      toastFailure(err);
    }
  };

  const rows = CHANNELS.map((c, i) => {
    const target = targetOf(month, c.key);
    const p = progress(target, sold[i].net);
    return {
      id: c.key,
      place: c.label,
      target: sets ? (
        <Field label={`Target for ${c.label}`} htmlFor={`target-${c.key}`} error={errors[c.key]}>
          <Input id={`target-${c.key}`} inputMode="decimal" value={valueOf(c.key)} onChange={(e) => setTyped((t) => ({ ...t, [c.key]: e.target.value }))} />
        </Field>
      ) : target === undefined ? "–" : formatINR(target),
      sold: formatINR(sold[i].net),
      pct: p ? `${p.pct.toFixed(1)}%` : "–",
      left: p ? formatINR(p.left) : "–",
    };
  });

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <PageHeader eyebrow="Selling" title="Sales targets" subtitle="Sold so far is invoices less credit notes, including GST." />
      <Field label="Month" htmlFor="target-month">
        <Input
          id="target-month"
          type="month"
          className="w-48"
          value={month}
          onChange={(e) => {
            if (!e.target.value) return;
            setMonth(e.target.value);
            setTyped({});
            setErrors({});
          }}
        />
      </Field>
      <SimpleTable
        caption="Sales targets by place"
        columns={[
          { key: "place", header: "Place" },
          { key: "target", header: "Target" },
          { key: "sold", header: "Sold so far", align: "right" },
          { key: "pct", header: "Percent", align: "right" },
          { key: "left", header: "Still to sell", align: "right" },
        ]}
        rows={rows}
      />
      {sets && (
        <div className="flex gap-2">
          <Button type="submit" loading={save.isPending}>Save targets</Button>
          <Button type="button" variant="outline" disabled={copyable.length === 0} onClick={copy}>Copy last month</Button>
        </div>
      )}
    </form>
  );
}
