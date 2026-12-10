import { Toaster } from "@enzi/ui";
import type { ReactNode } from "react";

import { AppProviders } from "@/src/data/providers";
import { ConsoleShell } from "@/src/shell/console-shell";
import { RequireSignIn } from "@/src/shell/require-sign-in";

export default function ConsoleLayout({ children }: { children: ReactNode }) {
  return (
    <AppProviders strictSession>
      <RequireSignIn>
        <ConsoleShell>{children}</ConsoleShell>
      </RequireSignIn>
      <Toaster />
    </AppProviders>
  );
}
