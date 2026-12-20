"use client";

import { can, canSee } from "@enzi/domain/access";
import { localToday } from "@enzi/domain/dates";
import { STATE_NAMES, type StateAbbr } from "@enzi/domain/sales/gst";
import { buildTransferDoc, docGstins, TRANSFER_DOC_THRESHOLD, TRANSFER_DOC_TITLE, type TransferDoc } from "@enzi/domain/warehouse/transfer-doc";
import { Button, Card, EmptyState, Field, Input, Skeleton, formatDate, formatINR, toast } from "@enzi/ui";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { useSession } from "@/src/data/session";
import { locationHooks } from "@/src/modules/buying/masters";
import { useGstRegistrations } from "@/src/modules/settings/gstins/data";
import { AccessDenied } from "@/src/shell/access-denied";
import { recordHref } from "@/src/shell/links";
import { useHsnCodes } from "@/src/modules/stock/tax/data";
import { ALL as ALL_STYLES, skuLabel, stylesHooks } from "@/src/modules/stock/styles/data";
import { transferHooks } from "@/src/modules/stock/transfers/data";
import { makeTransferDoc, saveEwb, transferDocHooks } from "./data";

/** Whole rupees as ₹23,814; paise only when there are some. */
const money = (n: number) => (Number.isInteger(n) ? formatINR(n) : `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const placeOfSupply = (to: Pick<TransferDoc["to"], "state" | "stateCode">) => `${STATE_NAMES[to.state as StateAbbr] ?? to.state} (${to.stateCode})`;

type Doc = Omit<TransferDoc, "id" | "createdAt" | "updatedAt">;

function Party({ title, p }: { title: string; p: TransferDoc["from"] }) {
  return (
    <section className="flex flex-col gap-0.5 text-sm">
      <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground print:text-black">{title}</h2>
      <p className="font-medium">{p.legalName}</p>
      <p>GSTIN <span className="font-mono">{p.gstin}</span></p>
      <p>{p.address}</p>
      <p>State: {p.state} ({p.stateCode})</p>
    </section>
  );
}

function Invoice({ doc, styles }: { doc: Doc; styles: Parameters<typeof skuLabel>[1] }) {
  const e = doc.ewb;
  return (
    <article className="mx-auto w-full max-w-[210mm] bg-card p-8 text-foreground shadow-sm print:max-w-none print:p-0 print:text-black print:shadow-none">
      <header className="flex items-start justify-between gap-6 border-b border-border pb-4">
        <h1 className="font-display text-2xl font-semibold">{TRANSFER_DOC_TITLE}</h1>
        <div className="text-right text-sm">
          <p className="font-mono">{doc.number}</p>
          <p>{formatDate(doc.date)}</p>
        </div>
      </header>
      <div className="grid grid-cols-2 gap-6 py-4">
        <Party title="Supplier" p={doc.from} />
        <Party title="Recipient" p={doc.to} />
      </div>
      <p className="pb-3 text-sm">Place of supply: {placeOfSupply(doc.to)}</p>
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-y border-border text-left">
            <th className="px-2 py-1.5">Item</th>
            <th className="px-2 py-1.5">HSN</th>
            <th className="px-2 py-1.5 text-right">Qty</th>
            <th className="px-2 py-1.5 text-right">Rate</th>
            <th className="px-2 py-1.5 text-right">Taxable</th>
            <th className="px-2 py-1.5 text-right">IGST %</th>
            <th className="px-2 py-1.5 text-right">IGST</th>
          </tr>
        </thead>
        <tbody>
          {doc.lines.map((l, i) => (
            <tr key={`${l.skuId}-${i}`} className="break-inside-avoid border-b border-border">
              <td className="px-2 py-1.5">{skuLabel(l.skuId, styles)}</td>
              <td className="px-2 py-1.5 font-mono">{l.hsn}</td>
              <td className="px-2 py-1.5 text-right font-mono">{l.qty}</td>
              <td className="px-2 py-1.5 text-right font-mono">{money(l.rate)}</td>
              <td className="px-2 py-1.5 text-right font-mono">{money(l.taxable)}</td>
              <td className="px-2 py-1.5 text-right font-mono">{l.gstPct}%</td>
              <td className="px-2 py-1.5 text-right font-mono">{money(l.igst)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="ml-auto mt-4 grid w-64 grid-cols-2 gap-1 text-sm">
        <dt>Taxable value</dt>
        <dd className="text-right font-mono">{money(doc.taxable)}</dd>
        <dt>IGST</dt>
        <dd className="text-right font-mono">{money(doc.igst)}</dd>
        <dt className="font-semibold">Total</dt>
        <dd className="text-right font-mono font-semibold">{money(doc.total)}</dd>
      </dl>
      <section className="mt-6 flex flex-col gap-0.5 text-sm">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground print:text-black">Transport</h2>
        <p>Vehicle: {e.vehicleNo ?? "—"}</p>
        <p>Transporter: {e.transporter ?? "—"}</p>
        <p>Distance: {e.distanceKm ? `${e.distanceKm} km` : "—"}</p>
        <p>E-way bill: {e.ewbNo ?? "—"}</p>
      </section>
      <footer className="mt-6 border-t border-border pt-3 text-xs text-muted-foreground print:text-black">Stock transfer between GSTINs of the same company (demo default, ENZI to confirm).</footer>
    </article>
  );
}

function EwbCard({ doc, editable }: { doc: TransferDoc; editable: boolean }) {
  const { user } = useSession();
  const qc = useQueryClient();
  const [vehicleNo, setVehicleNo] = useState(doc.ewb.vehicleNo ?? "");
  const [transporter, setTransporter] = useState(doc.ewb.transporter ?? "");
  const [distanceKm, setDistanceKm] = useState(doc.ewb.distanceKm?.toString() ?? "");
  const [ewbNo, setEwbNo] = useState(doc.ewb.ewbNo ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const needed = doc.total > TRANSFER_DOC_THRESHOLD;

  const save = async () => {
    setSaving(true);
    try {
      const r = await saveEwb(doc.transferId, { vehicleNo, transporter, distanceKm, ewbNo }, user);
      if (!r.ok) return setError(r.error);
      setError(null);
      setVehicleNo(r.doc.ewb.vehicleNo ?? "");
      setDistanceKm(r.doc.ewb.distanceKm?.toString() ?? "");
      setEwbNo(r.doc.ewb.ewbNo ?? "");
      await qc.invalidateQueries({ queryKey: ["transfer-docs"] });
      toast("E-way bill saved.");
    } finally {
      setSaving(false);
    }
  };

  const clear = () => setError(null);
  return (
    <Card className="gap-3 px-5 py-4 print:hidden" aria-label="E-way bill">
      <h2 className="font-display text-base font-semibold">E-way bill</h2>
      <p className="text-sm text-muted-foreground">{needed ? "Needed before dispatch: over ₹50,000." : "Optional: ₹50,000 or less."}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Vehicle number" htmlFor="ewb-vehicle">
          <Input id="ewb-vehicle" value={vehicleNo} disabled={!editable} onChange={(e) => (setVehicleNo(e.target.value), clear())} />
        </Field>
        <Field label="Transporter" htmlFor="ewb-transporter">
          <Input id="ewb-transporter" value={transporter} disabled={!editable} onChange={(e) => (setTransporter(e.target.value), clear())} />
        </Field>
        <Field label="Distance (km)" htmlFor="ewb-distance">
          <Input id="ewb-distance" inputMode="numeric" value={distanceKm} disabled={!editable} onChange={(e) => (setDistanceKm(e.target.value), clear())} />
        </Field>
        <Field label="E-way bill number" htmlFor="ewb-no">
          <Input id="ewb-no" inputMode="numeric" value={ewbNo} disabled={!editable} onChange={(e) => (setEwbNo(e.target.value), clear())} />
        </Field>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {editable ? (
        <div>
          <Button loading={saving} onClick={() => void save()}>
            Save e-way bill
          </Button>
        </div>
      ) : null}
    </Card>
  );
}

/** The tax invoice of one transfer (the id is the transfer's): printable, with its e-way bill card. */
export function TransferDocPage({ id }: { id: string }) {
  const { user } = useSession();
  const qc = useQueryClient();
  const { data: transfer, isLoading } = transferHooks.useOne(id);
  const { data: docs } = transferDocHooks.useList({ pageSize: 10_000, filters: { transferId: id } });
  const { registrations, isPending: regPending } = useGstRegistrations();
  const { data: sites } = locationHooks.useList({ pageSize: 10_000 });
  const { data: styles } = stylesHooks.useList(ALL_STYLES);
  const { codes, isPending: hsnPending } = useHsnCodes();
  const [making, setMaking] = useState(false);

  if (!canSee(user, "warehouse")) return <AccessDenied area="Warehouse" />;
  if (isLoading || !docs || regPending || hsnPending || !styles || !sites) return <Skeleton className="h-40 w-full" aria-busy />;
  if (!transfer) return <EmptyState title="We can't find that transfer." action={<Button asChild variant="outline"><Link href="/warehouse">Back to the warehouse</Link></Button>} />;

  const doc = docs.items.find((d) => d.transferId === id);
  const gstins = docGstins(transfer, registrations);
  const siteName = (locId: string) => sites.items.find((l) => l.id === locId)?.name ?? locId;
  const bar = (
    <div className="flex gap-2 print:hidden">
      {doc ? <Button onClick={() => window.print()}>Print or save as PDF</Button> : null}
      <Button variant="outline" asChild>
        <Link href={recordHref("transfers", transfer.id)}>Back to {transfer.number}</Link>
      </Button>
    </div>
  );
  const note = (text: string) => (
    <div className="flex flex-col gap-4">
      {bar}
      <p role="status" className="rounded-md bg-muted px-4 py-3 text-sm">{text}</p>
    </div>
  );

  if (!doc) {
    if (!gstins) {
      const reg = registrations.find((r) => r.locationIds.includes(transfer.fromLocationId));
      const same = reg && reg.locationIds.includes(transfer.toLocationId);
      return note(
        same
          ? `${siteName(transfer.fromLocationId)} and ${siteName(transfer.toLocationId)} share GSTIN ${reg.gstin}, so this transfer needs no tax document.`
          : `${siteName(transfer.fromLocationId)} and ${siteName(transfer.toLocationId)} do not have separate GSTINs, so this transfer needs no tax document.`,
      );
    }
    if (transfer.status === "requested") return note(`Pick ${transfer.number} first. The tax invoice uses the picked pieces.`);
    if (transfer.status === "cancelled") return note(`${transfer.number} was cancelled, so there is no tax invoice.`);
    if (transfer.status !== "picked") return note(`No tax invoice was made for ${transfer.number}. It was sent before tax invoices were made here.`);
    const built = buildTransferDoc({ transfer, registrations, styles: styles.items, hsn: codes, today: localToday(), existingNumbers: [] });
    const make = async () => {
      setMaking(true);
      try {
        const r = await makeTransferDoc(transfer.id, user);
        if (!r.ok) return toast(r.error);
        await qc.invalidateQueries({ queryKey: ["transfer-docs"] });
        toast(`${r.doc.number} is made.`);
      } finally {
        setMaking(false);
      }
    };
    return (
      <div className="flex flex-col gap-4">
        {bar}
        {built.ok ? (
          <>
            <p role="status" className="rounded-md bg-muted px-4 py-3 text-sm print:hidden">Preview: the tax invoice is not made yet.</p>
            <Invoice doc={built.doc} styles={styles.items} />
          </>
        ) : (
          <p role="alert" className="text-sm text-destructive">{built.error}</p>
        )}
        {can(user, "transfer.dispatch") && built.ok ? (
          <div className="print:hidden">
            <Button loading={making} onClick={() => void make()}>
              Make tax invoice
            </Button>
          </div>
        ) : null}
      </div>
    );
  }

  const void_ = transfer.status === "cancelled";
  return (
    <div className="flex flex-col gap-4">
      {bar}
      {void_ ? <p role="status" className="rounded-md bg-status-amber px-4 py-3 text-sm text-status-amber-foreground print:hidden">{`${transfer.number} was cancelled, so ${doc.number} is void.`}</p> : null}
      <Invoice doc={doc} styles={styles.items} />
      <EwbCard doc={doc} editable={transfer.status === "picked" && can(user, "transfer.dispatch")} />
    </div>
  );
}
