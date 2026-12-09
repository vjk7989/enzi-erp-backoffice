"use client";

import { useContractAttention } from "@/src/modules/buying/contracts/data";
import { ALL_ROWS, poHooks } from "@/src/modules/buying/purchase-orders/data";
import { useMasters } from "@/src/modules/buying/purchase-orders/masters";
import { quoteHooks } from "@/src/modules/buying/quotes/data";
import { requisitionHooks } from "@/src/modules/buying/requisitions/data";
import { sampleHooks } from "@/src/modules/buying/samples/data";
import { useSession } from "@/src/data/session";
import { useMemo } from "react";

import { buildAttention, itemsFor, type Attention, type Person } from "./engine";

/** Every item that needs someone (`all`), and the ones that are the current user's (`mine`). */
export function useAttention(): { loading: boolean; all: Attention[]; mine: Attention[]; user: Person; users: Person[] } {
  const { user, users } = useSession();
  const pos = poHooks.useList(ALL_ROWS);
  const rfqs = quoteHooks.useList(ALL_ROWS);
  const samples = sampleHooks.useList(ALL_ROWS);
  const requisitions = requisitionHooks.useList(ALL_ROWS);
  const contractItems = useContractAttention();
  const m = useMasters();

  const loading = [pos, rfqs, samples, requisitions].some((q) => q.isPending) || m.loading;
  const all = useMemo(
    () =>
      buildAttention(
        {
          pos: pos.data?.items ?? [],
          rfqs: rfqs.data?.items ?? [],
          samples: samples.data?.items ?? [],
          requisitions: requisitions.data?.items ?? [],
          contractItems,
          users,
          supplierName: (id) => m.supplier(id)?.name ?? "the supplier",
          materialName: (id) => {
            const mat = m.material(id);
            return mat ? (mat.colour ? `${mat.name} in ${mat.colour}` : mat.name) : "material";
          },
        },
        user,
      ),
    // m is rebuilt each render; its lists change identity only when data does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pos.data, rfqs.data, samples.data, requisitions.data, contractItems, users, user, m.suppliers, m.materials],
  );
  const mine = useMemo(() => itemsFor(all, user), [all, user]);
  return { loading, all, mine, user, users };
}
