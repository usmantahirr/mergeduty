"use client";

import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { createContext, useContext, useEffect, useRef, useState } from "react";

import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { api, type Schemas, unwrap, useApiQuery } from "@/lib/api";
import { SessionProvider } from "@/lib/session";

type Live = { version: number | null; lastChange: string | null; changed: Set<string> };
const LiveContext = createContext<Live>({ version: null, lastChange: null, changed: new Set() });
export const useLive = () => useContext(LiveContext);

/** Polls the cheap /api/version; when it moves, every query refetches (SSE replaces this later). */
function LiveUpdates({ children }: { children: React.ReactNode }) {
  const qc = useQueryClient();
  const seen = useRef<number | null>(null);
  const { data } = useQuery({
    queryKey: ["version"],
    queryFn: () => unwrap(api.GET("/api/version")),
    refetchInterval: 3000,
    retry: false,
  });
  useEffect(() => {
    if (!data) return;
    if (seen.current !== null && seen.current !== data.version) {
      qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "version" });
    }
    seen.current = data.version;
  }, [data, qc]);
  const [changed] = useState(() => new Set<string>());
  return (
    <LiveContext.Provider value={{ version: data?.version ?? null, lastChange: data?.last_change ?? null, changed }}>
      {children}
    </LiveContext.Provider>
  );
}

const MeContext = createContext<Schemas["Me"] | null>(null);
export const useMe = () => useContext(MeContext);

function MeLoader({ children }: { children: React.ReactNode }) {
  const me = useApiQuery(["me"], () => unwrap(api.GET("/api/me")));
  return <MeContext.Provider value={me.data ?? null}>{children}</MeContext.Provider>;
}

export function can(me: Schemas["Me"] | null, perm: string): boolean {
  return !!me && me.permissions.includes(perm);
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [qc] = useState(
    () => new QueryClient({ defaultOptions: { queries: { staleTime: 2000, refetchOnWindowFocus: false } } }),
  );
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      <QueryClientProvider client={qc}>
        <SessionProvider>
          <TooltipProvider delayDuration={300}>
            <LiveUpdates>
              <MeLoader>{children}</MeLoader>
            </LiveUpdates>
          </TooltipProvider>
        </SessionProvider>
        <Toaster position="bottom-right" />
      </QueryClientProvider>
    </ThemeProvider>
  );
}
