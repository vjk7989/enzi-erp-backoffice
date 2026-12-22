"use client";

import { localToday } from "@enzi/domain/dates";
import { isIndia, TDS_SECTIONS } from "@enzi/domain/finance/tds";
import type { Supplier } from "@enzi/domain";
import { supplierOrderLines } from "@enzi/domain/procurement/receipt";
import { isCommitted } from "@enzi/domain/procurement/purchase-order";
import { leadTimeLabel, supplierPerformance } from "@enzi/domain/procurement/supplier-performance";
import { contractStatus } from "@enzi/domain/procurement/contract";
import { approveProblem, kycChecklist } from "@enzi/domain/procurement/supplier-kyc";
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  DetailPanel,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  EmptyState,
  Field,
  HistoryTimeline,
  KpiTile,
  StatusPill,
  Textarea,
  formatDateTime,
  formatINRCompact,
  statusTone,
  toast,
} from "@enzi/ui";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { useLogActivity, useActivity } from "@/src/data/activity";
import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";
import { gateFor } from "@/src/shell/record-gate";
import { contractHooks, today } from "../contracts/data";
import { poHooks } from "../purchase-orders/data";
import { PoStatusPill } from "../purchase-orders/ui";
import { receiptHooks } from "../receipts/data";
import { returnHooks } from "../returns/data";
import { scorecardRows } from "../reports/aggregate";
import { formatDay } from "../contracts/format";
import { ALL, supplierHooks, verifyBank } from "./data";
import { SupplierStatusPill } from "./status-pill";
import { READ_ONLY } from "../read-only";
import { editHref, recordHref } from "@/src/shell/links";

const MSME_LABEL = { micro: "Micro", small: "Small", medium: "Medium" } as const;

/** The section and the rate tdsFor would use: higher with no PAN, lower for a P (person) or H (HUF) PAN where there is one. */
function tdsText({ tdsSection, pan }: Supplier) {
  if (!tdsSection) return "Not set";
  const { label, pct, individualPct, noPanPct } = TDS_SECTIONS[tdsSection];
  return `${label} · ${!pan ? noPanPct : "PH".includes(pan[3]) ? (individualPct ?? pct) : pct} %`;
}
const pct = (v: number | null) => (v === null ? "–" : `${v}%`);

export function SupplierDetail({ id }: { id: string }) {
  const router = useRouter();
  const { user, users, can } = useSession();
  const verifying = useRef(false);
  const approving = useRef(false);
  const qc = useQueryClient();
  const manage = can("supplier.manage");
  const { data: supplier, isPending } = supplierHooks.useOne(id);
  const update = supplierHooks.useUpdate();
  const remove = supplierHooks.useRemove();
  const { data: contracts = { items: [] } } = contractHooks.useList({ ...ALL, filters: { supplierId: id } });
  const { data: orders = { items: [] } } = poHooks.useList({ ...ALL, filters: { supplierId: id } });
  const { data: receipts = { items: [] } } = receiptHooks.useList(ALL);
  const { data: returns = { items: [] } } = returnHooks.useList(ALL);
  const { data: history = [] } = useActivity("supplier", id);
  const log = useLogActivity();
  const [holdOpen, setHoldOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [showBlocked, setShowBlocked] = useState(false);
  const [approveError, setApproveError] = useState("");

  const gate = gateFor({ id, isPending, record: supplier, noun: "supplier", back: { label: "Back to suppliers", href: "/buying/suppliers" }, loading: { eyebrow: "Buying", title: "Supplier" } });
  if (gate || !supplier) return gate;

  const blockedBy = contracts.items.length;
  const orderCount = orders.items.length;
  const thisYear = localToday().slice(0, 4);
  const live = orders.items.filter(isCommitted);
  const finished = live.filter((p) => p.status === "received" || p.status === "closed");
  const perf = supplierPerformance(supplierOrderLines(finished, receipts.items));
  const spend = supplierPerformance(supplierOrderLines(live.filter((p) => p.orderDate.startsWith(thisYear)), receipts.items)).spendInr;
  const open = live.filter((p) => !finished.includes(p));
  const card = scorecardRows(live, receipts.items, returns.items, localToday())[0];

  const hold = async () => {
    if (!manage) return void toast(READ_ONLY);
    const why = reason.trim();
    await update.mutateAsync({ id, patch: { status: "on-hold", holdReason: why } });
    await log({ recordType: "supplier", recordId: id, by: user.name, text: `Put on hold: ${why}` });
    setHoldOpen(false);
    setReason("");
    toast(`${supplier.name} is on hold. No new purchase orders can be raised for them.`);
  };
  const release = async () => {
    if (!manage) return void toast(READ_ONLY);
    await update.mutateAsync({ id, patch: { status: "active", holdReason: undefined } });
    await log({ recordType: "supplier", recordId: id, by: user.name, text: "Released from hold" });
    toast(`${supplier.name} is released and can get new purchase orders.`);
  };
  const approve = async () => {
    const problem = approveProblem(supplier, user);
    setApproveError(problem ?? "");
    if (problem || approving.current) return;
    approving.current = true;
    try {
      await update.mutateAsync({ id, patch: { onboarding: undefined } });
      await log({ recordType: "supplier", recordId: id, by: user.name, text: "Approved the supplier" });
      toast(`${supplier.name} is approved. Orders can be raised now.`);
    } finally {
      approving.current = false;
    }
  };
  const verify = async () => {
    if (!supplier.bank || verifying.current) return;
    if (!can("bank.verify")) return void toast("Only finance or a founder can verify bank details.");
    verifying.current = true;
    try {
      const r = await verifyBank(id, user, nameOf);
      if (!r.ok) return void toast(r.error);
      await qc.invalidateQueries({ queryKey: ["suppliers"] });
      await qc.invalidateQueries({ queryKey: ["activity"] });
      toast("The bank details are verified.");
    } finally {
      verifying.current = false;
    }
  };
  const nameOf = (uid: string) => users.find((u) => u.id === uid)?.name ?? uid;
  const destroy = async () => {
    if (!manage) return void toast(READ_ONLY);
    await remove.mutateAsync(id);
    await log({ recordType: "supplier", recordId: id, by: user.name, text: `Deleted ${supplier.name}` });
    toast(`${supplier.name} is deleted.`);
    router.push("/buying/suppliers");
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={supplier.kind}
        title={supplier.name}
        subtitle={`Based in ${supplier.country}. Pays in ${supplier.currency}, ${supplier.paymentTerms}.`}
        back={{ label: "Buying · Suppliers", href: "/buying/suppliers" }}
        actions={
          manage && (
          <>
            <Button asChild>
              <Link href={editHref("suppliers", id)}>Edit supplier</Link>
            </Button>
            {supplier.status === "on-hold" ? (
              <Button variant="outline" onClick={release}>
                Release from hold
              </Button>
            ) : (
              <Button variant="outline" onClick={() => setHoldOpen(true)}>
                Put on hold
              </Button>
            )}
            {blockedBy + orderCount > 0 ? (
              <Button variant="destructive" onClick={() => setShowBlocked(true)}>
                Delete supplier
              </Button>
            ) : (
              <ConfirmDialog
                trigger={<Button variant="destructive">Delete supplier</Button>}
                title={`Delete ${supplier.name}?`}
                description="This removes the supplier from the list. It cannot be undone."
                confirmLabel="Delete supplier"
                destructive
                onConfirm={destroy}
              />
            )}
          </>
          )
        }
      />

      {supplier.status === "on-hold" && (
        <p className="flex items-center gap-2 text-sm">
          <SupplierStatusPill supplier={supplier} />
          <span>{supplier.holdReason || "No reason was written down."}</span>
        </p>
      )}
      {supplier.onboarding === "pending" && supplier.status !== "on-hold" && (
        <p className="flex items-center gap-2 text-sm">
          <SupplierStatusPill supplier={supplier} />
        </p>
      )}
      {showBlocked && (
        <p role="status" className="rounded-md bg-highlight p-3 text-sm text-status-amber-foreground">
          {supplier.name} cannot be deleted because{" "}
          {[
            blockedBy > 0 && `${blockedBy} ${blockedBy === 1 ? "contract refers" : "contracts refer"}`,
            orderCount > 0 && `${orderCount} ${orderCount === 1 ? "purchase order refers" : "purchase orders refer"}`,
          ]
            .filter(Boolean)
            .join(" and ")}{" "}
          to them. Close out what refers to them first, or put the supplier on hold instead.
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="flex flex-col gap-6">
          {supplier.onboarding === "pending" && (
            <Card>
              <CardHeader>
                <CardTitle>
                  <h2>Onboarding</h2>
                </CardTitle>
                <p className="text-sm text-muted-foreground">The founder approves a new supplier before the first order.</p>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <ul className="m-0 list-none p-0">
                  {kycChecklist(supplier).map((i) => (
                    <li key={i.label} className="flex items-center justify-between gap-3 border-b border-border py-2 text-sm last:border-b-0">
                      {i.label}
                      <StatusPill tone={i.done ? "green" : "amber"}>{i.done ? "Done" : "Missing"}</StatusPill>
                    </li>
                  ))}
                </ul>
                {can("supplier.approve") ? (
                  <Button className="w-fit" onClick={approve}>
                    Approve supplier
                  </Button>
                ) : (
                  <p className="text-sm text-muted-foreground">Only the founder approves new suppliers.</p>
                )}
                {approveError && (
                  <p role="alert" className="text-sm text-destructive">
                    {approveError}
                  </p>
                )}
              </CardContent>
            </Card>
          )}
          <section aria-labelledby="perf-title" className="flex flex-col gap-3">
            <h2 id="perf-title" className="font-display text-base font-semibold">
              How they perform
            </h2>
            {live.length === 0 ? (
              <Card>
                <EmptyState title="No orders yet with this supplier." description="On-time, short and spend figures appear after the first order." />
              </Card>
            ) : (
              <>
                <div className="grid gap-4 sm:grid-cols-3">
                  <KpiTile label="Delivered on time" value={pct(perf.onTimePct)} />
                  <KpiTile label="Short on quantity" value={pct(perf.shortPct)} />
                  <KpiTile label="Spend this year" value={formatINRCompact(spend)} />
                  <KpiTile label="QC pass rate" value={pct(card?.qcPassPct ?? null)} />
                  <KpiTile label="Claims" value={pct(card?.claimPct ?? null)} />
                  <KpiTile label="Lead-time variance" value={leadTimeLabel(card?.leadVarianceDays ?? null)} />
                </div>
                {card && (
                  <p className="text-sm">
                    Standing: {card.standing} — {card.reason}
                  </p>
                )}
              </>
            )}
          </section>

          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Open purchase orders</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              {open.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nothing is open with this supplier.</p>
              ) : (
                <ul className="m-0 list-none p-0">
                  {open.map((p) => (
                    <li key={p.id} className="flex items-center justify-between gap-3 border-b border-border py-2 text-sm last:border-b-0">
                      <Link href={recordHref("purchase-orders", p.id)} className="font-mono font-medium text-primary-text underline">
                        {p.number}
                      </Link>
                      <span className="flex items-center gap-2 text-muted-foreground">
                        {p.purpose}
                        <PoStatusPill status={p.status} />
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Contracts</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              {contracts.items.length === 0 ? (
                <p className="text-sm text-muted-foreground">There is no contract with this supplier.</p>
              ) : (
                <ul className="m-0 list-none p-0">
                  {contracts.items.map((c) => {
                    const status = contractStatus(c, today());
                    return (
                      <li key={c.id} className="flex items-center justify-between gap-3 border-b border-border py-2 text-sm last:border-b-0">
                        <Link href={recordHref("contracts", c.id)} className="font-medium text-primary-text underline">
                          {c.title}
                        </Link>
                        <span className="flex items-center gap-2 text-muted-foreground">
                          Ends {formatDay(c.endDate)}
                          <StatusPill tone={statusTone(status === "expiring" ? "held" : status === "active" ? "open" : "closed")}>
                            {status}
                          </StatusPill>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="flex flex-col gap-6">
          <DetailPanel
            title="Profile"
            items={[
              { label: "Kind", value: <span className="capitalize">{supplier.kind}</span> },
              { label: "Country", value: supplier.country },
              { label: "Currency", value: supplier.currency },
              { label: "Terms", value: supplier.paymentTerms },
              { label: "Rating", value: `${supplier.rating} of 5` },
              ...(isIndia(supplier.country)
                ? [{ label: "MSME", value: supplier.msme === "no" ? "Not an MSME" : supplier.msme ? `${MSME_LABEL[supplier.msme]} · ${supplier.udyam}` : "Not recorded" }, { label: "TDS section", value: tdsText(supplier) }]
                : []),
              { label: "Status", value: <SupplierStatusPill supplier={supplier} /> },
            ]}
          />
          <DetailPanel
            title="Contacts"
            items={
              supplier.contacts.length
                ? supplier.contacts.map((c, i) => ({
                    label: `${c.name}${i === 0 ? " (main)" : ""}${c.role ? `, ${c.role}` : ""}`,
                    value: [c.email, c.phone].filter(Boolean).join(" · ") || "No details",
                  }))
                : [{ label: "None", value: "Add a contact by editing the supplier." }]
            }
          />
          {(supplier.address || supplier.gstin || supplier.pan || supplier.bank) && (
            <DetailPanel
              title="Address, tax and bank"
              items={[
                ...(supplier.address
                  ? [{ label: "Address", value: [supplier.address.line1, supplier.address.line2, supplier.address.city, supplier.address.state, supplier.address.pin, supplier.address.country].filter(Boolean).join(", ") }]
                  : []),
                ...(supplier.gstin ? [{ label: "GSTIN", value: supplier.gstin }] : []),
                ...(supplier.pan ? [{ label: "PAN", value: supplier.pan }] : []),
                ...(supplier.bank
                  ? [
                      { label: "Bank account", value: `${supplier.bank.accountName}, account ending ${supplier.bank.accountNo.slice(-4)}` },
                      ...(supplier.bank.ifsc ? [{ label: "IFSC", value: supplier.bank.ifsc }] : []),
                      ...(supplier.bank.swift ? [{ label: "SWIFT", value: supplier.bank.swift }] : []),
                      {
                        label: "Verification",
                        value: supplier.bank.verifiedBy ? (
                          <span>Verified by {nameOf(supplier.bank.verifiedBy)}{supplier.bank.verifiedAt ? ` on ${formatDay(supplier.bank.verifiedAt)}` : ""}</span>
                        ) : (
                          <span className="flex flex-wrap items-center gap-2">
                            <StatusPill tone="amber">Not verified</StatusPill>
                            {can("bank.verify") && (
                              <Button size="sm" variant="outline" onClick={verify}>
                                Verify bank details
                              </Button>
                            )}
                          </span>
                        ),
                      },
                    ]
                  : []),
              ]}
            />
          )}
          {history.length > 0 && (
            <HistoryTimeline entries={history.map((h) => ({ at: formatDateTime(h.at), text: `${h.text} · ${h.by}` }))} />
          )}
        </div>
      </div>

      <Dialog open={holdOpen} onOpenChange={setHoldOpen}>
        <DialogContent>
          <DialogTitle className="font-display text-base font-semibold">Put {supplier.name} on hold?</DialogTitle>
          <DialogDescription className="text-sm text-muted-foreground">
            No new purchase orders can be raised for them until you release them. Orders already placed carry on.
          </DialogDescription>
          <Field label="Why are you holding them?" htmlFor="hold-reason">
            <Textarea id="hold-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <div className="flex justify-end gap-2">
            <DialogClose asChild>
              <Button variant="outline">Cancel</Button>
            </DialogClose>
            <Button disabled={reason.trim() === ""} onClick={hold}>
              Put on hold
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
