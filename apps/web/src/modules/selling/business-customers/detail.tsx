"use client";

import type { Place } from "@enzi/domain/sales/business";
import { STATE_NAMES } from "@enzi/domain/sales/gst";
import { Badge, Button, DetailPanel, HistoryTimeline, formatDateTime, formatINR, toast } from "@enzi/ui";
import Link from "next/link";
import { useRef } from "react";
import { CustomerBalance } from "@/src/modules/money/receivables/page";
import { useSession } from "@/src/data/session";
import { editHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { gateFor } from "@/src/shell/record-gate";
import { toastFailure } from "@/src/shell/toast-failure";
import { OrdersOf } from "../business-orders/list";
import { businessHooks, useSaveBusiness } from "./data";

const address = (p: Place) => `${p.line}, ${p.city} ${p.pin}, ${STATE_NAMES[p.stateCode]}`;

export function BusinessCustomerDetail({ id }: { id: string }) {
  const { user, can } = useSession();
  const { data: c, isPending } = businessHooks.useOne(id);
  const save = useSaveBusiness();
  const busy = useRef(false);

  const gate = gateFor({ id, isPending, record: c, noun: "business customer", back: { label: "Back to business customers", href: "/selling/business-customers" }, loading: { eyebrow: "Selling", title: "Business customer" } });
  if (gate || !c) return gate;

  const setActive = async (active: boolean) => {
    if (busy.current) return;
    busy.current = true;
    try {
      const result = await save(
        c.id,
        (before) => {
          const { id: _id, createdAt: _c, updatedAt: _u, history: _h, ...rest } = before!;
          return { ...rest, active };
        },
        user,
      );
      toast(result.ok ? `${result.row.name} is ${active ? "in use again" : "switched off"}.` : result.error);
    } catch (e) {
      toastFailure(e);
    } finally {
      busy.current = false;
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Business customer"
        title={c.name}
        back={{ label: "Selling · Business customers", href: "/selling/business-customers" }}
        actions={
          <span className="flex gap-2">
            {(can("customer.manage") || can("money.post")) && (
              <Button asChild variant="outline">
                <Link href={editHref("business-customers", c.id)}>Edit</Link>
              </Button>
            )}
            {can("customer.manage") && (
              <Button variant="outline" onClick={() => setActive(!c.active)}>
                {c.active ? "Switch off" : "Use again"}
              </Button>
            )}
          </span>
        }
      />
      {!c.active && <Badge className="w-fit">Not in use</Badge>}
      <div className="grid gap-6 lg:grid-cols-2">
        <DetailPanel
          title="Profile"
          items={[
            { label: "GSTIN", value: c.gstin ?? "None" },
            { label: "Mobile", value: c.phone },
            { label: "Contact person", value: c.contact ?? "-" },
            { label: "Email", value: c.email ?? "-" },
            { label: "Billing address", value: address(c.billing) },
            { label: "Delivery address", value: address(c.delivery) },
          ]}
        />
        <DetailPanel
          title="Payment terms"
          items={[
            { label: "Days to pay", value: String(c.termsDays) },
            { label: "Credit limit", value: formatINR(c.creditLimit) },
            ...(c.termsDays === 0 && c.creditLimit === 0 ? [{ label: "Meaning", value: "Pay first" }] : []),
          ]}
        />
      </div>
      <CustomerBalance customerId={c.id} />
      <OrdersOf customerId={c.id} />
      {c.history.length > 0 && (
        <section className="flex flex-col gap-2" aria-label="History">
          <h2 className="font-display text-base font-semibold">History</h2>
          <HistoryTimeline entries={c.history.map((h) => ({ at: formatDateTime(h.at), text: `${h.text} · ${h.by}` }))} />
        </section>
      )}
    </div>
  );
}
