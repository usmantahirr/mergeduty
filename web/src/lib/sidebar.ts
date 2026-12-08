"use client";

/**
 * Sidebar width per user (design round 8 Dec): "expanded" (248 px) or "icons" (72 px). Stored in this browser,
 * keyed by the signed-in person, and shared by the sidebar toggle (⌘\) and Profile > Appearance.
 */
import { useCallback, useSyncExternalStore } from "react";

import { useSession } from "./session";

export type SidebarMode = "expanded" | "icons";
const EVENT = "mergeduty:sidebar";

const key = (person: string | null | undefined) => `mergeduty.sidebar.${person ?? "anon"}`;

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

export function useSidebarMode(): [SidebarMode, (m: SidebarMode) => void] {
  const { person } = useSession();
  const k = key(person);
  const mode = useSyncExternalStore(
    subscribe,
    () => (localStorage.getItem(k) === "icons" ? "icons" : "expanded"),
    () => "expanded" as SidebarMode,
  );
  const set = useCallback(
    (m: SidebarMode) => {
      localStorage.setItem(k, m);
      window.dispatchEvent(new Event(EVENT));
    },
    [k],
  );
  return [mode, set];
}
