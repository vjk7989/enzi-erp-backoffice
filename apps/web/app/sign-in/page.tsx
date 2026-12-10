"use client";

import { ROLES } from "@enzi/domain/access";
import { Button, Field, Input } from "@enzi/ui";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { SessionProvider, useSession } from "@/src/data/session";

const roleLabel = (id: string) => ROLES.find((r) => r.id === id)?.label ?? id;

function SignIn() {
  const router = useRouter();
  const { signIn, users } = useSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  const attempt = (e: string, p: string) => {
    const r = signIn(e, p);
    if (r.ok) router.replace("/today");
    else setError(r.error);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    attempt(email, password);
  };

  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      <section className="hidden flex-col bg-sidebar p-5 lg:flex">
        <div className="flex-1 rounded-xl bg-sidebar-card" aria-hidden />
        <p className="mt-3 text-xs text-sidebar-muted-foreground">ENZI photograph · the neon sign</p>
      </section>
      <section className="flex items-center justify-center bg-background p-6">
        <div className="w-full max-w-[334px] space-y-4 py-8">
          <form onSubmit={submit} noValidate className="space-y-4">
            <p className="font-display text-lg font-extrabold tracking-[0.12em]">ENZI</p>
            <h1 className="font-display text-3xl font-extrabold tracking-tight">Sign in to ENZI</h1>
            <p className="text-sm text-muted-foreground">Use your work email. An authenticator code comes next.</p>
            <Field label="Work email" htmlFor="si-email">
              <Input id="si-email" type="email" autoComplete="username" placeholder="you@company.com" value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Field label="Password" htmlFor="si-password" error={error || undefined}>
              <Input id="si-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
            <Button type="submit" className="w-full">
              Continue
            </Button>
            <hr className="border-border" />
            <p className="text-sm text-muted-foreground">Next: the six-digit code from your authenticator app</p>
            <div className="flex gap-2">
              {Array.from({ length: 6 }, (_, i) => (
                <input key={i} disabled aria-label={`Code digit ${i + 1}`} className="h-11 w-[50px] rounded-md bg-muted" />
              ))}
            </div>
            <p className="text-xs text-muted-foreground">Two-step sign-in arrives with the live system.</p>
          </form>

          <section aria-labelledby="demo-accounts" className="space-y-2 border-t border-border pt-4">
            <h2 id="demo-accounts" className="font-display text-base font-semibold">
              Try a demo account
            </h2>
            <p className="text-xs text-muted-foreground">Everything here is made up and stays in this browser. Pick a person to see what their role can do.</p>
            <ul className="m-0 list-none space-y-2 p-0">
              {users.map((u) => (
                  <li key={u.id}>
                    <button
                      type="button"
                      onClick={() => attempt(u.email, u.password)}
                      aria-label={`Sign in as ${u.name}, ${roleLabel(u.role)}`}
                      className="flex w-full flex-col gap-0.5 rounded-md border border-border bg-card p-3 text-left text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span className="font-semibold">
                        {u.name} <span className="font-normal text-muted-foreground">· {roleLabel(u.role)}</span>
                        {u.status === "inactive" && <span className="font-normal text-muted-foreground"> · switched off</span>}
                      </span>
                      <span data-numeric className="font-mono text-xs text-muted-foreground">
                        {u.email} · {u.password}
                      </span>
                    </button>
                  </li>
              ))}
            </ul>
          </section>
          <p className="text-xs text-muted-foreground">Built by Buckleson</p>
        </div>
      </section>
    </main>
  );
}

export default function SignInPage() {
  return (
    <SessionProvider strict>
      <SignIn />
    </SessionProvider>
  );
}
