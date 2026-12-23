"use client";

import { ACTIONS, ROLES, can } from "@enzi/domain/access";
import type { UserRole } from "@enzi/domain";
import { APPROVAL_DOCUMENTS, ApprovalRuleSchema, approvePermission, type ApprovalDocument, type ApprovalRule } from "@enzi/domain/procurement/approvals";
import {
  Button,
  DataTable,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Field,
  FieldError,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  StatusPill,
  formatINR,
  statusTone,
  toast,
} from "@enzi/ui";
import { useState, type ComponentProps } from "react";

import { approvalRuleHooks, useApprovalRules } from "@/src/modules/approvals/data";
import { DelegationsSection } from "@/src/modules/approvals/delegations-section";
import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";

const DOCUMENT_LABEL: Record<ApprovalDocument, string> = { po: "Purchase order", template: "PO template", "work-order": "Work order" };
const roleLabel = (id: string) => ROLES.find((r) => r.id === id)?.label ?? id;
const rightLabel = (document: ApprovalDocument) => ACTIONS.find((a) => a.key === approvePermission(document))!.label;
const mayApprove = (role: UserRole, document: ApprovalDocument) => can({ role }, approvePermission(document));
type Columns = ComponentProps<typeof DataTable<ApprovalRule>>["columns"];
const NONE = "none";

export function ApprovalRulesPage() {
  const { user } = useSession();
  const manage = can(user, "approvals.manage");
  const { rules } = useApprovalRules();
  const update = approvalRuleHooks.useUpdate();
  const [editing, setEditing] = useState<ApprovalRule | "new" | null>(null);

  const [refusal, setRefusal] = useState<string>();

  const toggle = async (r: ApprovalRule) => {
    setRefusal(undefined);
    // The schema refuses such a rule with a thrown error nobody would see, so say why first.
    const lacking = r.active ? undefined : r.levels.find((role) => !mayApprove(role, r.document));
    if (lacking) return setRefusal(`${r.name} stays off: ${roleLabel(lacking)} no longer has "${rightLabel(r.document)}". Edit the rule or change the role's rights first.`);
    await update.mutateAsync({ id: r.id, patch: { active: !r.active } });
    toast(r.active ? `${r.name} is switched off.` : `${r.name} is switched on.`);
  };

  const columns: Columns = [
    { accessorKey: "name", header: "Rule" },
    { id: "document", header: "Applies to", accessorFn: (r) => DOCUMENT_LABEL[r.document] },
    {
      id: "value",
      header: "Value",
      accessorFn: (r) => r.minValueInr,
      cell: ({ row: { original: r } }) => (r.maxValueInr === undefined ? `${formatINR(r.minValueInr)} and above` : `${formatINR(r.minValueInr)} to ${formatINR(r.maxValueInr)}`),
      meta: { numeric: true },
    },
    { id: "levels", header: "Approved by", accessorFn: (r) => r.levels.map(roleLabel).join(" then ") },
    {
      id: "status",
      header: "Status",
      accessorFn: (r) => (r.active ? "Active" : "Switched off"),
      cell: ({ row: { original: r } }) => <StatusPill tone={statusTone(r.active ? "open" : "held")}>{r.active ? "Active" : "Switched off"}</StatusPill>,
    },
    ...(manage
      ? ([
          {
            id: "actions",
            header: "Actions",
            enableSorting: false,
            cell: ({ row: { original: r } }) => (
              <span className="flex gap-2">
                <Button variant="outline" size="sm" aria-label={`Edit ${r.name}`} onClick={() => setEditing(r)}>
                  Edit
                </Button>
                <Button variant="ghost" size="sm" aria-label={`${r.active ? "Switch off" : "Switch on"} ${r.name}`} onClick={() => void toggle(r)}>
                  {r.active ? "Switch off" : "Switch on"}
                </Button>
              </span>
            ),
          },
        ] as Columns)
      : []),
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Settings"
        title="Approval rules"
        subtitle={manage ? "Which orders need approval before they go out, and who approves each level." : "Which orders need approval before they go out. Only the founder can change these."}
        back={{ label: "Settings", href: "/settings" }}
        actions={manage && <Button onClick={() => setEditing("new")}>Add a rule</Button>}
      />
      <p role="note" className="rounded-md bg-highlight p-3 text-sm text-status-amber-foreground">
        Demo thresholds — ENZI to confirm.
      </p>
      {refusal && <FieldError>{refusal}</FieldError>}
      <DataTable data={rules} columns={columns} caption={`${rules.length} rules. When several match, the one with the most levels applies.`} />
      <DelegationsSection />
      {editing && <RuleDialog rule={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function RuleDialog({ rule, onClose }: { rule?: ApprovalRule; onClose: () => void }) {
  const create = approvalRuleHooks.useCreate();
  const update = approvalRuleHooks.useUpdate();
  const [name, setName] = useState(rule?.name ?? "");
  const [document, setDocument] = useState<ApprovalDocument>(rule?.document ?? "po");
  const [min, setMin] = useState(String(rule?.minValueInr ?? ""));
  const [max, setMax] = useState(rule?.maxValueInr === undefined ? "" : String(rule.maxValueInr));
  const [levels, setLevels] = useState<(UserRole | typeof NONE)[]>([rule?.levels[0] ?? "founder", rule?.levels[1] ?? NONE, rule?.levels[2] ?? NONE]);
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Only roles that hold the approve action for this kind of document can ever decide a level.
  const options = ROLES.filter((r) => mayApprove(r.id, document));
  // A level naming any other role stays on screen until the person replaces or removes it.
  const lacks = (l: UserRole | typeof NONE): l is UserRole => l !== NONE && !mayApprove(l, document);

  const save = async () => {
    if (levels.some(lacks)) return;
    const chosen = levels.filter((l): l is UserRole => l !== NONE);
    const now = new Date().toISOString();
    const parsed = ApprovalRuleSchema.safeParse({
      id: rule?.id ?? "new",
      createdAt: rule?.createdAt ?? now,
      updatedAt: now,
      document,
      name,
      minValueInr: min.trim() === "" ? NaN : Number(min),
      ...(max.trim() === "" ? {} : { maxValueInr: Number(max) }),
      levels: chosen,
      active: rule?.active ?? true,
    });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const i of parsed.error.issues) next[String(i.path[0])] ??= i.code === "invalid_type" ? "Enter a number." : i.message;
      return setErrors(next);
    }
    const { id: _id, createdAt: _c, updatedAt: _u, ...input } = parsed.data;
    if (rule) await update.mutateAsync({ id: rule.id, patch: input });
    else await create.mutateAsync(input);
    toast(rule ? `${input.name} saved.` : `${input.name} added.`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogTitle className="font-display text-base font-semibold">{rule ? "Edit this rule" : "Add a rule"}</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">Values are the document total in rupees, tax and charges included.</DialogDescription>
        <Field label="Name" htmlFor="rule-name" error={errors.name}>
          <Input id="rule-name" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Applies to" htmlFor="rule-document">
          <Select value={document} onValueChange={(v) => setDocument(v as ApprovalDocument)}>
            <SelectTrigger id="rule-document">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {APPROVAL_DOCUMENTS.map((d) => (
                <SelectItem key={d} value={d}>
                  {DOCUMENT_LABEL[d]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="From value (₹)" htmlFor="rule-min" error={errors.minValueInr}>
            <Input id="rule-min" inputMode="numeric" value={min} onChange={(e) => setMin(e.target.value)} />
          </Field>
          <Field label="Up to value (₹, optional)" htmlFor="rule-max" error={errors.maxValueInr}>
            <Input id="rule-max" inputMode="numeric" value={max} onChange={(e) => setMax(e.target.value)} />
          </Field>
        </div>
        {levels.map((l, i) => (
          <Field key={i} label={`Level ${i + 1}`} htmlFor={`rule-level-${i}`} error={lacks(l) ? `${roleLabel(l)} no longer has "${rightLabel(document)}". Pick another role or remove this level.` : i === 0 ? errors.levels : undefined}>
            <Select value={l} onValueChange={(v) => setLevels((s) => s.map((x, j) => (j === i ? (v as UserRole) : x)))}>
              <SelectTrigger id={`rule-level-${i}`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(i > 0 || l === NONE || lacks(l)) && <SelectItem value={NONE}>No level {i + 1}</SelectItem>}
                {lacks(l) && <SelectItem value={l}>{roleLabel(l)} (no longer allowed to approve)</SelectItem>}
                {options.map((r) => (
                  <SelectItem key={r.id} value={r.id}>
                    {r.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        ))}
        <div className="flex justify-end gap-2">
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <Button onClick={() => void save()}>{rule ? "Save the rule" : "Add the rule"}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
