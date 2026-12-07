/** Sidebar items. `perm` must be in the caller's permissions from /api/me; the API refuses the rest anyway. */
export type NavItem = { href: string; label: string; perm: string; group: "work" | "team" | "admin" | "demo" };

export const NAV: NavItem[] = [
  { href: "/", label: "Today", perm: "read.today", group: "work" },
  { href: "/rotation", label: "Rotation", perm: "read.rotation", group: "work" },
  { href: "/my-duty", label: "My duty", perm: "read.my_duty", group: "work" },
  { href: "/insights", label: "Insights", perm: "read.insights", group: "team" },
  { href: "/team", label: "Team overview", perm: "read.team_overview", group: "team" },
  { href: "/people", label: "People and repos", perm: "read.people", group: "team" },
  { href: "/owners", label: "Owners", perm: "read.owners", group: "admin" },
  { href: "/settings", label: "Settings", perm: "read.settings", group: "admin" },
  { href: "/audit", label: "Audit log", perm: "read.audit", group: "admin" },
  { href: "/slack", label: "Chat (demo)", perm: "read.today", group: "demo" },
  { href: "/demo", label: "Demo controls", perm: "demo.control", group: "demo" },
];

export const GROUP_LABELS: Record<NavItem["group"], string> = {
  work: "",
  team: "Team",
  admin: "Admin",
  demo: "Demo",
};
