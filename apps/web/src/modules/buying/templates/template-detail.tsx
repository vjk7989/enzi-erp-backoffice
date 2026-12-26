"use client";

import {
  approveTemplate,
  archiveTemplate,
  isTemplateEditable,
  isTemplateUsable,
  rejectTemplate,
  submitTemplate,
  type PoTemplate,
} from "@enzi/domain/procurement/po-template";
import { Button, ConfirmDialog, DataTable, DetailPanel, EmptyState, Field, HistoryTimeline, Skeleton, Textarea, formatDateTime, toast } from "@enzi/ui";
import Link from "next/link";
import { useState, type ComponentProps } from "react";
import { useSession } from "@/src/data/session";
import { editHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { toastFailure } from "@/src/shell/toast-failure";
import { useMasters } from "../masters";
import { formatRate } from "../purchase-orders/format";
import { canApproveTemplates, canManageTemplates } from "./access";
import { templateHooks } from "./data";
import { TemplateStatusPill } from "./status-pill";

type Line = PoTemplate["lines"][number];

export function TemplateDetail({ id }: { id: string }) {
  const { user, can } = useSession();
  const m = useMasters();
  const { data: t, isPending } = templateHooks.useOne(id);
  const update = templateHooks.useUpdate();
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState("");
  const [noteError, setNoteError] = useState<string>();

  if (isPending || m.loading) return <Skeleton className="h-64 w-full" aria-busy />;
  if (!t) {
    return (
      <EmptyState
        title="We could not find this template."
        action={<Link href="/buying/templates" className="text-sm font-medium text-primary-text underline">Back to templates</Link>}
      />
    );
  }

  const manage = canManageTemplates(user);
  const approve = canApproveTemplates(user);
  const run = async (fn: () => PoTemplate, done: string) => {
    try {
      const next = fn();
      await update.mutateAsync({ id: t.id, patch: { status: next.status, history: next.history } });
      toast(done);
    } catch (e) {
      toastFailure(e);
    }
  };
  const now = () => new Date().toISOString();

  const send = () => run(() => submitTemplate(t, user.name, now()), "Sent for approval.");
  const approveIt = () => run(() => approveTemplate(t, user.name, now()), "The template is approved.");
  const archive = () => run(() => archiveTemplate(t, user.name, now()), "The template is archived.");
  const sendBack = async () => {
    if (!note.trim()) return setNoteError("Say why it is sent back.");
    await run(() => rejectTemplate(t, user.name, now(), note), "Sent back to draft.");
    setRejecting(false);
    setNote("");
    setNoteError(undefined);
  };

  const columns: ComponentProps<typeof DataTable<Line>>["columns"] = [
    { id: "material", header: "Material", accessorFn: (l) => m.materialLabel(l.materialId) },
    { accessorKey: "qty", header: "Quantity", meta: { numeric: true } },
    { accessorKey: "uom", header: "Unit" },
    { id: "rate", header: "Rate", meta: { numeric: true }, accessorFn: (l) => (l.rate === undefined ? "From the price list" : formatRate(l.rate, t.currency)) },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={t.supplierId ? m.supplierName(t.supplierId) : "Any supplier"}
        title={t.name}
        subtitle={
          t.status === "approved"
            ? "Approved. Start an order from it, or change it, which sends it back for approval."
            : t.status === "pending-approval"
              ? "Waiting for the founder to approve it."
              : t.status === "archived"
                ? "Archived. It can no longer start an order."
                : "Draft. Send it for approval before it can start an order."
        }
        back={{ label: "Buying · PO templates", href: "/buying/templates" }}
        actions={
          <>
            <TemplateStatusPill status={t.status} />
            {isTemplateUsable(t) && can("po.raise") && (
              <Button asChild>
                <Link href={`/buying/purchase-orders/new?fromTemplate=${encodeURIComponent(t.id)}`}>Start a PO from this template</Link>
              </Button>
            )}
            {manage && t.status === "draft" && <Button onClick={send}>Send for approval</Button>}
            {approve && t.status === "pending-approval" && (
              <>
                <Button onClick={approveIt}>Approve this template</Button>
                <Button variant="outline" onClick={() => setRejecting(true)}>Send it back</Button>
              </>
            )}
            {manage && isTemplateEditable(t) && (
              <Button variant="outline" asChild>
                <Link href={editHref("templates", t.id)}>Edit template</Link>
              </Button>
            )}
            {manage && t.status !== "archived" && (
              <ConfirmDialog
                trigger={<Button variant="destructive">Archive template</Button>}
                title="Archive this template?"
                description="It stays in the list but can no longer start an order."
                confirmLabel="Archive template"
                destructive
                onConfirm={archive}
              />
            )}
          </>
        }
      />
      {rejecting && (
        <div className="flex max-w-xl flex-col gap-3">
          <Field label="Why is it sent back?" htmlFor="tpl-note" error={noteError}>
            <Textarea id="tpl-note" value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <div className="flex gap-2">
            <Button onClick={sendBack}>Send back to draft</Button>
            <Button variant="ghost" onClick={() => setRejecting(false)}>Keep it waiting</Button>
          </div>
        </div>
      )}
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <section aria-labelledby="tpl-lines">
          <h2 id="tpl-lines" className="mb-2 font-display text-base font-semibold">What it orders</h2>
          <DataTable data={t.lines} columns={columns} caption={`${t.lines.length} ${t.lines.length === 1 ? "line" : "lines"}`} emptyText="No lines." />
          {t.notes && <p className="mt-4 text-sm">{t.notes}</p>}
        </section>
        <div className="flex flex-col gap-6">
          <DetailPanel
            title="Details"
            items={[
              { label: "Company", value: m.company(t.companyId)?.name ?? "Unknown" },
              { label: "Supplier", value: t.supplierId ? m.supplierName(t.supplierId) : "Any supplier" },
              { label: "Currency", value: t.currency },
            ]}
          />
          <HistoryTimeline entries={t.history.map((h) => ({ at: formatDateTime(h.at), text: `${h.text} · ${h.by}` }))} />
        </div>
      </div>
    </div>
  );
}
