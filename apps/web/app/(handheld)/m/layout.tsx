import { Toaster } from "@enzi/ui";
import type { ReactNode } from "react";

import { AppProviders } from "@/src/data/providers";
import { HandheldShell } from "@/src/shell/handheld-shell";
import { RequireSignIn } from "@/src/shell/require-sign-in";

export default function HandheldLayout({ children }: { children: ReactNode }) {
  return (
    <AppProviders strictSession>
      <RequireSignIn>
        <HandheldShell>{children}</HandheldShell>
      </RequireSignIn>
      <Toaster />
    </AppProviders>
  );
}
