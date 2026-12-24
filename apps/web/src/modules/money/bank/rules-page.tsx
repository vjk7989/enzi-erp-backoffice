"use client";

import { bankPostAccounts } from "@enzi/domain/finance/bank-account";
import type { BankRule } from "@enzi/domain/finance/bank-rule";
import {
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  EmptyState,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  StatusPill,
  toast,
} from "@enzi/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { useSession } from "@/src/data/session";
import { ListScreen } from "@/src/shell/list-screen";

import { useMasters } from "../../buying/masters";
import { storeIdsOf, useChart } from "../chart/data";
import { bankHooks } from "./data";
import { deleteRule, ruleSentence, saveRule, usableRules, useRules } from "./rules";

const ALL = { pageSize: 10_000 } as const;
const NO_STORE = "__none";

type Row = BankRule & { sentence: string; account: string; closed: boolean };

/** Money › Bank and cash › Rules: what suggests a category for a statement line. A rule never posts by itself. */
export function RulesPage() {
  const { user, can } = useSession();
  const qc = useQueryClient();
  const { rules, isPending, isError, refetch } = useRules();
  const accounts = bankHooks.useList(ALL);
  const { chart, isPending: chartPending } = useChart();
  const m = useMasters();
  const [editing, setEditing] = useState<Row | null>(null);
  const [deleting, setDeleting] = useState<Row | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const manage = can("money.post");

  // Stable until the data changes: a table resets to its first page when its rows change identity.
  const rows = useMemo(() => {
    const usable = new Set(usableRules(rules, chart).map((r) => r.id));
    return rules.map((r): Row => {
      const store = r.storeId ? ` for ${m.location(r.storeId)?.name ?? r.storeId}` : "";
      return {
        ...r,
        sentence: `${ruleSentence(r, chart)}${store}`,
        account: accounts.data?.items.find((a) => a.id === r.accountId)?.name ?? r.accountId,
        closed: !usable.has(r.id),
      };
    });
  }, [rules, chart, accounts.data, m]);

  const refresh = () => qc.invalidateQueries({ queryKey: ["bank-rules"] });
  const remove = async () => {
    if (!deleting) return;
    const res = await deleteRule(deleting.id, { user, at: new Date().toISOString() });
    setDeleting(null);
    setRefusal(res.ok ? null : res.error);
    await refresh();
    if (res.ok) toast("The rule is deleted.");
  };

  return (
    <>
      {refusal && (
        <p role="alert" className="mb-4 text-sm text-destructive">
          {refusal}
        </p>
      )}
      <ListScreen
        eyebrow="Money"
        title="Bank rules"
        subtitle="Suggestions for statement lines. Nothing posts until you accept."
        back={{ label: "Money · Bank and cash", href: "/money/bank" }}
        rows={rows}
        total={rows.length}
        noun="rules"
        caption="Rules"
        loading={isPending || accounts.isPending || chartPending}
        error={isError || accounts.isError ? "The rules could not be loaded." : undefined}
        onRetry={() => void refetch()}
        empty={<EmptyState title="No rules yet." description='Tick "Do this every time" when you categorise a statement line.' />}
        columns={[
          { id: "rule", header: "Rule", accessorFn: (r) => r.sentence },
          { id: "account", header: "Bank account", accessorFn: (r) => r.account },
          {
            id: "state",
            header: "State",
            accessorFn: (r) => (r.closed ? "Account closed" : "Active"),
            cell: ({ row: { original: r } }) => <StatusPill tone={r.closed ? "neutral" : "green"}>{r.closed ? "Account closed" : "Active"}</StatusPill>,
          },
          ...(manage
            ? [
                {
                  id: "actions",
                  header: "Actions",
                  cell: ({ row: { original: r } }: { row: { original: Row } }) => (
                    <span className="flex gap-2">
                      <Button size="sm" variant="outline" aria-label={`Edit rule ${r.sentence}`} onClick={() => setEditing(r)}>
                        Edit
                      </Button>
                      <Button size="sm" variant="outline" aria-label={`Delete rule ${r.sentence}`} onClick={() => setDeleting(r)}>
                        Delete
                      </Button>
                    </span>
                  ),
                },
              ]
            : []),
        ]}
      />
      {editing && (
        <RuleDialog
          rule={editing}
          companyId={accounts.data?.items.find((a) => a.id === editing.accountId)?.companyId}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            await refresh();
            setEditing(null);
            toast("The rule is saved.");
          }}
        />
      )}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Delete this rule?"
        description={`${deleting?.sentence ?? ""}. Lines already posted do not change.`}
        confirmLabel="Delete rule"
        destructive
        onConfirm={remove}
      />
    </>
  );
}

function RuleDialog({ rule, companyId, onClose, onSaved }: { rule: BankRule; companyId: string | undefined; onClose: () => void; onSaved: () => Promise<void> }) {
  const { user } = useSession();
  const { chart } = useChart();
  const m = useMasters();
  const [text, setText] = useState(rule.text);
  const [direction, setDirection] = useState(rule.direction);
  const [code, setCode] = useState(rule.ledgerCode);
  const [storeId, setStoreId] = useState(rule.storeId ?? NO_STORE);
  const [error, setError] = useState("");

  const accounts = bankPostAccounts(chart);
  const chosen = accounts.find((a) => a.code === code);
  const storeAllowed = companyId === "co-in" && (chosen?.type === "income" || chosen?.type === "expense");

  const submit = async () => {
    const res = await saveRule(
      { accountId: rule.accountId, text, direction, ledgerCode: code, ...(storeId !== NO_STORE && { storeId }) },
      { user, at: new Date().toISOString() },
      rule.id,
    );
    if (!res.ok) return setError(res.error);
    await onSaved();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogTitle className="font-display text-base font-semibold">Edit rule</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">It changes what is suggested from now on.</DialogDescription>
        <Field label="Description contains" htmlFor="ru-text">
          <Input id="ru-text" value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        <Field label="Direction" htmlFor="ru-direction">
          <Select value={direction} onValueChange={(v) => setDirection(v as BankRule["direction"])}>
            <SelectTrigger id="ru-direction">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="in">Money in</SelectItem>
              <SelectItem value="out">Money out</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <Field label="Account" htmlFor="ru-account">
          <Select value={chosen ? code : ""} onValueChange={setCode}>
            <SelectTrigger id="ru-account">
              <SelectValue placeholder="Choose an account" />
            </SelectTrigger>
            <SelectContent>
              {accounts.map((a) => (
                <SelectItem key={a.code} value={a.code}>
                  {`${a.code} · ${a.name}`}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        {storeAllowed && (
          <Field label="Store" htmlFor="ru-store">
            <Select value={storeId} onValueChange={setStoreId}>
              <SelectTrigger id="ru-store">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_STORE}>Not for a store</SelectItem>
                {storeIdsOf(m.locations).map((id) => (
                  <SelectItem key={id} value={id}>
                    {m.location(id)?.name ?? id}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="mt-2 flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void submit()}>Save rule</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
