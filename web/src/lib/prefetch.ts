"use client";

/**
 * Performance pass (8 Dec): remove the fetch-after-mount waterfall. On sidebar hover or focus (and on a ⌘K page
 * highlight) the route's code and its API calls start loading, so the click shows cached data at once.
 * Keys here must match the keys the pages use (useApiQuery adds role and person in front).
 */
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useCallback } from "react";

import { bounds, defaultPeriod } from "@/components/rotation/period";
import { api, type Schemas, unwrap } from "./api";
import { useSession } from "./session";

type Q = [unknown[], () => Promise<unknown>];

const ARRIVALS: Q = [["insights", "12w", "all", "working"], () => unwrap(api.GET("/api/insights", { params: { query: { period: "12w", repo: "all", clock: "working" } } }))];
const INSIGHTS: Q = [["insights", "1w", "all", "working"], () => unwrap(api.GET("/api/insights", { params: { query: { period: "1w", repo: "all", clock: "working" } } }))];
const SETTINGS: Q = [["settings"], () => unwrap(api.GET("/api/settings"))];

export const ROUTE_QUERIES: Record<string, Q[]> = {
  "/": [
    [["today"], () => unwrap(api.GET("/api/today"))],
  ],
  "/my-duty": [[["my-duty"], () => unwrap(api.GET("/api/my-duty"))]],
  "/mrs": [[["mrs", ""], () => unwrap(api.GET("/api/mrs"))]],
  "/insights": [INSIGHTS],
  "/insights?tab=team": [INSIGHTS, SETTINGS],
  "/manage/people": [[["people"], () => unwrap(api.GET("/api/people"))]],
  "/manage/repositories": [[["repos"], () => unwrap(api.GET("/api/repos"))]],
  "/manage/managers": [[["managers"], () => unwrap(api.GET("/api/managers"))]],
  "/manage/connections": [[["connections"], () => unwrap(api.GET("/api/connections"))]],
  "/manage/templates": [
    [["templates"], () => unwrap(api.GET("/api/templates"))],
    [["template", "morning_dm_master"], () => unwrap(api.GET("/api/templates/{tid}", { params: { path: { tid: "morning_dm_master" } } }))],
  ],
  "/manage/hours": [SETTINGS, ARRIVALS],
  "/manage/delivery": [SETTINGS],
  "/manage/fields": [SETTINGS],
  "/manage/areas": [SETTINGS],
  "/manage/protected": [SETTINGS],
  "/manage/teams": [SETTINGS],
  "/manage/audit": [[["audit", "all", "all", ""], () => unwrap(api.GET("/api/audit", { params: { query: {} } }))]],
  "/profile": [[["profile"], () => unwrap(api.GET("/api/profile"))]],
};

export function usePrefetchRoute(): (href: string) => void {
  const router = useRouter();
  const qc = useQueryClient();
  const { role, person } = useSession();
  return useCallback(
    (href: string) => {
      router.prefetch(href);
      const queries = ROUTE_QUERIES[href] ?? [];
      if (href === "/rotation") {
        const me = qc.getQueryData<Schemas["Me"]>([role, person, "me"]);
        if (!me) return;
        const period = defaultPeriod(me.permissions.includes("rotation.reassign"));
        const { start, end } = bounds(me.now.slice(0, 10), period);
        // Only warm the visible range. The full list of swap targets is for a real visit.
        void qc.prefetchQuery({
          queryKey: [role, person, "rotation", start, end],
          queryFn: () => unwrap(api.GET("/api/rotation/days", { params: { query: { start, end } } })),
          retry: false,
        });
        return;
      }
      for (const [key, fn] of queries) {
        // Errors (a role without access) stay quiet here; the page shows them if it is opened.
        void qc.prefetchQuery({ queryKey: [role, person, ...key], queryFn: fn, retry: false });
      }
    },
    [router, qc, role, person],
  );
}
