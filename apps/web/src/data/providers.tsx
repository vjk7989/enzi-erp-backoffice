"use client";

import { LinkProvider, type LinkComponent } from "@enzi/ui";
import Link from "next/link";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { resetAll } from "./local-store";
import { SessionProvider, notifySessionChange } from "./session";

export function makeQueryClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } });
}

/** `strictSession` is for the real console: nobody is assumed to be signed in. */
export function AppProviders({ children, strictSession = false }: { children: ReactNode; strictSession?: boolean }) {
  const [client] = useState(makeQueryClient);
  return (
    <QueryClientProvider client={client}>
      <LinkProvider component={Link as LinkComponent}>
        <SessionProvider strict={strictSession}>{children}</SessionProvider>
      </LinkProvider>
    </QueryClientProvider>
  );
}

/** Returns a function that restores seed data, refetches active queries and resets the user to the default. */
export function useResetDemoData(): () => void {
  const qc = useQueryClient();
  return () => {
    resetAll();
    notifySessionChange();
    void qc.resetQueries();
  };
}
