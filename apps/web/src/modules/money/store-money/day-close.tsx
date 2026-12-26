"use client";

import { formatMinor, toMinor } from "@enzi/domain/finance/money";
import { localToday } from "@enzi/domain/dates";
import { Button, DataTable, ErrorState, Field, Input, StatusPill, formatDate, toast } from "@enzi/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useState, type ComponentProps } from "react";

import { useSession } from "@/src/data/session";

import { useMasters } from "../../buying/masters";
import { useActor } from "../../buying/requisitions/ctx";
import { sessionHooks } from "../../selling/till/data";
import { journalHooks } from "../data";
import { dayClose, depositHooks, recordDeposit, type DayCloseRow } from "./data";

const ALL = { pageSize: 10_000 } as const;
const inr = (rupees: number) => formatMinor(toMinor(rupees, "INR"), "INR");
const signed = (rupees: number) => (rupees === 0 ? "0" : `${rupees > 0 ? "+" : ""}${inr(rupees)}`);

/** Closed till sessions per store and day, the cash still in transit, and the bank deposit action. */
export function DayClose() {
  const { location } = useMasters();
  const { can } = useSession();
  const { ctx } = useActor();
  const qc = useQueryClient();
  const sessions = sessionHooks.useList(ALL);
  const journals = journalHooks.useList(ALL);
  const deposits = depositHooks.useList(ALL);
  const [picked, setPicked] = useState<string[]>([]);
  const [on, setOn] = useState(localToday());
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const rows = useMemo(() => dayClose(sessions.data?.items ?? [], journals.data?.items ?? [], deposits.data?.items ?? []).map((r) => ({ ...r, id: r.session.id })), [sessions.data, journals.data, deposits.data]);
  const store = (id: string) => location(id)?.name ?? id;
  const transit = useMemo(() => {
    const by = new Map<string, number>();
    for (const r of rows) if (r.inTransit) by.set(r.session.storeId, (by.get(r.session.storeId) ?? 0) + r.cash);
    return [...by.entries()];
  }, [rows]);

  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const deposit = async () => {
    setError("");
    setBusy(true);
    try {
      const res = await recordDeposit({ sessionIds: picked, on }, ctx());
      if (!res.ok) return setError(res.error);
      await Promise.all([qc.invalidateQueries({ queryKey: ["money-deposits"] }), qc.invalidateQueries({ queryKey: ["money-journals"] })]);
      toast(`${res.deposit.id} deposited ${inr(res.deposit.amount)}.`);
      setPicked([]);
    } finally {
      setBusy(false);
    }
  };

  const columns = useMemo<ComponentProps<typeof DataTable<DayCloseRow>>["columns"]>(
    () => [
      {
        id: "pick",
        header: "",
        accessorFn: (r: DayCloseRow) => r.session.id,
        cell: ({ row: { original: r } }) => (
          <input type="checkbox" aria-label={`Select ${r.session.id}`} disabled={!r.inTransit} checked={picked.includes(r.session.id)} onChange={() => toggle(r.session.id)} />
        ),
      },
      { id: "store", header: "Store", accessorFn: (r) => store(r.session.storeId) },
      { id: "day", header: "Day", accessorFn: (r) => r.day, cell: ({ row: { original: r } }) => formatDate(r.day) },
      { id: "session", header: "Session", accessorFn: (r) => r.session.id },
      { id: "expected", header: "Expected cash", accessorFn: (r) => r.session.expected!.cash, cell: ({ row: { original: r } }) => inr(r.session.expected!.cash), meta: { numeric: true } },
      { id: "counted", header: "Counted cash", accessorFn: (r) => r.session.counted!.cash, cell: ({ row: { original: r } }) => inr(r.session.counted!.cash), meta: { numeric: true } },
      { id: "diff", header: "Difference", accessorFn: (r) => r.difference.cash + r.difference.card + r.difference.upi, cell: ({ row: { original: r } }) => signed(r.difference.cash + r.difference.card + r.difference.upi), meta: { numeric: true } },
      { id: "reason", header: "Reason", accessorFn: (r) => r.session.differenceReason ?? "" },
      {
        id: "state",
        header: "State",
        accessorFn: (r) => (r.deposit ? "Deposited" : r.inTransit ? "In transit" : r.posted ? "Posted" : "Not posted"),
        cell: ({ row: { original: r } }) => (
          <StatusPill tone={r.deposit ? "green" : r.inTransit ? "amber" : "neutral"}>{r.deposit ? `Deposited ${r.deposit}` : r.inTransit ? "In transit" : r.posted ? "Posted" : "Not posted"}</StatusPill>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [picked, location],
  );

  if (sessions.isError) return <ErrorState message="The till sessions could not be loaded." onRetry={() => void sessions.refetch()} />;
  return (
    <section aria-labelledby="day-close-h" className="flex flex-col gap-4">
      <h2 id="day-close-h" className="font-display text-lg font-bold">
        Day close
      </h2>
      <p className="text-sm text-muted-foreground">
        {transit.length === 0
          ? "No cash is in transit."
          : `Cash in transit: ${transit.map(([id, minor]) => `${store(id)} ${formatMinor(minor, "INR")}`).join(" · ")}.`}
      </p>
      {can("money.post") && (
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Deposit date" htmlFor="dep-on">
            <Input id="dep-on" type="date" value={on} onChange={(e) => setOn(e.target.value)} />
          </Field>
          <Button loading={busy} disabled={picked.length === 0 || on === ""} onClick={() => void deposit()}>
            Record bank deposit
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <DataTable
        caption="Closed till sessions by store and day"
        data={rows}
        loading={sessions.isPending}
        emptyText="No till session has been closed."
        columns={columns}
      />
    </section>
  );
}
