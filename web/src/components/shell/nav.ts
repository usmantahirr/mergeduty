/**
 * Icons are 24 px stroke paths from the design board (8 Dec), drawn at 20 px.
 * Sidebar by role (decided 8 Dec): engineers see Today, My duty, Rotation and Insights; managers see everything,
 * with their pages grouped under "Manage"; admins who aren't managers see Today and Managers.
 * The API still checks every call; this only decides what is shown.
 */
export type NavItem = { href: string; label: string; roles: string[]; group: "work" | "manage"; icon: string };

const EM = ["engineer", "manager"];
const M = ["manager"];

export const NAV: NavItem[] = [
  { href: "/", label: "Today", roles: ["engineer", "manager", "admin"], group: "work", icon: "M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" },
  { href: "/my-duty", label: "My duty", roles: EM, group: "work", icon: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0" },
  { href: "/rotation", label: "Rotation", roles: EM, group: "work", icon: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4" },
  { href: "/insights", label: "Insights", roles: EM, group: "work", icon: "M5 20V11M12 20V5M19 20v-6" },
  { href: "/mrs", label: "All MRs", roles: EM, group: "work", icon: "M3 5h18v14H3zM3 10h18M3 15h18M9 5v14" },
  { href: "/team", label: "Team overview", roles: M, group: "work", icon: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2 20a7 7 0 0 1 14 0M16 4a3.5 3.5 0 0 1 0 7M18 13a6 6 0 0 1 4 7" },
  { href: "/people", label: "People and repos", roles: M, group: "manage", icon: "M3 6h6l2 2h10v11H3z" },
  { href: "/connections", label: "Connections", roles: M, group: "manage", icon: "M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4" },
  { href: "/templates", label: "Message templates", roles: M, group: "manage", icon: "M4 5h16v11H9l-5 4z" },
  { href: "/settings", label: "Settings", roles: M, group: "manage", icon: "M4 7h10M18 7h2M4 17h4M12 17h8M14 5v4M8 15v4" },
  { href: "/audit", label: "Audit log", roles: M, group: "manage", icon: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" },
  { href: "/managers", label: "Managers", roles: ["admin"], group: "manage", icon: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" },
];

export const GROUP_LABELS: Record<NavItem["group"], string> = { work: "", manage: "Manage" };
