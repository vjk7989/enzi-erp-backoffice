"use client";

import { can } from "@enzi/domain/access";
import { Button, Card, CardContent, Field, Input, Skeleton, toast } from "@enzi/ui";
import { useState } from "react";
import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";
import { RULES_ID, rulesHooks } from "../customers/data";

const FIELDS = [
  { key: "rupeesPerPoint", label: "Rupees paid for one point", whole: false },
  { key: "pointValue", label: "Rupee value of one point", whole: false },
  { key: "foundingEarnMultiplier", label: "Founding member points multiplier", whole: false },
  { key: "expiryMonths", label: "Points expire after (months)", whole: true },
  { key: "launchOfferMembers", label: "Founding members at launch", whole: true },
] as const;
type Key = (typeof FIELDS)[number]["key"];

export function RulesPage() {
  const { user } = useSession();
  const { data: rules, isLoading } = rulesHooks.useOne(RULES_ID);
  const update = rulesHooks.useUpdate();
  const [draft, setDraft] = useState<Partial<Record<Key, string>>>({});
  const [error, setError] = useState("");
  const editable = can(user, "loyalty.manage");

  if (isLoading || !rules) return <Skeleton className="h-64 w-full" aria-busy />;

  const save = async () => {
    const patch: Partial<Record<Key, number>> = {};
    for (const f of FIELDS) {
      const n = Number(draft[f.key] ?? rules[f.key]);
      if (!(n > 0) || (f.whole && !Number.isInteger(n))) return setError(`${f.label}: enter a number above zero${f.whole ? ", whole" : ""}.`);
      patch[f.key] = n;
    }
    setError("");
    await update.mutateAsync({ id: RULES_ID, patch });
    setDraft({});
    toast("Membership rules saved.");
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Selling" title="Membership rules" subtitle="How points, expiry and the Founding tier work." />
      <p role="note" className="rounded-lg bg-attention p-4 text-sm text-attention-foreground">
        Placeholder values — ENZI to decide
      </p>
      <Card>
        <CardContent className="flex max-w-md flex-col gap-4 pt-4">
          {FIELDS.map((f) =>
            editable ? (
              <Field key={f.key} label={f.label} htmlFor={`rule-${f.key}`}>
                <Input id={`rule-${f.key}`} type="number" min={0} value={draft[f.key] ?? String(rules[f.key])} onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))} />
              </Field>
            ) : (
              <p key={f.key} className="flex justify-between text-sm">
                <span>{f.label}</span>
                <span data-numeric className="font-semibold">
                  {rules[f.key]}
                </span>
              </p>
            ),
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          {editable && (
            <Button className="w-fit" loading={update.isPending} onClick={save}>
              Save the rules
            </Button>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
