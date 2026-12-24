"use client";

import { ACTIONS, AREAS, ROLES, applyRight, rightProblem, type Right } from "@enzi/domain/access";
import type { UserRole } from "@enzi/domain";
import { Badge, Button, Card, CardContent, Checkbox, ConfirmDialog, Field, FieldError, FieldHint, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, toast } from "@enzi/ui";
import { useState } from "react";

import { readRights, saveRights, useRolePermissions } from "@/src/data/role-permissions";
import { useSession } from "@/src/data/session";
import { approvalRuleRepo, useApprovalRules } from "@/src/modules/approvals/data";
import { AccessDenied } from "@/src/shell/access-denied";
import { PageHeader } from "@/src/shell/page-header";

/** The founder's and the auditor's rights are fixed, so they are not offered. */
const EDITABLE = ROLES.filter((r) => r.id !== "founder" && r.id !== "auditor");

const byDefault = ({ kind, key, role }: Omit<Right, "allowed">) =>
  ((kind === "area" ? AREAS.find((a) => a.id === key) : ACTIONS.find((a) => a.key === key))?.roles as readonly string[] | undefined)?.includes(role) ?? false;

/** A fixed right is refused even when it is "changed" to what it already is. */
const isFixed = (right: Omit<Right, "allowed">) => !!rightProblem([], { ...right, allowed: byDefault(right) }, []);

export function RoleEdit() {
  const { can } = useSession();
  const stored = useRolePermissions();
  const { rules, loading } = useApprovalRules();
  const [role, setRole] = useState<UserRole>(EDITABLE[0]!.id);
  const [edits, setEdits] = useState<Right[]>([]);
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);

  if (!can("users.manage")) return <AccessDenied area="Roles and permissions" />;

  const draft = edits.reduce<readonly Right[]>(applyRight, stored);
  const label = EDITABLE.find((r) => r.id === role)!.label;

  const reset = (next: UserRole = role) => {
    setRole(next);
    setEdits([]);
    setError(undefined);
  };

  /** Checks every change again against what is stored now, then saves all of them or none. */
  const save = async (changes: readonly Right[], done: string) => {
    setSaving(true);
    try {
      const now = (await approvalRuleRepo.list({ pageSize: 500 })).items;
      let next = readRights();
      for (const change of changes) {
        const problem = rightProblem(next, change, now);
        if (problem) return setError(problem);
        next = applyRight(next, change);
      }
      await saveRights(next);
      reset();
      toast(done);
    } finally {
      setSaving(false);
    }
  };

  const backToDefaults = () => {
    const changes = readRights()
      .filter((r) => r.role === role && !isFixed(r))
      .map((r) => ({ ...r, allowed: byDefault(r) }));
    // An area comes on before its actions and goes off after them.
    const order = (r: Right) => (r.kind === "action" ? 1 : r.allowed ? 0 : 2);
    void save(changes.sort((a, b) => order(a) - order(b)), `${label} is back to the defaults.`);
  };

  const row = (kind: Right["kind"], key: string, name: string, description?: string) => {
    const right = { role, kind, key };
    const fixed = isFixed(right);
    const changed = fixed ? undefined : draft.find((r) => r.role === role && r.kind === kind && r.key === key);
    const checked = changed?.allowed ?? byDefault(right);
    const change = { ...right, allowed: !checked };
    const reason = loading ? undefined : rightProblem(draft, change, rules);
    const id = `right-${kind}-${key}`;
    return (
      <div key={id} className="flex items-start gap-3">
        <Checkbox
          id={id}
          className="mt-0.5"
          checked={checked}
          disabled={loading || saving || !!reason}
          aria-describedby={`${id}-hint`}
          onChange={() => {
            setEdits((e) => [...e, change]);
            setError(undefined);
          }}
        />
        <div className="min-w-0">
          <span className="flex flex-wrap items-center gap-2">
            <Label htmlFor={id}>{name}</Label>
            {changed && <Badge variant="outline">Changed</Badge>}
          </span>
          <div id={`${id}-hint`}>
            {description && <FieldHint>{description}</FieldHint>}
            {reason && <FieldHint>{reason}</FieldHint>}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Settings"
        title="Change what a role can do"
        subtitle="Choose a role, tick what it may see and do, then save."
        back={{ label: "Roles and permissions", href: "/settings/roles" }}
      />
      <p role="note" className="rounded-md bg-highlight p-3 text-sm text-status-amber-foreground">
        This is a demo. Roles hide and refuse actions in this browser; they are not real security.
      </p>
      <Field label="Role" htmlFor="role">
        <Select value={role} onValueChange={(v) => reset(v as UserRole)}>
          <SelectTrigger id="role">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {EDITABLE.map((r) => (
              <SelectItem key={r.id} value={r.id}>
                {r.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      {AREAS.map((area) => (
        <Card key={area.id} role="group" aria-label={area.label}>
          <CardContent className="flex flex-col gap-3">
            {row("area", area.id, `See ${area.label}`)}
            <div className="flex flex-col gap-3 pl-7">{ACTIONS.filter((a) => a.area === area.id).map((a) => row("action", a.key, a.label, a.description))}</div>
          </CardContent>
        </Card>
      ))}
      {error && <FieldError>{error}</FieldError>}
      <div className="flex flex-wrap justify-end gap-2">
        <ConfirmDialog
          trigger={
            <Button variant="outline" disabled={saving || !stored.some((r) => r.role === role && !isFixed(r))}>
              Back to defaults
            </Button>
          }
          title={`Put ${label} back to the defaults?`}
          description="Every change saved for this role is cleared."
          confirmLabel="Back to defaults"
          onConfirm={backToDefaults}
        />
        <Button loading={saving} disabled={edits.length === 0} onClick={() => void save(edits, `${label} saved.`)}>
          Save
        </Button>
      </div>
    </div>
  );
}
