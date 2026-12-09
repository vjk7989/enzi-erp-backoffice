import { Button, Input } from "@enzi/ui";
import Link from "next/link";

export default function SignInPage() {
  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      <section className="hidden flex-col bg-sidebar p-5 lg:flex">
        <div className="flex-1 rounded-xl bg-sidebar-card" aria-hidden />
        <p className="mt-3 text-xs text-sidebar-muted-foreground">ENZI photograph · the neon sign</p>
      </section>
      <section className="flex items-center justify-center bg-background p-6">
        <form className="w-full max-w-[334px] space-y-4">
          <p className="font-display text-lg font-extrabold tracking-[0.12em]">ENZI</p>
          <h1 className="font-display text-3xl font-extrabold tracking-tight">Sign in to ENZI</h1>
          <p className="text-sm text-muted-foreground">
            Use your work email. An authenticator code comes next.
          </p>
          <label className="block space-y-1.5 text-sm font-medium">
            Work email
            <Input type="email" placeholder="you@company.com" />
          </label>
          <label className="block space-y-1.5 text-sm font-medium">
            Password
            <Input type="password" />
          </label>
          <Button asChild className="w-full">
            <Link href="/today">Continue</Link>
          </Button>
          <hr className="border-border" />
          <p className="text-sm text-muted-foreground">
            Next: the six-digit code from your authenticator app
          </p>
          <div className="flex gap-2">
            {Array.from({ length: 6 }, (_, i) => (
              <input
                key={i}
                disabled
                aria-label={`Code digit ${i + 1}`}
                className="h-11 w-[50px] rounded-md bg-muted"
              />
            ))}
          </div>
        </form>
      </section>
    </main>
  );
}
