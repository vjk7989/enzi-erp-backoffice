"use client";

import { localToday } from "@enzi/domain/dates";
import { fromMinor } from "@enzi/domain/finance/money";
import type { ProductionOrder } from "@enzi/domain/production/order";
import { DataTable, FactCell, FactRow, formatDate } from "@enzi/ui";

import { useMasters } from "../../buying/masters";
import type { Columns } from "../../buying/purchase-orders/ui";
import { useWip } from "../wip/data";

const inr2 = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money = (minor: number) => inr2.format(fromMinor(minor, "INR"));
const NOT_VALUED = "Not valued (Singapore book)";

type Stage = NonNullable<ReturnType<typeof useWip>["rows"][number]["wip"]>["stages"][number];

const columns: Columns<Stage> = [
  { id: "stage", header: "Stage", accessorFn: (s) => s.label },
  { id: "in", header: "In", accessorFn: (s) => s.in, meta: { numeric: true } },
  { id: "good", header: "Good", accessorFn: (s) => s.good, meta: { numeric: true } },
  { id: "rejected", header: "Rejected", accessorFn: (s) => s.rejected, meta: { numeric: true } },
  { id: "inStage", header: "In the stage", accessorFn: (s) => s.inStage, meta: { numeric: true } },
  { id: "waiting", header: "Waiting", accessorFn: (s) => s.waiting, meta: { numeric: true } },
  { id: "labour", header: "Job work", accessorFn: (s) => s.labourMinor, cell: ({ row }) => money(row.original.labourMinor), meta: { numeric: true } },
];

/** What an order holds at the factory, at cost; read-only. A closed or written-off order says so instead. */
export function WipCard({ order }: { order: ProductionOrder }) {
  const m = useMasters();
  const wip = useWip();
  const row = wip.rows.find((r) => r.order.id === order.id);
  const w = row?.wip;

  let body: React.ReactNode;
  if (order.writeOff) {
    const { by, at, reason } = order.writeOff;
    const day = localToday(new Date(at));
    body = <p className="text-sm">{`Written off by ${by} on ${formatDate(day)} ${day.slice(0, 4)}: ${reason}`}{reason.endsWith(".") ? "" : "."}</p>;
  } else if (order.status === "closed") {
    body = <p className="text-sm">Closed: nothing is in progress.</p>;
  } else if (wip.loading) {
    body = <p className="text-sm text-muted-foreground">Working out the cost…</p>;
  } else if (!row) {
    body = <p className="text-sm text-muted-foreground">The work in progress of this order could not be worked out.</p>;
  } else if (!w) {
    body = <p className="text-sm text-muted-foreground">{NOT_VALUED}</p>;
  } else {
    body = (
      <>
        <FactRow className="flex-wrap">
          <FactCell label="Material" value={money(w.materialMinor)} />
          <FactCell label="Job work" value={money(w.labourMinor)} />
          <FactCell label="Total" value={money(w.totalMinor)} />
          <FactCell label="Pieces in work" value={w.piecesInWork.toLocaleString("en-IN")} />
        </FactRow>
        <DataTable caption="Work in progress by stage" data={w.stages} columns={columns} />
        {w.unvalued.length > 0 ? <p className="text-sm text-muted-foreground">No cost yet: {w.unvalued.map((id) => m.material(id)?.name ?? id).join(", ")}.</p> : null}
      </>
    );
  }

  return (
    <section className="flex flex-col gap-2" aria-label="Work in progress">
      <h2 className="font-display text-base font-semibold">Work in progress</h2>
      {body}
    </section>
  );
}
