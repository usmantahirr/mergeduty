"use client";

import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import { MotionConfig } from "motion/react";
import { ThemeProvider } from "next-themes";
import { createContext, useContext, useEffect, useRef, useState } from "react";

import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { api, type Schemas, unwrap, useApiQuery } from "@/lib/api";
import { usePrefetchRoute } from "@/lib/prefetch";
import { SessionProvider } from "@/lib/session";

type Live = { version: number | null; staleSince: number | null };
const LiveContext = createContext<Live>({ version: null, staleSince: null });
export const useLive = () => useContext(LiveContext);

/** Polls the cheap /api/version; when it moves, every query refetches (SSE replaces this later). */
function LiveUpdates({ children }: { children: React.ReactNode }) {
  const qc = useQueryClient();
  const seen = useRef<number | null>(null);
  const { data, dataUpdatedAt, isError } = useQuery({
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
  // Audit 7 Dec: no "live" badge; say something only when updates stopped arriving.
  const staleSince = isError && dataUpdatedAt ? dataUpdatedAt : null;
  return (
    <LiveContext.Provider value={{ version: data?.version ?? null, staleSince }}>
      {children}
    </LiveContext.Provider>
  );
}

const MeContext = createContext<Schemas["Me"] | null>(null);
export const useMe = () => useContext(MeContext);

function MeLoader({ children }: { children: React.ReactNode }) {
  const me = useApiQuery(["me"], () => unwrap(api.GET("/api/me")));
  const prefetch = usePrefetchRoute();
  const signedIn = !!me.data;
  useEffect(() => {
    // Right after sign-in: Today and My duty are the pages people open first.
    if (signedIn) {
      prefetch("/");
      prefetch("/my-duty");
    }
  }, [signedIn, prefetch]);
  return <MeContext.Provider value={me.data ?? null}>{children}</MeContext.Provider>;
}

export function can(me: Schemas["Me"] | null, perm: string): boolean {
  return !!me && me.permissions.includes(perm);
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [qc] = useState(
    // Performance pass: 30 s fresh, so returning to a page shows cached data at once; stale data refetches quietly.
    () => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false } } }),
  );
  return (
    <MotionConfig reducedMotion="user">
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      <QueryClientProvider client={qc}>
        <SessionProvider>
          <TooltipProvider>
            <LiveUpdates>
              <MeLoader>{children}</MeLoader>
            </LiveUpdates>
          </TooltipProvider>
        </SessionProvider>
        <Toaster position="bottom-right" />
      </QueryClientProvider>
    </ThemeProvider>
    </MotionConfig>
  );
}
