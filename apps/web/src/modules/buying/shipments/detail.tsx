"use client";

/** One incoming shipment: dates, papers, what is still coming and, when it is lost, its claim (E33.3). */
import { can } from "@enzi/domain/access";
import { canReceive, lineRemaining } from "@enzi/domain/procurement/purchase-order";
import { localToday } from "@enzi/domain/dates";
import { goodsClaimValue } from "@enzi/domain/finance/claim";
import type { Result } from "@enzi/domain/procurement/requisition";
import { ARRIVAL_DOCUMENTS, missingDocuments, requiredDocuments } from "@enzi/domain/warehouse/arrival";
import { incomingState, onTheWay, type IncomingShipment } from "@enzi/domain/warehouse/incoming";
import { Button, Card, CardContent, CardHeader, CardTitle, Checkbox, DataTable, DetailPanel, Dialog, DialogContent, DialogTitle, EmptyState, Field, HistoryTimeline, Input, Skeleton, StatusPill, Textarea, formatDate, formatDateTime, toast } from "@enzi/ui";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRef, useState } from "react";
import { useSession } from "@/src/data/session";
import { useMasters } from "@/src/modules/buying/masters";
import { ALL_ROWS, poHooks } from "@/src/modules/buying/purchase-orders/data";
import { receiptHooks } from "@/src/modules/buying/receipts/data";
import { useActor } from "@/src/modules/buying/requisitions/ctx";
import { ClaimCard } from "@/src/modules/money/claims/claim-card";
import { arrivalHooks } from "@/src/modules/warehouse/arrivals/data";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { toastFailure } from "@/src/shell/toast-failure";
import { departIncoming, endIncomingNow, incomingHooks, moveIncomingDate, recordIncomingStep, setIncomingPapers } from "./data";
import { HOW, STATES } from "./list";

const back = { label: "Buying · Incoming shipments", href: "/buying/shipments" };
type DateStep = keyof IncomingShipment["dates"];
const STEP_LABELS: Record<DateStep, string> = { departed: "Departure", landed: "Landing", cleared: "Customs clearance", arrives: "Arrival" };

/** One question in a dialog: a date or a reason. A refusal shows its sentence and the dialog stays. */
type Ask = { title: string; label: string; kind: "date" | "reason"; action: string; start: string; save: (value: string) => Promise<Result<IncomingShipment>> };

function AskDialog({ ask, onClose }: { ask: Ask; onClose: () => void }) {
  const qc = useQueryClient();
  const [value, setValue] = useState(ask.start);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const submit = async () => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError("");
    try {
      const r = await ask.save(value);
      if (!r.ok) return setError(r.error);
      await qc.invalidateQueries();
      onClose();
    } catch (e) {
      toastFailure(e);
    } finally {
      working.current = false;
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent aria-describedby={undefined}>
        <DialogTitle className="font-display text-base font-semibold">{ask.title}</DialogTitle>
        <Field label={ask.label} htmlFor="ish-ask">
          {ask.kind === "date" ? (
            <Input id="ish-ask" type="date" value={value} onChange={(e) => setValue(e.target.value)} />
          ) : (
            <Textarea id="ish-ask" rows={3} value={value} onChange={(e) => setValue(e.target.value)} />
          )}
        </Field>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="mt-2 flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Not yet
          </Button>
          <Button loading={busy} onClick={() => void submit()}>
            {ask.action}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** The ticked papers and the two numbers. Keyed by the stored papers, so only a change to those starts it again. */
function Papers({ s, editable }: { s: IncomingShipment; editable: boolean }) {
  const qc = useQueryClient();
  const { ctx } = useActor();
  const [documents, setDocuments] = useState(s.documents);
  const [billOfEntryNo, setBillOfEntryNo] = useState(s.billOfEntryNo ?? "");
  const [transportNo, setTransportNo] = useState(s.transportNo ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const missing = missingDocuments(s);
  const save = async () => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError("");
    try {
      const r = await setIncomingPapers(s.id, documents, billOfEntryNo, transportNo, ctx());
      if (!r.ok) return setError(r.error);
      await qc.invalidateQueries();
      toast("The papers are saved.");
    } catch (e) {
      toastFailure(e);
    } finally {
      working.current = false;
      setBusy(false);
    }
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Papers</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        {missing.length > 0 && <p role="status">Missing: {missing.join(", ")}.</p>}
        {ARRIVAL_DOCUMENTS.filter((d) => requiredDocuments(s.crossBorder).includes(d.key)).map((d) => (
          <label key={d.key} className="flex items-center gap-2">
            <Checkbox disabled={!editable} checked={documents[d.key]} onChange={(e) => setDocuments({ ...documents, [d.key]: e.target.checked })} />
            {d.label}
          </label>
        ))}
        {s.crossBorder && (
          <Field label="Bill of entry number" htmlFor="ish-boe">
            <Input id="ish-boe" disabled={!editable} value={billOfEntryNo} onChange={(e) => setBillOfEntryNo(e.target.value)} />
          </Field>
        )}
        <Field label="Transport number" htmlFor="ish-transport-no">
          <Input id="ish-transport-no" disabled={!editable} value={transportNo} onChange={(e) => setTransportNo(e.target.value)} />
        </Field>
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        {editable && (
          <div>
            <Button variant="outline" loading={busy} onClick={() => void save()}>
              Save papers
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function IncomingDetail({ id }: { id: string }) {
  const { user } = useSession();
  const { ctx } = useActor();
  const m = useMasters();
  const { data: s, isLoading } = incomingHooks.useOne(id);
  const { data: arrivals } = arrivalHooks.useList(ALL_ROWS);
  const { data: receipts } = receiptHooks.useList(ALL_ROWS);
  const { data: pos } = poHooks.useList(ALL_ROWS);
  const [ask, setAsk] = useState<Ask>();

  if (isLoading || !arrivals || !receipts || !pos || m.loading) return <Skeleton className="h-64 w-full" aria-busy />;
  if (!s) {
    return <EmptyState title="We could not find this shipment." action={<Button asChild variant="outline"><Link href={back.href}>Back to incoming shipments</Link></Button>} />;
  }

  const editable = s.status === "open" && can(user, "po.transition");
  const came = arrivals.items.filter((a) => a.shipmentId === s.id);
  const through = new Set(came.map((a) => a.id));
  const receivedLines = receipts.items.filter((r) => r.status === "posted" && r.arrivalId !== undefined && through.has(r.arrivalId)).flatMap((r) => r.lines);
  const gateDay = came.map((a) => a.arrivedAt.slice(0, 10)).sort()[0];
  const state = STATES[incomingState(s, arrivals.items, receipts.items)];

  // One button per order that still has goods of this shipment to come.
  const toArrive =
    s.status === "open" && can(user, "receipt.post")
      ? pos.items.filter(
          (p) =>
            canReceive(p) &&
            s.lines.some((l) => {
              const line = l.poId === p.id ? p.lines.find((x) => x.id === l.poLineId) : undefined;
              return !!line && lineRemaining(line) > 0 && l.qty > receivedLines.filter((r) => r.poLineId === l.poLineId).reduce((t, r) => t + r.qty, 0);
            }),
        )
      : [];

  const depart = async (on: string) => {
    const r = await departIncoming(s.id, on, ctx(), localToday());
    if (r.ok) toast(r.notMoved.length > 0 ? `Departure saved. Orders left as they are: ${r.notMoved.join(", ")}.` : "Departure saved.");
    return r;
  };
  const record = (step: Exclude<DateStep, "arrives">) =>
    setAsk({
      title: `Record the ${STEP_LABELS[step].toLowerCase()}`,
      label: "Date it happened",
      kind: "date",
      action: "Save date",
      start: localToday(),
      save: (on) => (step === "departed" ? depart(on) : recordIncomingStep(s.id, step, on, ctx(), localToday())),
    });
  const move = (step: DateStep, planned: string) =>
    setAsk({
      title: `Move the planned ${STEP_LABELS[step].toLowerCase()}`,
      label: "New planned date",
      kind: "date",
      action: "Move date",
      start: planned,
      save: (on) => moveIncomingDate(s.id, step, on, ctx(), localToday()),
    });
  const end = (to: "lost" | "cancelled") =>
    setAsk({
      title: to === "lost" ? `Mark ${s.number} lost` : `Cancel ${s.number}`,
      label: "Reason",
      kind: "reason",
      action: to === "lost" ? "Mark lost" : "Cancel shipment",
      start: "",
      save: (reason) => endIncomingNow(s.id, to, reason, ctx()),
    });

  const rows = s.lines.map((l) => {
    const po = pos.items.find((p) => p.id === l.poId);
    const line = po?.lines.find((x) => x.id === l.poLineId);
    const uom = line?.uom ?? "";
    return {
      id: l.poLineId,
      poId: l.poId,
      order: po?.number ?? "—",
      material: (line && m.material(line.materialId)?.name) ?? "—",
      shipped: `${l.qty} ${uom}`,
      received: `${receivedLines.filter((r) => r.poLineId === l.poLineId).reduce((t, r) => t + r.qty, 0)} ${uom}`,
      coming: `${onTheWay(s, l.poLineId, arrivals.items, receipts.items)} ${uom}`,
    };
  });
  type Row = (typeof rows)[number];
  const columns = [
    { id: "order", header: "Order", accessorFn: (r: Row) => r.order, cell: ({ row }: { row: { original: Row } }) => <Link href={recordHref("purchase-orders", row.original.poId)} className="font-mono text-primary-text underline">{row.original.order}</Link> },
    { id: "material", header: "Material", accessorFn: (r: Row) => r.material },
    { id: "shipped", header: "Shipped", accessorFn: (r: Row) => r.shipped, meta: { numeric: true } },
    { id: "received", header: "Received", accessorFn: (r: Row) => r.received, meta: { numeric: true } },
    { id: "coming", header: "Still coming", accessorFn: (r: Row) => r.coming, meta: { numeric: true } },
  ];
  const steps = (["departed", "landed", "cleared", "arrives"] as const).flatMap((k) => (s.dates[k] ? [{ key: k, step: s.dates[k] }] : []));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Incoming shipment"
        title={s.number}
        subtitle={`From ${m.supplierName(s.supplierId)}`}
        back={back}
        actions={
          editable && came.length === 0 ? (
            <Button variant="destructive" onClick={() => end(s.dates.departed.actual ? "lost" : "cancelled")}>
              {s.dates.departed.actual ? "Mark lost" : "Cancel"}
            </Button>
          ) : undefined
        }
      />
      <div>
        <StatusPill tone={state.tone}>{state.label}</StatusPill>
      </div>
      {toArrive.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {toArrive.map((p) => (
            <Button key={p.id} asChild>
              <Link href={`/warehouse/arrivals/new?shipment=${encodeURIComponent(s.id)}&po=${encodeURIComponent(p.id)}`}>Record arrival for {p.number}</Link>
            </Button>
          ))}
        </div>
      )}
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Dates</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          {steps.map(({ key, step }) => {
            const actual = key === "arrives" ? gateDay : "actual" in step ? step.actual : undefined;
            return (
              <div key={key} role="group" aria-label={STEP_LABELS[key]} className="flex flex-wrap items-center gap-3">
                <span className="w-40 font-semibold">{STEP_LABELS[key]}</span>
                <span>Planned {formatDate(step.planned)}</span>
                <span className="flex-1">{actual ? `Happened ${formatDate(actual)}` : "Not yet"}</span>
                {editable && !actual && (
                  <>
                    {key !== "arrives" && (
                      <Button size="sm" onClick={() => record(key)}>
                        Record date
                      </Button>
                    )}
                    <Button size="sm" variant="outline" onClick={() => move(key, step.planned)}>
                      Move date
                    </Button>
                  </>
                )}
              </div>
            );
          })}
        </CardContent>
      </Card>
      <DataTable data={rows} columns={columns as never} caption="Quantities are in the unit each line was ordered in." />
      <Papers key={JSON.stringify([s.documents, s.billOfEntryNo])} s={s} editable={editable} />
      {s.status === "lost" && (
        <ClaimCard
          source={{ type: "incoming-shipment", id: s.id }}
          suggestion={{ companyId: s.companyId, currency: s.currency, against: s.carrier, about: `${s.number} was lost on the way.`, value: goodsClaimValue(s.lines, pos.items) }}
        />
      )}
      <DetailPanel
        title="Shipment"
        items={[
          { label: "Carrier", value: s.carrier || "—" },
          { label: "How", value: HOW[s.mode] },
          { label: "Delivered to", value: m.location(s.deliverToId)?.name ?? "—" },
        ]}
      />
      <HistoryTimeline entries={s.history.map((h) => ({ at: formatDateTime(h.at), text: h.text }))} />
      {ask && <AskDialog ask={ask} onClose={() => setAsk(undefined)} />}
    </div>
  );
}
