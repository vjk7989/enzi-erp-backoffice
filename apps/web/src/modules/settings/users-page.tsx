"use client";

import {
  AccountSchema,
  ROLES,
  can,
  deactivateProblem,
  emailTaken,
  roleChangeProblem,
  type Account,
} from "@enzi/domain/access";
import type { UserRole } from "@enzi/domain";
import {
  Button,
  DataTable,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  StatusPill,
  statusTone,
  toast,
} from "@enzi/ui";
import { useState, type ComponentProps } from "react";

import { useSession } from "@/src/data/session";
import { saveUsers, useUsers } from "@/src/data/users";
import { PageHeader } from "@/src/shell/page-header";

const roleLabel = (id: string) => ROLES.find((r) => r.id === id)?.label ?? id;
type Columns = ComponentProps<typeof DataTable<Account>>["columns"];

export function UsersPage() {
  const { user } = useSession();
  const accounts = useUsers();
  const manage = can(user, "users.manage");
  const [adding, setAdding] = useState(false);
  const [resetting, setResetting] = useState<Account | null>(null);

  const change = (id: string, patch: Partial<Account>, said: string) => {
    saveUsers(accounts.map((a) => (a.id === id ? { ...a, ...patch, updatedAt: new Date().toISOString() } : a)));
    toast(said);
  };

  const setRole = (a: Account, role: UserRole) => {
    const problem = roleChangeProblem(accounts, a.id, role);
    if (problem) return toast(problem);
    change(a.id, { role }, `${a.name} is now ${roleLabel(role)}.`);
  };
  const setStatus = (a: Account, status: Account["status"]) => {
    if (status === "inactive") {
      const problem = deactivateProblem(accounts, a.id, user.id);
      if (problem) return toast(problem);
    }
    change(a.id, { status }, status === "inactive" ? `${a.name} is switched off and can no longer sign in.` : `${a.name} can sign in again.`);
  };

  const columns: Columns = [
    { accessorKey: "name", header: "Name" },
    {
      id: "role",
      header: "Role",
      accessorFn: (a) => roleLabel(a.role),
      cell: ({ row: { original: a } }) =>
        manage ? (
          <Select value={a.role} onValueChange={(v) => setRole(a, v as UserRole)}>
            <SelectTrigger aria-label={`Role for ${a.name}`} className="h-8 w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ROLES.map((r) => (
                <SelectItem key={r.id} value={r.id}>
                  {r.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          roleLabel(a.role)
        ),
    },
    { accessorKey: "email", header: "Email", cell: ({ getValue }) => <span className="font-mono text-[13px]">{getValue<string>()}</span> },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row: { original: a } }) =>
        a.status === "active" ? <StatusPill tone={statusTone("open")}>Active</StatusPill> : <StatusPill tone={statusTone("held")}>Switched off</StatusPill>,
    },
    ...(manage
      ? ([
          {
            id: "actions",
            header: "Actions",
            enableSorting: false,
            cell: ({ row: { original: a } }) => (
              <span className="flex gap-2">
                <Button variant="outline" size="sm" onClick={() => setStatus(a, a.status === "active" ? "inactive" : "active")}>
                  {a.status === "active" ? "Switch off" : "Switch on"}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setResetting(a)}>
                  Reset password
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
        title="Users"
        subtitle={manage ? "Who can sign in to this demo, and what role they have." : "Who can sign in to this demo. Only the founder can change this list."}
        back={{ label: "Settings", href: "/settings" }}
        actions={manage && <Button onClick={() => setAdding(true)}>Add a person</Button>}
      />
      <DataTable data={accounts} columns={columns} caption={`${accounts.length} people`} searchable />
      {adding && <AddDialog accounts={accounts} onClose={() => setAdding(false)} />}
      {resetting && <ResetDialog account={resetting} onClose={() => setResetting(null)} onSave={(password) => {
        change(resetting.id, { password }, `${resetting.name}'s demo password is changed.`);
        setResetting(null);
      }} />}
    </div>
  );
}

function AddDialog({ accounts, onClose }: { accounts: Account[]; onClose: () => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<UserRole>("sourcing");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});

  const save = () => {
    const now = new Date().toISOString();
    const parsed = AccountSchema.safeParse({
      id: `usr-${globalThis.crypto.randomUUID().slice(0, 8)}`,
      createdAt: now,
      updatedAt: now,
      name: name.trim(),
      role,
      email: email.trim(),
      password,
      status: "active",
    });
    const next: Record<string, string> = {};
    if (!parsed.success) for (const i of parsed.error.issues) next[String(i.path[0])] ??= i.message;
    else if (emailTaken(accounts, parsed.data.email)) next.email = "Someone already uses this email.";
    setErrors(next);
    if (!parsed.success || next.email) return;
    saveUsers([...accounts, parsed.data]);
    toast(`${parsed.data.name} can now sign in.`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogTitle className="font-display text-base font-semibold">Add a person</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">They can sign in with this email and password straight away.</DialogDescription>
        <Field label="Name" htmlFor="u-name" error={errors.name}>
          <Input id="u-name" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Email" htmlFor="u-email" error={errors.email}>
          <Input id="u-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Role" htmlFor="u-role">
          <Select value={role} onValueChange={(v) => setRole(v as UserRole)}>
            <SelectTrigger id="u-role">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ROLES.map((r) => (
                <SelectItem key={r.id} value={r.id}>
                  {r.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Demo password" htmlFor="u-password" error={errors.password}>
          <Input id="u-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <div className="flex justify-end gap-2">
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <Button onClick={save}>Add this person</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ResetDialog({ account, onClose, onSave }: { account: Account; onClose: () => void; onSave: (password: string) => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogTitle className="font-display text-base font-semibold">Reset the password for {account.name}</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">This is a demo password, shown on the sign-in page.</DialogDescription>
        <Field label="New demo password" htmlFor="u-newpw" error={error}>
          <Input id="u-newpw" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <div className="flex justify-end gap-2">
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <Button
            onClick={() => {
              if (!password.trim()) return setError("Enter a password");
              onSave(password);
            }}
          >
            Save the password
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
