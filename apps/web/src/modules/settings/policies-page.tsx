"use client";

import { can } from "@enzi/domain/access";
import { POLICIES, policy, type PolicyKey } from "@enzi/domain/policy";
import { Button, DataTable, Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, Field, Input, toast } from "@enzi/ui";
import { useMemo, useState, type ComponentProps } from "react";

import { savePolicy, usePolicies } from "@/src/data/policies";
import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";

const KEYS = Object.keys(POLICIES) as PolicyKey[];
type Row = { id: PolicyKey; key: PolicyKey; label: string; hint: string; value: number };
type Columns = ComponentProps<typeof DataTable<Row>>["columns"];

export function PoliciesPage() {
  const manage = can(useSession().user, "policy.manage");
  usePolicies(); // re-render when a value changes
  const [editing, setEditing] = useState<PolicyKey | null>(null);
  // Built on each render: the table keeps a row's values until it is given new rows.
  const rows: Row[] = KEYS.map((key) => ({ id: key, key, label: POLICIES[key].label, hint: POLICIES[key].hint, value: policy(key) }));

  // Kept between renders, so the Edit button is not replaced while its dialog is open.
  const columns = useMemo<Columns>(() => [
    {
      accessorKey: "label",
      header: "Policy",
      cell: ({ row: { original: r } }) => (
        <>
          {r.label}
          <span className="block text-xs text-muted-foreground">{r.hint}</span>
        </>
      ),
    },
    { accessorKey: "value", header: "Value", cell: ({ row: { original: r } }) => r.value.toLocaleString("en-IN"), meta: { numeric: true } },
    { id: "status", header: "Status", accessorFn: (r) => (r.value === POLICIES[r.key].default ? "Default" : "Changed") },
    ...(manage
      ? ([
          {
            id: "actions",
            header: "Actions",
            enableSorting: false,
            cell: ({ row: { original: r } }) => (
              <Button variant="outline" size="sm" aria-label={`Edit ${r.label}`} onClick={() => setEditing(r.key)}>
                Edit
              </Button>
            ),
          },
        ] as Columns)
      : []),
  ], [manage]);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Settings"
        title="Policies"
        subtitle={manage ? "The business limits you can change." : "The business limits in force. Only the founder can change these."}
        back={{ label: "Settings", href: "/settings" }}
      />
      <DataTable data={rows} columns={columns} caption={`${rows.length} policies.`} />
      {editing && <PolicyDialog policyKey={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function PolicyDialog({ policyKey, onClose }: { policyKey: PolicyKey; onClose: () => void }) {
  const { user } = useSession();
  const { label, hint, default: standard } = POLICIES[policyKey];
  const [text, setText] = useState(String(policy(policyKey)));
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);

  const save = async (value: number) => {
    setSaving(true);
    const refused = await savePolicy(policyKey, value, user).finally(() => setSaving(false));
    if (refused) return setError(refused);
    toast(`${label} is saved.`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogTitle className="font-display text-base font-semibold">Edit this policy</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">The default is {standard.toLocaleString("en-IN")}.</DialogDescription>
        <Field label={label} htmlFor="policy-value" hint={hint} error={error}>
          <Input id="policy-value" inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        <div className="flex justify-end gap-2">
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <Button variant="outline" disabled={saving} onClick={() => void save(standard)}>
            Use the default
          </Button>
          {/* Plain numbers only: Number() also reads "", "1e2" and "0x14". */}
          <Button disabled={saving} onClick={() => void save(/^-?\d+(\.\d+)?$/.test(text.trim()) ? Number(text) : NaN)}>
            Save
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
