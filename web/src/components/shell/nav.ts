/**
 * Sidebar by role (audit 7 Dec): engineers 4 items, managers 6, admins also get an Admin group.
 * The API still checks every call; this only decides what is shown.
 */
export type NavItem = { href: string; label: string; roles: string[]; group: "work" | "admin" | "demo" };

const ENG = ["engineer", "manager", "super_admin"];
const MGR = ["manager", "super_admin"];
const ADM = ["admin", "super_admin"];
const ALL = ["super_admin", "admin", "manager", "engineer", "team_lead", "viewer"];

export const NAV: NavItem[] = [
  { href: "/", label: "Today", roles: ALL, group: "work" },
  { href: "/my-duty", label: "My duty", roles: ENG, group: "work" },
  { href: "/rotation", label: "Rotation", roles: ALL, group: "work" },
  { href: "/insights", label: "Insights", roles: ["engineer", "manager", "admin", "team_lead", "super_admin"], group: "work" },
  { href: "/team", label: "Team overview", roles: [...MGR, "admin"], group: "work" },
  { href: "/people", label: "People and repos", roles: [...MGR, "admin"], group: "work" },
  { href: "/owners", label: "Owners", roles: ADM, group: "admin" },
  { href: "/settings", label: "Settings", roles: ADM, group: "admin" },
  { href: "/templates", label: "Message templates", roles: [...ADM, "manager"], group: "admin" },
  { href: "/audit", label: "Audit log", roles: [...ADM, "manager"], group: "admin" },
  { href: "/slack", label: "Chat (demo)", roles: ALL, group: "demo" },
  { href: "/demo", label: "Demo controls", roles: [...MGR, "admin"], group: "demo" },
];

export const GROUP_LABELS: Record<NavItem["group"], string> = { work: "", admin: "Admin", demo: "Demo" };
