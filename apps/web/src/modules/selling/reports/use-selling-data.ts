"use client";

import { orderStatus, type Order } from "@enzi/domain/sales/order";
import { useMemo } from "react";
import { customerReturnHooks } from "../customer-returns/data";
import { ALL, orderHooks } from "../orders/data";
import { shipmentHooks } from "../shipments/data";
import { useCreditNotes, useTaxInvoices } from "../tax-invoices/data";
import { sessionHooks } from "../till/data";

/** Everything the Selling overview and reports read, with the order status worked out from each order's shipments. */
export function useSellingData() {
  const inv = useTaxInvoices();
  const cn = useCreditNotes();
  const ord = orderHooks.useList(ALL);
  const shp = shipmentHooks.useList(ALL);
  const ret = customerReturnHooks.useList(ALL);
  const ses = sessionHooks.useList(ALL);
  const orders = useMemo(() => ord.data?.items ?? [], [ord.data]);
  const shipments = useMemo(() => shp.data?.items ?? [], [shp.data]);
  const status = useMemo(() => (o: Order) => orderStatus(o, shipments.filter((s) => s.orderId === o.id)), [shipments]);
  return {
    loading: inv.isPending || cn.isPending || ord.isPending || shp.isPending || ret.isPending || ses.isPending,
    invoices: inv.data ?? [],
    notes: cn.data ?? [],
    orders,
    shipments,
    returns: ret.data?.items ?? [],
    sessions: ses.data?.items ?? [],
    status,
  };
}
