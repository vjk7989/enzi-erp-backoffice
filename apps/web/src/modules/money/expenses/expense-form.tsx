"use client";

import { can } from "@enzi/domain/access";
import { localToday } from "@enzi/domain/dates";
import { expenseAccounts, expenseProblems, expenseTotals, GST_SLABS, type ExpenseInput } from "@enzi/domain/finance/expense";
import { Button, Card, CardContent, EmptyState, Field, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, toast } from "@enzi/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";

import { useMasters } from "../../buying/masters";
import { bankHooks } from "../bank/data";
import { storeIdsOf, useChart } from "../chart/data";
import { companyPaidFrom, expenseHref, expenseMoney, recordExpense, useBookCurrency } from "./data";

const back = { label: "Money · Direct expenses", href: "/money/expenses" };
const NO_STORE = "none";
const SG = "co-sg";

type Row = { account: string; what: string; amount: string; gstPct: string };
const blank = (): Row => ({ account: "", what: "", amount: "", gstPct: "0" });
const num = (s: string) => (s.trim() !== "" && Number.isFinite(Number(s)) ? Number(s) : 0);

/** Money › Direct expenses › Record: one form that checks and posts in one step. */
export function ExpenseForm() {
  const { user } = useSession();
  const router = useRouter();
  const m = useMasters();
  const { chart } = useChart();
  const banks = bankHooks.useList({ pageSize: 10_000 }).data?.items ?? [];
  const [companyId, setCompanyId] = useState("co-in");
  const [date, setDate] = useState(localToday());
  const [payee, setPayee] = useState("");
  const [reference, setReference] = useState("");
  const [paidFrom, setPaidFrom] = useState("1100");
  const [storeId, setStoreId] = useState(NO_STORE);
  const [rows, setRows] = useState<Row[]>([blank()]);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const ccy = useBookCurrency(companyId);
  const sg = companyId === SG;

  if (!can(user, "money.post")) {
    return (
      <EmptyState
        title="You can view this but not change it."
        description="Only finance or the founder can record an expense."
        action={
          <Button asChild variant="outline">
            <Link href={back.href}>Back to direct expenses</Link>
          </Button>
        }
      />
    );
  }

  const input = (): ExpenseInput => ({
    companyId,
    date,
    payee,
    ...(reference.trim() ? { reference: reference.trim() } : {}),
    paidFrom,
    ...(!sg && storeId !== NO_STORE ? { storeId } : {}),
    lines: rows.map((r) => ({ account: r.account, what: r.what, amount: num(r.amount), gstPct: sg ? 0 : Number(r.gstPct) })),
  });
  const totals = expenseTotals(input());
  const set = (i: number, patch: Partial<Row>) => setRows(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const stores = storeIdsOf(m.locations);

  const onSave = async () => {
    const problems = expenseProblems(input(), { today: localToday() });
    if (problems.length > 0) return void setErrors(problems);
    setBusy(true);
    setErrors([]);
    try {
      const res = await recordExpense(input(), { user, at: new Date().toISOString() });
      if (!res.ok) return void setErrors([res.error]);
      toast(`${res.expense.number} recorded and posted as ${res.journalNumber}.`);
      router.push(expenseHref(res.expense.id));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <PageHeader eyebrow="Money" title="Record an expense" subtitle="It is posted to the books as soon as you save it." back={back} />
      <Card>
        <CardContent className="flex flex-wrap items-end gap-3">
          <Field label="Company" htmlFor="ex-company">
            <Select
              value={companyId}
              onValueChange={(v) => {
                setCompanyId(v);
                // 1100 is every company's main account; another company's bank account cannot stay chosen.
                if (!companyPaidFrom(chart, banks, v).some((c) => c.code === paidFrom)) setPaidFrom("1100");
                if (v === SG) setStoreId(NO_STORE);
              }}
            >
              <SelectTrigger id="ex-company" className="w-56">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {m.companies.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Date" htmlFor="ex-date">
            <Input id="ex-date" type="date" className="w-40" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Paid to" htmlFor="ex-payee">
            <Input id="ex-payee" className="w-56" value={payee} onChange={(e) => setPayee(e.target.value)} />
          </Field>
          <Field label="Their reference" htmlFor="ex-ref">
            <Input id="ex-ref" className="w-44" value={reference} onChange={(e) => setReference(e.target.value)} />
          </Field>
          <Field label="Paid from" htmlFor="ex-from">
            <Select value={paidFrom} onValueChange={setPaidFrom}>
              <SelectTrigger id="ex-from" className="w-48">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {companyPaidFrom(chart, banks, companyId).map((c) => (
                  <SelectItem key={c.code} value={c.code}>
                    {c.code} · {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {!sg && (
            <Field label="Store" htmlFor="ex-store">
              <Select value={storeId} onValueChange={setStoreId}>
                <SelectTrigger id="ex-store" className="w-56">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_STORE}>Not for a store</SelectItem>
                  {stores.map((id) => (
                    <SelectItem key={id} value={id}>
                      {m.location(id)?.name ?? id}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="flex flex-col gap-3">
          {rows.map((r, i) => (
            <div key={i} className="flex flex-wrap items-end gap-3">
              <Field label="Account" htmlFor={`ex-account-${i}`}>
                <Select value={r.account} onValueChange={(v) => set(i, { account: v })}>
                  <SelectTrigger id={`ex-account-${i}`} className="w-56">
                    <SelectValue placeholder="Choose an account" />
                  </SelectTrigger>
                  <SelectContent>
                    {expenseAccounts(chart).map((c) => (
                      <SelectItem key={c.code} value={c.code}>
                        {c.code} · {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="What for" htmlFor={`ex-desc-${i}`}>
                <Input id={`ex-desc-${i}`} className="w-56" value={r.what} onChange={(e) => set(i, { what: e.target.value })} />
              </Field>
              <Field label="Amount before GST" htmlFor={`ex-amount-${i}`}>
                <Input id={`ex-amount-${i}`} inputMode="decimal" className="w-36" value={r.amount} onChange={(e) => set(i, { amount: e.target.value })} />
              </Field>
              {!sg && (
                <Field label="GST %" htmlFor={`ex-gst-${i}`}>
                  <Select value={r.gstPct} onValueChange={(v) => set(i, { gstPct: v })}>
                    <SelectTrigger id={`ex-gst-${i}`} className="w-24">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {GST_SLABS.map((p) => (
                        <SelectItem key={p} value={String(p)}>
                          {p}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              )}
              <Button type="button" variant="outline" onClick={() => setRows(rows.filter((_, k) => k !== i))}>
                Remove
              </Button>
            </div>
          ))}
          <div>
            <Button type="button" variant="outline" onClick={() => setRows([...rows, blank()])}>
              Add a line
            </Button>
          </div>
          <p className="text-sm">
            Amount {expenseMoney(totals.amount, ccy)}{!sg && ` · GST ${expenseMoney(totals.gst, ccy)}`} · Total {expenseMoney(totals.total, ccy)}
          </p>
        </CardContent>
      </Card>

      {errors.length > 0 && (
        <p role="alert" className="rounded-md bg-highlight p-3 text-sm text-status-amber-foreground">
          {errors.join(" ")}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" disabled={busy} onClick={() => void onSave()}>
          Record and post
        </Button>
        <Button variant="outline" asChild>
          <Link href={back.href}>Cancel</Link>
        </Button>
      </div>
    </div>
  );
}
