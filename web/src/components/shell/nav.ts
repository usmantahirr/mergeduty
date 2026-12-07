/**
 * Sidebar by role (decided 8 Dec): engineers see Today, My duty, Rotation and Insights; managers see everything,
 * with their pages grouped under "Manage"; admins who aren't managers see Today and Managers.
 * The API still checks every call; this only decides what is shown.
 */
export type NavItem = { href: string; label: string; roles: string[]; group: "work" | "manage" | "demo" };

const EM = ["engineer", "manager"];
const M = ["manager"];

export const NAV: NavItem[] = [
  { href: "/", label: "Today", roles: ["engineer", "manager", "admin"], group: "work" },
  { href: "/my-duty", label: "My duty", roles: EM, group: "work" },
  { href: "/rotation", label: "Rotation", roles: EM, group: "work" },
  { href: "/insights", label: "Insights", roles: EM, group: "work" },
  { href: "/team", label: "Team overview", roles: M, group: "work" },
  { href: "/people", label: "People and repos", roles: M, group: "manage" },
  { href: "/owners", label: "Owners", roles: M, group: "manage" },
  { href: "/connections", label: "Connections", roles: M, group: "manage" },
  { href: "/templates", label: "Message templates", roles: M, group: "manage" },
  { href: "/settings", label: "Settings", roles: M, group: "manage" },
  { href: "/audit", label: "Audit log", roles: M, group: "manage" },
  { href: "/managers", label: "Managers", roles: ["admin"], group: "manage" },
  { href: "/slack", label: "Chat (demo)", roles: EM, group: "demo" },
  { href: "/demo", label: "Demo controls", roles: M, group: "demo" },
];

export const GROUP_LABELS: Record<NavItem["group"], string> = { work: "", manage: "Manage", demo: "Demo" };
