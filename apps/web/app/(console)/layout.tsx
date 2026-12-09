import { Toaster } from "@enzi/ui";
import type { ReactNode } from "react";

import { AppProviders } from "@/src/data/providers";
import { ConsoleShell } from "@/src/shell/console-shell";

export default function ConsoleLayout({ children }: { children: ReactNode }) {
  return (
    <AppProviders>
      <ConsoleShell>{children}</ConsoleShell>
      <Toaster />
    </AppProviders>
  );
}
