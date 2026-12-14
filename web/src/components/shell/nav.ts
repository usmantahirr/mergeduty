/**
 * Navigation (Dawn decisions, 14 Dec, docs/DAWN.md "Decisions after review").
 * Top nav: the daily work, five items for everyone (admins see Today only). After a divider, "Manage" opens the
 * Manage area for managers and admins. Manage has its own side nav, grouped by job.
 * The API still checks every call; this only decides what is shown.
 */
import type { Schemas } from "@/lib/api";

export type NavItem = { href: string; label: string; roles: string[]; icon: string };

const EM = ["engineer", "manager"];

export const NAV: NavItem[] = [
  { href: "/", label: "Today", roles: ["engineer", "manager", "admin"], icon: "M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" },
  { href: "/my-duty", label: "My duty", roles: EM, icon: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0" },
  { href: "/rotation", label: "Rotation", roles: EM, icon: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4" },
  { href: "/mrs", label: "All MRs", roles: EM, icon: "M3 5h18v14H3zM3 10h18M3 15h18M9 5v14" },
  { href: "/insights", label: "Insights", roles: EM, icon: "M5 20V11M12 20V5M19 20v-6" },
];

export const MANAGE_ICON = "M4 7h10M18 7h2M4 17h4M12 17h8M14 5v4M8 15v4";

/** One page in the Manage area. `roles` defaults to managers only. */
export type ManageItem = { href: string; label: string; roles?: string[]; hint?: string; hidden?: boolean };
export type ManageGroup = { label: string; items: ManageItem[] };

export const MANAGE: ManageGroup[] = [
  {
    label: "Team",
    items: [
      { href: "/manage/people", label: "People and pool" },
      { href: "/manage/managers", label: "Managers and access", roles: ["manager", "admin"] },
    ],
  },
  {
    label: "Repositories",
    items: [
      { href: "/manage/repositories", label: "Repositories", hint: "Watch or take over" },
      { href: "/manage/owners", label: "Owners" },
    ],
  },
  {
    label: "Messages",
    items: [
      { href: "/manage/templates", label: "Templates" },
      { href: "/manage/delivery", label: "Delivery", hint: "Slack, webhooks, email" },
      { href: "/manage/chat", label: "Chat preview" },
    ],
  },
  {
    label: "Rules",
    items: [
      { href: "/manage/fields", label: "Required fields" },
      { href: "/manage/areas", label: "Areas and environments" },
      { href: "/manage/protected", label: "Protected resources" },
      { href: "/manage/teams", label: "Requesting teams" },
    ],
  },
  {
    label: "System",
    items: [
      { href: "/manage/connections", label: "Connections" },
      { href: "/manage/hours", label: "Rotation and hours" },
      { href: "/manage/audit", label: "Audit log" },
      { href: "/manage/setup", label: "Setup checklist", hidden: true },
    ],
  },
];

type Me = Schemas["Me"] | null | undefined;

export function navItems(me: Me): NavItem[] {
  return NAV.filter((n) => !!me && n.roles.includes(me.role));
}

/** Manage pages this person may open, grouped; empty for engineers. */
export function manageGroups(me: Me): ManageGroup[] {
  if (!me || me.role === "engineer") return [];
  return MANAGE.map((g) => ({ ...g, items: g.items.filter((i) => (i.roles ?? ["manager"]).includes(me.role)) })).filter((g) => g.items.length);
}

/** Where "Manage" opens: the first page this person may see (admins land on Managers and access). */
export function manageHome(me: Me): string | null {
  return manageGroups(me)[0]?.items[0]?.href ?? null;
}

/** The group and item for a path, for the breadcrumb ("Manage › Team"). */
export function manageLocate(path: string): { group: ManageGroup; item: ManageItem } | null {
  for (const group of MANAGE) {
    const item = group.items.find((i) => path === i.href || path.startsWith(i.href + "/"));
    if (item) return { group, item };
  }
  return null;
}

/** Today for this person: admins see the read-only team queue. */
export function todayHref(me: Me): string {
  return me?.role === "admin" ? "/?tab=team" : "/";
}
