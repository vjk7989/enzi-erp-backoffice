"use client";

import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { resetAll } from "./local-store";
import { SessionProvider, notifySessionChange } from "./session";

export function makeQueryClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } });
}

export function AppProviders({ children }: { children: ReactNode }) {
  const [client] = useState(makeQueryClient);
  return (
    <QueryClientProvider client={client}>
      <SessionProvider>{children}</SessionProvider>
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
