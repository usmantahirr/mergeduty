"use client";

/**
 * Dev sign-in (Phase 0): the role switcher picks a role and a person. The API enforces roles from the headers
 * this sets; the UI only hides what the API would refuse. Okta replaces this later.
 */
import { createContext, useCallback, useContext, useEffect, useState } from "react";

export type Role = "engineer" | "manager" | "admin";

/** Three roles (PRD section 14, decided 8 Dec). Access itself is granted in Okta. */
export const ROLE_LABELS: Record<Role, string> = {
  engineer: "Engineer",
  manager: "Manager",
  admin: "Admin",
};

export const DEFAULT_PERSON: Record<Role, string | null> = {
  engineer: "dee",
  manager: "max",
  admin: "max",
};

type Session = { role: Role; person: string | null };
type Ctx = Session & { setSession: (s: Session) => void };

const KEY = "mergeduty.session";
const SessionContext = createContext<Ctx | null>(null);

let current: Session = { role: "manager", person: "max" };
export function sessionHeaders(): Record<string, string> {
  const h: Record<string, string> = { "X-MergeDuty-Role": current.role };
  if (current.person) h["X-MergeDuty-User"] = current.person;
  return h;
}

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [session, set] = useState<Session>(current);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Session;
        if (!(parsed.role in ROLE_LABELS)) throw new Error("old role");
        current = parsed;
        set(parsed);
      }
    } catch {
      /* private window: keep the default */
    }
    setReady(true);
  }, []);

  const setSession = useCallback((s: Session) => {
    current = s;
    set(s);
    try {
      localStorage.setItem(KEY, JSON.stringify(s));
    } catch {
      /* ignore */
    }
  }, []);

  if (!ready) return null;
  return <SessionContext.Provider value={{ ...session, setSession }}>{children}</SessionContext.Provider>;
}

export function useSession(): Ctx {
  const c = useContext(SessionContext);
  if (!c) throw new Error("useSession outside SessionProvider");
  return c;
}
