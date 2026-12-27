"use client";

import { useContractAttention } from "@/src/modules/buying/contracts/data";
import { ALL_ROWS, poHooks } from "@/src/modules/buying/purchase-orders/data";
import { useMasters } from "@/src/modules/buying/masters";
import { invoiceHooks } from "@/src/modules/buying/invoices/data";
import { returnHooks } from "@/src/modules/buying/returns/data";
import { quoteHooks } from "@/src/modules/buying/quotes/data";
import { requisitionHooks } from "@/src/modules/buying/requisitions/data";
import { sampleHooks } from "@/src/modules/buying/samples/data";
import { countHooks, ALL as COUNT_ROWS } from "@/src/modules/stock/counts/data";
import { ALL as ALL_LEVELS, levelHooks } from "@/src/modules/stock/levels/data";
import { useMovements } from "@/src/modules/stock/ledger/data";
import { ALL as ALL_STYLES, stylesHooks } from "@/src/modules/stock/styles/data";
import { skusOf } from "@enzi/domain/product/style";
import { receiptHooks } from "@/src/modules/buying/receipts/data";
import { incomingHooks } from "@/src/modules/buying/shipments/data";
import { claimHooks } from "@/src/modules/money/claims/data";
import { transferHooks, ALL as ALL_TRANSFERS } from "@/src/modules/stock/transfers/data";
import { customerHooks, reviewHooks } from "@/src/modules/selling/customers/data";
import { orderHooks } from "@/src/modules/selling/orders/data";
import { shipmentHooks } from "@/src/modules/selling/shipments/repo";
import { sessionHooks } from "@/src/modules/selling/till/data";
import { arrivalHooks } from "@/src/modules/warehouse/arrivals/data";
import { pickShortHooks } from "@/src/modules/warehouse/pick-shorts/data";
import { techPackHooks } from "@/src/modules/making/tech-packs/data";
import { productionOrderHooks } from "@/src/modules/making/production-orders/data";
import { inspectionHooks } from "@/src/modules/making/inspections/data";
import { actionHooks } from "@/src/modules/making/actions/data";
import { jobberBillHooks } from "@/src/modules/buying/jobber-bills/data";
import { payablesOf, runHooks } from "@/src/modules/money/payment-runs/data";
import { settlementHooks } from "@/src/modules/money/store-money/data";
import { pendingPostings, usePostingData } from "@/src/modules/money/posting";
import { businessHooks } from "@/src/modules/selling/business-customers/data";
import { openInvoices } from "@enzi/domain/finance/receivables";
import { localToday } from "@enzi/domain/dates";
import { skuLabel } from "@/src/modules/stock/styles/data";
import { useSession } from "@/src/data/session";
import { useMemo } from "react";

import { buildAttention, itemsFor, type Attention, type Person } from "./engine";
import { usePolicies } from "@/src/data/policies";

/** Every item that needs someone (`all`), and the ones that are the current user's (`mine`). */
export function useAttention(): { loading: boolean; all: Attention[]; mine: Attention[]; user: Person; users: Person[] } {
  const { user, users } = useSession();
  const policies = usePolicies(); // the items' deadlines follow a changed limit
  const pos = poHooks.useList(ALL_ROWS);
  const rfqs = quoteHooks.useList(ALL_ROWS);
  const samples = sampleHooks.useList(ALL_ROWS);
  const requisitions = requisitionHooks.useList(ALL_ROWS);
  const returns = returnHooks.useList(ALL_ROWS);
  const invoices = invoiceHooks.useList(ALL_ROWS);
  const bills = jobberBillHooks.useList(ALL_ROWS);
  const counts = countHooks.useList(COUNT_ROWS);
  const transfers = transferHooks.useList(ALL_TRANSFERS);
  const movements = useMovements();
  const levels = levelHooks.useList(ALL_LEVELS);
  const styles = stylesHooks.useList(ALL_STYLES);
  const receipts = receiptHooks.useList(ALL_ROWS);
  const incoming = incomingHooks.useList(ALL_ROWS);
  const claims = claimHooks.useList(ALL_ROWS);
  const orders = orderHooks.useList(ALL_ROWS);
  const shipments = shipmentHooks.useList(ALL_ROWS);
  const reviews = reviewHooks.useList(ALL_ROWS);
  const customers = customerHooks.useList(ALL_ROWS);
  const sessions = sessionHooks.useList(ALL_ROWS);
  const arrivals = arrivalHooks.useList(ALL_ROWS);
  const pickShorts = pickShortHooks.useList(ALL_ROWS);
  const techPacks = techPackHooks.useList(ALL_ROWS);
  const productionOrders = productionOrderHooks.useList(ALL_ROWS);
  const inspections = inspectionHooks.useList(ALL_ROWS);
  const actions = actionHooks.useList(ALL_ROWS);
  const runs = runHooks.useList(ALL_ROWS);
  const settlements = settlementHooks.useList(ALL_ROWS);
  const posting = usePostingData();
  const businesses = businessHooks.useList(ALL_ROWS);
  const contractItems = useContractAttention();
  const m = useMasters();
  const warehouse = m.locations.find((l) => l.kind === "warehouse" && (l.bins?.length ?? 0) > 0);

  const loading = [pos, rfqs, samples, requisitions, returns, invoices, bills, counts, transfers, movements, styles, receipts, orders, shipments, reviews, customers, sessions, arrivals, pickShorts, techPacks, productionOrders, inspections, actions, runs, settlements, posting, businesses, incoming, claims].some((q) => q.isPending) || m.loading;
  const all = useMemo(
    () =>
      buildAttention(
        {
          pos: pos.data?.items ?? [],
          rfqs: rfqs.data?.items ?? [],
          samples: samples.data?.items ?? [],
          requisitions: requisitions.data?.items ?? [],
          returns: returns.data?.items ?? [],
          invoices: invoices.data?.items ?? [],
          counts: counts.data?.items ?? [],
          placeName: (id) => m.location(id)?.name ?? "the place",
          transfers: transfers.data?.items ?? [],
          receipts: receipts.data?.items ?? [],
          incoming: incoming.data?.items ?? [],
          claims: claims.data?.items ?? [],
          locationName: (id) => m.location(id)?.name ?? id,
          stock: {
            movements: movements.data ?? [],
            stores: m.locations.filter((l) => l.kind === "store" && l.status !== "inactive").map((l) => ({ id: l.id, name: l.name })),
            levels: levels.data?.items ?? [],
            activeSkuIds: (styles.data?.items ?? []).filter((s) => s.status === "active").flatMap(skusOf).map((k) => k.id),
          },
          orders: orders.data?.items ?? [],
          shipments: shipments.data?.items ?? [],
          reviews: reviews.data?.items ?? [],
          sessions: sessions.data?.items ?? [],
          customerName: (id) => customers.data?.items.find((c) => c.id === id)?.name ?? "A customer",
          arrivals: arrivals.data?.items ?? [],
          pickShorts: pickShorts.data?.items ?? [],
          warehouse: warehouse && { id: warehouse.id, name: warehouse.name },
          binZone: (locationId, binId) => m.location(locationId)?.bins?.find((b) => b.code === binId)?.zone,
          skuName: (id) => skuLabel(id, styles.data?.items ?? []),
          techPacks: techPacks.data?.items ?? [],
          productionOrders: productionOrders.data?.items ?? [],
          inspections: inspections.data?.items ?? [],
          actions: actions.data?.items ?? [],
          paymentRuns: runs.data?.items ?? [],
          payables: payablesOf(invoices.data?.items ?? [], pos.data?.items ?? [], bills.data?.items ?? [], m.suppliers),
          postingExceptions: posting.data ? pendingPostings(posting.data).exceptions : [],
          suppliers: m.suppliers,
          receivables: posting.data && openInvoices(posting.data.taxInvoices, posting.data.creditNotes, posting.data.customerReceipts ?? [], localToday()),
          businesses: businesses.data?.items ?? [],
          settlements: settlements.data?.items ?? [],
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
    [pos.data, rfqs.data, samples.data, requisitions.data, returns.data, invoices.data, bills.data, counts.data, transfers.data, movements.data, styles.data, levels.data, receipts.data, orders.data, shipments.data, reviews.data, customers.data, sessions.data, arrivals.data, pickShorts.data, techPacks.data, productionOrders.data, inspections.data, actions.data, runs.data, settlements.data, posting.data, businesses.data, incoming.data, claims.data, contractItems, users, user, m.suppliers, m.materials, m.locations, policies],
  );
  const mine = useMemo(() => itemsFor(all, user), [all, user]);
  return { loading, all, mine, user, users };
}
