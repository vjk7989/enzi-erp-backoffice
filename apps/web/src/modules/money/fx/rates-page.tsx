"use client";

import { localToday } from "@enzi/domain/dates";
import type { FxRate } from "@enzi/domain";
import {
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Field,
  Input,
  Select,
  SelectContent,
  SelectFilter,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toast,
} from "@enzi/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useState, type FormEvent } from "react";
import { z } from "zod";

import { useSession } from "@/src/data/session";
import { ListScreen } from "@/src/shell/list-screen";
import { useZodForm } from "@/src/shell/use-zod-form";

import { useMasters } from "../../buying/masters";
import { useActor } from "../../buying/requisitions/ctx";
import { deleteRate, saveRate } from "./rates";

const CURRENCIES = ["INR", "USD", "EUR", "CNY", "SGD"];

const FormSchema = z.object({
  date: z.string().min(1, "Pick a date"),
  from: z.string().min(1, "Pick a currency"),
  to: z.string().min(1, "Pick a currency"),
  rate: z.string().trim().min(1, "Enter a rate").transform(Number).refine(Number.isFinite, "Enter a number"),
});

/** Money › Exchange rates: the rates used to value foreign amounts, newest first. */
export function RatesPage() {
  const { can } = useSession();
  const { ctx } = useActor();
  const qc = useQueryClient();
  const { fx, loading } = useMasters();
  const [currency, setCurrency] = useState("all");
  /** The rate in the dialog; "new" when adding. */
  const [editing, setEditing] = useState<FxRate | "new">();
  // Stable until the data or the filter changes: a table resets to its first page when its rows change identity.
  const rows = useMemo(
    () =>
      fx
        .filter((r) => currency === "all" || r.from === currency || r.to === currency)
        .sort((a, b) => b.date.localeCompare(a.date) || a.from.localeCompare(b.from) || a.to.localeCompare(b.to)),
    [fx, currency],
  );
  const mayEdit = can("money.post");

  const remove = async (r: FxRate) => {
    const result = await deleteRate(r.id, ctx());
    if (!result.ok) return void toast(result.error);
    await qc.invalidateQueries();
    toast("Rate deleted.");
  };

  return (
    <>
      <ListScreen<FxRate>
        eyebrow="Money"
        title="Exchange rates"
        subtitle="A rate counts from its date until a newer one. Posted journals do not change."
        back={{ label: "Money · Periods", href: "/money/periods" }}
        actions={mayEdit ? <Button onClick={() => setEditing("new")}>Add rate</Button> : undefined}
        filters={<SelectFilter label="Currency" allLabel="All currencies" options={CURRENCIES} value={currency} onValueChange={setCurrency} />}
        rows={rows}
        total={fx.length}
        noun="rates"
        loading={loading}
        emptyText="No rates."
        columns={[
          { id: "date", header: "Date", accessorFn: (r) => r.date },
          { id: "from", header: "From", accessorFn: (r) => r.from },
          { id: "to", header: "To", accessorFn: (r) => r.to },
          { id: "rate", header: "Rate", accessorFn: (r) => r.rate },
          ...(mayEdit
            ? [
                {
                  id: "actions",
                  header: "Actions",
                  enableSorting: false,
                  cell: ({ row: { original: r } }: { row: { original: FxRate } }) => {
                    const name = `${r.from} to ${r.to} on ${r.date}`;
                    return (
                      <div className="flex gap-2">
                        <Button size="sm" variant="outline" aria-label={`Edit ${name}`} onClick={() => setEditing(r)}>
                          Edit
                        </Button>
                        <ConfirmDialog
                          trigger={
                            <Button size="sm" variant="ghost" aria-label={`Delete ${name}`}>
                              Delete
                            </Button>
                          }
                          title={`Delete the rate ${name}?`}
                          description="It cannot be undone. Posted journals do not change."
                          confirmLabel="Delete rate"
                          destructive
                          onConfirm={() => remove(r)}
                        />
                      </div>
                    );
                  },
                },
              ]
            : []),
        ]}
      />
      {editing && <RateDialog existing={editing === "new" ? undefined : editing} onClose={() => setEditing(undefined)} />}
    </>
  );
}

function RateDialog({ existing, onClose }: { existing?: FxRate; onClose: () => void }) {
  const { ctx } = useActor();
  const qc = useQueryClient();
  const today = localToday();
  const f = useZodForm(FormSchema, {
    date: existing?.date ?? today,
    from: existing?.from ?? "",
    to: existing?.to ?? "",
    rate: existing ? String(existing.rate) : "",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    const data = f.parse();
    if (!data) return;
    setBusy(true);
    try {
      const r = await saveRate({ ...data, id: existing?.id }, ctx());
      if (!r.ok) return setError(r.error);
      await qc.invalidateQueries();
      toast("Rate saved.");
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const currency = (name: "from" | "to", label: string) => (
    <Field label={label} htmlFor={`rate-${name}`} error={f.errors[name]}>
      <Select value={f.values[name]} onValueChange={(v) => f.set(name, v)}>
        <SelectTrigger id={`rate-${name}`}>
          <SelectValue placeholder="Pick a currency" />
        </SelectTrigger>
        <SelectContent>
          {CURRENCIES.map((c) => (
            <SelectItem key={c} value={c}>
              {c}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogTitle className="font-display text-base font-semibold">{existing ? "Edit rate" : "Add rate"}</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">How much of the second currency one unit of the first buys.</DialogDescription>
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <Field label="Date" htmlFor="rate-date" error={f.errors.date}>
            <Input id="rate-date" type="date" max={today} {...f.field("date")} />
          </Field>
          {currency("from", "From")}
          {currency("to", "To")}
          <Field label="Rate" htmlFor="rate-rate" error={f.errors.rate}>
            <Input id="rate-rate" inputMode="decimal" {...f.field("rate")} />
          </Field>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              Save rate
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
