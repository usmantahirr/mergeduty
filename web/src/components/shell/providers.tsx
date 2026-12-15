"use client";

import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import { MotionConfig } from "motion/react";
import { usePathname, useRouter } from "next/navigation";
import { ThemeProvider } from "next-themes";
import { createContext, useContext, useEffect, useRef, useState } from "react";

import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ApiError, api, type Schemas, unwrap, useApiQuery } from "@/lib/api";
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

/** dev: the role switcher; password: phase 1 accounts (session cookie). From GET /api/auth/config. */
const AuthModeContext = createContext<"dev" | "password">("dev");
export const useAuthMode = () => useContext(AuthModeContext);
const PUBLIC_PATHS = ["/sign-in", "/invite"];

function MeLoader({ children }: { children: React.ReactNode }) {
  const config = useQuery({ queryKey: ["auth-config"], queryFn: () => unwrap(api.GET("/api/auth/config")), staleTime: Infinity });
  const mode = config.data?.mode === "password" ? "password" : "dev";
  const path = usePathname();
  const router = useRouter();
  const me = useApiQuery(["me"], () => unwrap(api.GET("/api/me")), { enabled: !!config.data && !(mode === "password" && PUBLIC_PATHS.includes(path)) });
  const unauthorised = me.error instanceof ApiError && me.error.status === 401;
  useEffect(() => {
    // Phase 1: no session means the sign-in page (the API refuses everything else anyway).
    if (mode === "password" && unauthorised && !PUBLIC_PATHS.includes(path)) router.replace("/sign-in");
  }, [mode, unauthorised, path, router]);
  const prefetch = usePrefetchRoute();
  const signedIn = !!me.data;
  useEffect(() => {
    // Right after sign-in: Today and My duty are the pages people open first.
    if (signedIn) {
      prefetch("/");
      if (me.data?.role !== "admin") prefetch("/my-duty");
    }
  }, [signedIn, prefetch, me.data?.role]);
  if (path === "/sign-in" && (!config.data || (mode === "dev" && !me.data))) {
    const failed = config.isError || me.isError;
    return <main className="grid min-h-dvh place-content-center gap-3 p-6 text-center">
      <p role="status">{failed ? "Couldn’t load sign-in." : "Loading sign-in…"}</p>
      {failed && <button className="text-action" onClick={() => config.isError ? config.refetch() : me.refetch()}>Try again</button>}
    </main>;
  }
  return (
    <AuthModeContext.Provider value={mode}>
      <MeContext.Provider value={me.data ?? null}>{children}</MeContext.Provider>
    </AuthModeContext.Provider>
  );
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
