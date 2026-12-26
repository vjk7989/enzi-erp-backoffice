import { LATE_REASON_LABELS } from "@enzi/domain/procurement/purchase-order";
import { exFactoryNow, lateStages, type ProductionOrder } from "@enzi/domain/production/order";
import { stageLabel } from "@enzi/domain/production/stages";
import { isLate, type CorrectiveAction } from "@enzi/domain/production/corrective-action";
import type { Inspection } from "@enzi/domain/production/inspection";
import type { TechPack } from "@enzi/domain/production/tech-pack";
import { formatDate } from "@enzi/ui";
import { recordHref } from "@/src/shell/links";
import { addDays, firstWithRole, make, type Attention, type AttentionData, type Person } from "./engine";

export interface MakingData {
  techPacks?: TechPack[];
  productionOrders?: ProductionOrder[];
  inspections?: Inspection[];
  actions?: CorrectiveAction[];
}

const KIND_LABELS: Record<Inspection["kind"], string> = { mill: "Mill", incoming: "Incoming", inline: "In-line", final: "Final", warehouse: "Warehouse" };
const stageName = (stage: string) => (stage === "exFactory" ? "Ex-factory" : stageLabel(stage));

const qcUsers = (users: Person[]) => users.filter((u) => u.role === "qc" && u.status !== "inactive").map((u) => u.id);

/** Tech packs in review wait for the founder. */
function techPackItems(d: AttentionData, today: string): Attention[] {
  const founder = firstWithRole(d.users, "founder");
  return (d.techPacks ?? [])
    .filter((t) => t.status === "in-review")
    .map((t) => {
      const sent = [...t.history].reverse().find((h) => /sent version/.test(h.text));
      const href = recordHref("tech-packs", t.id);
      return make(
        {
          id: `techpack-${t.id}-awaiting`,
          kind: "techpack-awaiting",
          title: `Tech pack ${t.number} v${t.version} is waiting for your approval`,
          detail: `v${t.version}${sent ? ` sent by ${sent.by}` : " sent for approval"}`,
          recordHref: href,
          ownerId: founder,
          dueAt: today,
          severity: "warning",
          pill: "Tech pack to approve",
          recordId: t.id,
          ref: t.number,
          body: "Approve it, or send it back to the designer with a note. Production orders use only approved packs.",
          actions: [{ label: "Open the tech pack", variant: "primary", href }],
        },
        today,
      );
    });
}

/** A production order with a stage past its planned day: the sourcing lead owns it; critical once ex-factory has passed. */
function productionLateItems(d: AttentionData, today: string): Attention[] {
  return (d.productionOrders ?? []).flatMap((o) => {
    const late = lateStages(o, today);
    if (late.length === 0) return [];
    const owner = d.pos.find((p) => p.id === o.poId)?.ownerId;
    const ownerId = (owner && d.users.some((u) => u.id === owner && u.status !== "inactive") ? owner : "") || firstWithRole(d.users, "sourcing") || firstWithRole(d.users, "founder");
    const names = late.map((l) => stageName(l.stage));
    const reasons = late.flatMap((l) => {
      const r = o.lateReasons[l.stage];
      return r ? [`${stageName(l.stage)}: ${LATE_REASON_LABELS[r.reason]}${r.note ? ` (${r.note})` : ""}`] : [];
    });
    const finish = o.revisions?.length ? ` · New finish date ${formatDate(exFactoryNow(o))}` : "";
    const href = recordHref("production-orders", o.id);
    return [
      make(
        {
          id: `production-${o.id}-late`,
          kind: "production-late",
          title: `${o.number} is running late: ${names.join(", ").toLowerCase()}`,
          detail: `Late: ${names.join(", ")}${reasons.length ? ` · ${reasons.join("; ")}` : ""}${finish}`,
          recordHref: href,
          ownerId,
          dueAt: late.reduce((min, l) => (l.due < min ? l.due : min), late[0]!.due),
          severity: late.some((l) => l.stage === "exFactory") ? "critical" : "warning",
          pill: "Production late",
          recordId: o.id,
          ref: o.number,
          body: `${names.join(", ")} ${late.length === 1 ? "is" : "are"} past the planned day. Ask the factory for a new date and record the reason.`,
          actions: [{ label: "Open the order", variant: "primary", href }],
        },
        today,
      ),
    ];
  });
}

/** Planned inspections due today or earlier go to every active qc user. */
function inspectionDueItems(d: AttentionData, today: string): Attention[] {
  return (d.inspections ?? [])
    .filter((i) => i.status === "planned" && i.plannedOn <= today)
    .flatMap((i) => {
      const href = recordHref("inspections", i.id);
      const place = d.locationName?.(i.locationId) ?? i.locationId;
      return qcUsers(d.users).map((ownerId) =>
        make(
          {
            id: `inspection-${i.id}-due-${ownerId}`,
            kind: "inspection-due",
            title: `${KIND_LABELS[i.kind]} inspection ${i.number} is due`,
            detail: `${KIND_LABELS[i.kind]} · ${place}`,
            recordHref: href,
            ownerId,
            dueAt: i.plannedOn,
            severity: "warning",
            pill: "Inspection due",
            recordId: i.id,
            ref: i.number,
            body: `Planned for ${i.plannedOn} at ${place}. Record the result when it is done.`,
            actions: [{ label: "Open the inspection", variant: "primary", href }],
          },
          today,
        ),
      );
    });
}

/** A failed inspection sent to rework whose later round is missing or still planned goes to every active qc user. */
function reinspectionItems(d: AttentionData, today: string): Attention[] {
  const all = d.inspections ?? [];
  return all
    .filter((i) => i.status === "failed" && i.outcome === "rework" && !all.some((x) => x.previousId === i.id && x.status !== "planned"))
    .flatMap((i) => {
      const href = recordHref("inspections", i.id);
      const place = d.locationName?.(i.locationId) ?? i.locationId;
      return qcUsers(d.users).map((ownerId) =>
        make(
          {
            id: `inspection-${i.id}-reinspect-${ownerId}`,
            kind: "reinspection-needed",
            title: `${i.number} failed and went to rework: re-inspect`,
            detail: `${KIND_LABELS[i.kind]} · ${place}`,
            recordHref: href,
            ownerId,
            dueAt: addDays(today, 0),
            severity: "critical",
            pill: "Re-inspect",
            recordId: i.id,
            ref: i.number,
            body: "The lot went to rework. Inspect it again and record the result before it ships.",
            actions: [{ label: "Open the inspection", variant: "primary", href }],
          },
          today,
        ),
      );
    });
}

/** A late corrective action goes to its owner and to quality; one marked done asks quality to check it. */
function actionItems(d: AttentionData & MakingData, today: string): Attention[] {
  return (d.actions ?? []).flatMap((a) => {
    const late = isLate(a, today);
    if (!late && a.status !== "done") return [];
    const active = d.users.some((u) => u.id === a.ownerId && u.status !== "inactive");
    const owners = new Set([...(late && active ? [a.ownerId] : []), ...qcUsers(d.users)]);
    const href = recordHref("actions", a.id);
    const supplier = d.supplierName(a.supplierId);
    return [...owners].map((ownerId) =>
      make(
        {
          id: `action-${a.id}-${late ? "late" : "check"}-${ownerId}`,
          kind: late ? "action-late" : "action-check",
          title: late ? `${a.number} is past its due date: ${supplier}` : `${a.number} is done: check it`,
          detail: `${supplier} · ${a.problem}`,
          recordHref: href,
          ownerId,
          dueAt: late ? a.dueOn : today,
          severity: "warning",
          pill: late ? "Action late" : "Action to check",
          recordId: a.id,
          ref: a.number,
          body: late ? `${a.problem} Fix it and mark the action done.` : `Marked done: ${a.fix ?? ""} Check it, then close it or send it back.`,
          actions: [{ label: "Open the action", variant: "primary", href }],
        },
        today,
      ),
    );
  });
}

export const makingItems = (d: AttentionData & MakingData, today: string): Attention[] => [
  ...techPackItems(d, today),
  ...productionLateItems(d, today),
  ...inspectionDueItems(d, today),
  ...reinspectionItems(d, today),
  ...actionItems(d, today),
];
