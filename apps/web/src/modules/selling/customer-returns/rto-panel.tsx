"use client";

import { can } from "@enzi/domain/access";
import { WEB_LOCATION_ID } from "@enzi/domain/sales/order";
import { Button, toast } from "@enzi/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useSession } from "@/src/data/session";
import { recordHref } from "@/src/shell/links";
import { ALL, orderHooks } from "../orders/data";
import { shipmentHooks } from "../shipments/data";
import { mayWorkAt, useReturnAction } from "./actions";
import { customerReturnHooks } from "./data";

/** Parcels the courier is bringing back that have not been received yet. */
export function RtoPanel() {
  const { user } = useSession();
  const router = useRouter();
  const act = useReturnAction();
  const { data: shipments } = shipmentHooks.useList(ALL);
  const { data: returns } = customerReturnHooks.useList(ALL);
  const { data: orders } = orderHooks.useList(ALL);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const taken = new Set((returns?.items ?? []).map((r) => r.shipmentId));
  const waiting = (shipments?.items ?? []).filter((s) => s.status === "rto-in-transit" && !taken.has(s.id));
  const orderNo = new Map((orders?.items ?? []).map((o) => [o.id, o.number]));
  if (waiting.length === 0) return null;

  const receive = async (shipmentId: string) => {
    setBusy(shipmentId);
    try {
      const res = await act({ kind: "rto", shipmentId });
      if (!res.ok) {
        setError(res.error);
        return toast(res.error);
      }
      setError("");
      toast("Courier return received. It now waits for inspection.");
      router.push(recordHref("customer-returns", res.id));
    } finally {
      setBusy("");
    }
  };

  return (
    <section aria-labelledby="rto-title" className="flex flex-col gap-3 rounded-lg border border-border p-4">
      <h2 id="rto-title" className="font-display text-base font-semibold">
        Receive courier return (RTO)
      </h2>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <ul className="flex flex-col gap-2 text-sm">
        {waiting.map((s) => (
          <li key={s.id} className="flex items-center justify-between gap-3">
            <span>
              <Link href={recordHref("shipments", s.id)} className="font-mono text-[13px] text-primary-text underline">
                {s.number}
              </Link>{" "}
              for {orderNo.get(s.orderId) ?? s.orderId}, {s.lines.reduce((n, l) => n + l.qty, 0)} pcs, {s.carrier ?? "courier"} {s.trackingNo ?? ""}
            </span>
            {can(user, "salesReturn.inspect") && mayWorkAt(user, WEB_LOCATION_ID) && (
              <Button size="sm" loading={busy === s.id} disabled={busy !== "" && busy !== s.id} onClick={() => receive(s.id)}>
                Receive
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
