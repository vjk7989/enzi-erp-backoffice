"use client";

import { ROLES } from "@enzi/domain/access";
import { budgetMeterText, budgetUse } from "@enzi/domain/procurement/budget";
import { approvalDocument, decideApproval, poTotals, type PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import { canDecide, currentLevel } from "@enzi/domain/procurement/approvals";
import { Button, Field, Skeleton, Textarea, formatINR, toast } from "@enzi/ui";
import { useState } from "react";
import { useActingUser } from "@/src/modules/approvals/data";
import { useBudgets } from "../../buying/budgets/data";
import { useMasters } from "../../buying/masters";
import { poHooks } from "../../buying/purchase-orders/data";
import { useProductTree } from "../../stock/product-setup/data";
import { toastFailure } from "@/src/shell/toast-failure";

const big = "flex min-h-12 w-full items-center justify-center text-lg";
const roleLabel = (id: string) => ROLES.find((r) => r.id === id)?.label ?? id;

export function HandheldApprovals() {
  const user = useActingUser();
  const m = useMasters();
  const tree = useProductTree();
  const { budgets } = useBudgets();
  const { data, isPending } = poHooks.useList({ pageSize: 10_000 });
  if (isPending || m.loading) return <Skeleton className="h-40 w-full" aria-busy />;

  const all = data?.items ?? [];
  const mine = all
    .filter((p) => p.status === "pending-approval" && p.approval && canDecide(p.approval, approvalDocument(p), user))
    .sort((a, b) => (a.approval?.submittedAt ?? "").localeCompare(b.approval?.submittedAt ?? ""));
  return (
    <>
      <h1 className="text-xl font-bold">Approvals</h1>
      {mine.length === 0 ? (
        <p className="text-base text-muted-foreground">Nothing waits for your approval.</p>
      ) : (
        mine.map((po) => {
          const budget = budgets.find((b) => b.id === po.budgetId);
          const label = budget ? `${budget.season} · ${tree.departments.find((d) => d.id === budget.departmentId)?.name ?? "A department that is no longer listed"}` : undefined;
          return <Card key={po.id} po={po} supplier={m.supplier(po.supplierId)?.name ?? "the supplier"} meter={budget && label ? budgetMeterText(label, budgetUse(budget, all, po)) : undefined} />;
        })
      )}
    </>
  );
}

function Card({ po, supplier, meter }: { po: PurchaseOrder; supplier: string; meter?: string }) {
  const user = useActingUser();
  const update = poHooks.useUpdate();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const approval = po.approval!;
  const i = currentLevel(approval);
  const level = approval.levels[i];
  const delegator = level.role === user.role ? undefined : user.actsFor.find((a) => a.role === level.role)?.name;
  const jobWork = approvalDocument(po) === "work-order";

  const act = async (action: { type: "approve" } | { type: "reject"; note: string }) => {
    if (saving) return;
    setSaving(true);
    try {
      const next = decideApproval(po, action, user, new Date().toISOString());
      await update.mutateAsync({ id: po.id, patch: { status: next.status, history: next.history, approval: next.approval } });
      toast(action.type === "reject" ? "Rejected. The order is back to draft." : next.status === "sent" ? `Approved and ${jobWork ? "released" : "sent"} to ${supplier}.` : "Approved. It moves to the next level.");
    } catch (e) {
      toastFailure(e);
      setSaving(false);
    }
  };

  return (
    <section aria-label={po.number} className="flex flex-col gap-2 rounded-lg bg-card p-4 shadow-card">
      <p className="font-mono text-lg font-semibold">{po.number}</p>
      <p className="text-base">{supplier}</p>
      {po.purpose ? <p className="text-base text-muted-foreground">{po.purpose}</p> : null}
      <p className="font-mono text-lg font-semibold">{formatINR(poTotals(po).totalInr)}</p>
      <p className="text-sm text-muted-foreground">{`Level ${i + 1} of ${approval.levels.length} · ${roleLabel(level.role)}${delegator ? ` · for ${delegator}` : ""}`}</p>
      {meter ? <p className="text-sm">{meter}</p> : null}
      {rejecting ? (
        <>
          <Field label="Reason" htmlFor="m-reject-reason">
            <Textarea id="m-reject-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <Button variant="destructive" className={big} disabled={saving} onClick={() => void act({ type: "reject", note: reason })}>
            Reject it
          </Button>
        </>
      ) : (
        <>
          <Button className={big} disabled={saving} onClick={() => void act({ type: "approve" })}>
            Approve
          </Button>
          <Button variant="outline" className={big} disabled={saving} onClick={() => setRejecting(true)}>
            Reject
          </Button>
        </>
      )}
    </section>
  );
}
