"use client";

import type { Movement } from "@enzi/domain/stock/ledger";
import { can } from "@enzi/domain/access";
import { Button, DataTable, formatDateTime } from "@enzi/ui";
import Link from "next/link";
import type { ComponentProps } from "react";
import { useSession } from "@/src/data/session";
import { useMasters } from "@/src/modules/buying/masters";
import { PageHeader } from "@/src/shell/page-header";
import { useMovements } from "../ledger/data";
import { ALL as ALL_STYLES, skuLabel, stylesHooks } from "../styles/data";

export interface PostedMove {
  key: string;
  at: string;
  locationId: string;
  skuId: string;
  state: string;
  qty: number;
  fromBin: string;
  toBin: string;
  by: string;
}

const NO_BIN = "(no bin)";

/** One row per piece-pair of bin-move movements: the negative side is the bin it left, the positive side the bin it went to. */
export function postedMoves(movements: readonly Movement[]): PostedMove[] {
  const rows: PostedMove[] = [];
  for (const m of movements.filter((x) => x.kind === "bin-move" && x.qty > 0)) {
    const out = movements.find((o) => o.kind === "bin-move" && o.qty < 0 && o.refId === m.refId && o.skuId === m.skuId && o.state === m.state && o.locationId === m.locationId);
    rows.push({ key: m.id, at: m.at, locationId: m.locationId, skuId: m.skuId, state: m.state, qty: m.qty, fromBin: out?.binId ?? NO_BIN, toBin: m.binId ?? NO_BIN, by: m.by });
  }
  return rows.sort((a, b) => b.at.localeCompare(a.at));
}

export function MovesList() {
  const { user } = useSession();
  const m = useMasters();
  const { data: movements, isPending } = useMovements();
  const { data: styles } = stylesHooks.useList(ALL_STYLES);
  // A store manager sees only the moves at their own place.
  const rows = postedMoves(movements ?? []).filter((r) => user.role !== "store" || r.locationId === user.locationId);

  const columns: ComponentProps<typeof DataTable<PostedMove>>["columns"] = [
    { id: "at", header: "When", accessorFn: (r) => r.at, cell: ({ getValue }) => formatDateTime(getValue<string>()) },
    { id: "place", header: "Place", accessorFn: (r) => m.location(r.locationId)?.name ?? r.locationId },
    { id: "item", header: "Item", accessorFn: (r) => skuLabel(r.skuId, styles?.items ?? []) },
    { accessorKey: "state", header: "State", cell: ({ getValue }) => <span>{getValue<string>().replace(/-/g, " ")}</span> },
    { id: "from", header: "From bin", accessorFn: (r) => r.fromBin },
    { id: "to", header: "To bin", accessorFn: (r) => r.toBin },
    { accessorKey: "qty", header: "Pieces", meta: { numeric: true } },
    { accessorKey: "by", header: "By" },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Stock"
        title="Moves within a place"
        subtitle="Stock moved from one bin to another inside one store or warehouse."
        actions={
          can(user, "stock.move") && (
            <Button asChild>
              <Link href="/stock/moves/new">New move</Link>
            </Button>
          )
        }
      />
      <DataTable data={rows} columns={columns} caption={`${rows.length} moves`} searchable loading={isPending} emptyText="No stock has been moved between bins yet." />
    </div>
  );
}
