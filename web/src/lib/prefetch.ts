"use client";

/**
 * Performance pass (8 Dec): remove the fetch-after-mount waterfall. On sidebar hover or focus (and on a ⌘K page
 * highlight) the route's code and its API calls start loading, so the click shows cached data at once.
 * Keys here must match the keys the pages use (useApiQuery adds role and person in front).
 */
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useCallback } from "react";

import { api, unwrap } from "./api";
import { useSession } from "./session";

type Q = [unknown[], () => Promise<unknown>];

const INSIGHTS: Q = [["insights", "12w", "all", "working"], () => unwrap(api.GET("/api/insights", { params: { query: { period: "12w", repo: "all", clock: "working" } } }))];
const SETTINGS: Q = [["settings"], () => unwrap(api.GET("/api/settings"))];

export const ROUTE_QUERIES: Record<string, Q[]> = {
  "/": [
    [["today"], () => unwrap(api.GET("/api/today"))],
  ],
  "/my-duty": [[["my-duty"], () => unwrap(api.GET("/api/my-duty"))]],
  "/rotation": [[["rotation"], () => unwrap(api.GET("/api/rotation/days"))]],
  "/insights": [INSIGHTS],
  "/insights?tab=team": [[["team", "launch"], () => unwrap(api.GET("/api/team-overview", { params: { query: { period: "launch" } } }))], SETTINGS],
  "/manage/people": [[["people"], () => unwrap(api.GET("/api/people"))]],
  "/manage/repositories": [[["repos"], () => unwrap(api.GET("/api/repos"))]],
  "/manage/managers": [[["managers"], () => unwrap(api.GET("/api/managers"))]],
  "/manage/connections": [[["connections"], () => unwrap(api.GET("/api/connections"))]],
  "/manage/templates": [
    [["templates"], () => unwrap(api.GET("/api/templates"))],
    [["template", "morning_dm_master"], () => unwrap(api.GET("/api/templates/{tid}", { params: { path: { tid: "morning_dm_master" } } }))],
  ],
  "/manage/hours": [SETTINGS, INSIGHTS],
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
      for (const [key, fn] of ROUTE_QUERIES[href] ?? []) {
        // Errors (a role without access) stay quiet here; the page shows them if it is opened.
        void qc.prefetchQuery({ queryKey: [role, person, ...key], queryFn: fn, retry: false });
      }
    },
    [router, qc, role, person],
  );
}
