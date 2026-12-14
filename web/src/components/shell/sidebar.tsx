"use client";

/**
 * The sidebar (design round 8 Dec): 248 px expanded, 72 px icons only. In icon mode the "Manage" heading becomes a
 * divider and each label shows as a tooltip on hover or focus. The name card links to Profile; the toggle (⌘\) sits
 * at the bottom and is remembered per user (lib/sidebar.ts).
 */
import Link from "next/link";
import { usePathname } from "next/navigation";

import { DemoPill } from "@/components/demo/demo-pill";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { usePrefetchRoute } from "@/lib/prefetch";
import { cn } from "@/lib/utils";
import { ThemeToggle } from "./topbar";
import { useMe } from "./providers";
import { GROUP_LABELS, NAV } from "./nav";

export function roleLine(me: NonNullable<ReturnType<typeof useMe>>): string {
  const isAdmin = (me.personas?.admin ?? []).some((p) => p.id === me.person?.id);
  const isManager = (me.personas?.manager ?? []).some((p) => p.id === me.person?.id);
  if (isManager && isAdmin) return "Manager · Admin";
  if (isManager) return "Manager";
  if (isAdmin) return "Admin";
  return "Engineer";
}

export function NavIcon({ d, size = 20 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden className="shrink-0">
      <path d={d} />
    </svg>
  );
}

/** In icon mode a label is a tooltip; expanded, the label is visible and no tooltip is needed. */
function Tip({ show, label, children }: { show: boolean; label: string; children: React.ReactElement }) {
  if (!show) return children;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  );
}

export function Sidebar({
  onNavigate,
  collapsed = false,
  onToggle,
}: {
  onNavigate?: () => void;
  collapsed?: boolean;
  onToggle?: () => void;
}) {
  const me = useMe();
  const path = usePathname();
  const prefetch = usePrefetchRoute();
  const items = NAV.filter((n) => !!me && (n.roles.includes(me.role) || (n.href === "/managers" && me.permissions.includes("managers.edit"))));
  const groups = (["work", "manage"] as const).map((g) => ({ g, items: items.filter((i) => i.group === g) }));
  const row = "flex min-h-10 w-full items-center gap-3 rounded-lg text-[14px] no-underline";
  return (
    <nav aria-label="Main" className="flex h-full flex-col gap-4 bg-navy px-3 py-3.5 text-navy-ink">
      <Link href="/" onClick={onNavigate} className={cn("flex min-h-10 items-center gap-2.5 text-navy-ink no-underline", collapsed ? "justify-center" : "px-1.5")}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/mergeduty-icon.svg" alt="" width={28} height={28} className="rounded-md bg-white/95 p-0.5" />
        {!collapsed ? <span className="text-[16px] font-bold tracking-[-0.01em]">MergeDuty</span> : <span className="sr-only">MergeDuty</span>}
      </Link>
      <div className="flex flex-1 flex-col gap-0.5 overflow-y-auto overflow-x-hidden">
        {groups
          .filter((x) => x.items.length)
          .map(({ g, items }) => (
            <div key={g} className="flex flex-col gap-0.5">
              {GROUP_LABELS[g] ? (
                collapsed ? (
                  <span role="separator" className="mx-2 my-2.5 block h-px bg-white/15" />
                ) : (
                  <div className="px-2.5 pt-3.5 pb-1 text-[11px] font-bold tracking-[0.06em] text-navy-muted uppercase">{GROUP_LABELS[g]}</div>
                )
              ) : null}
              {items.map((n) => {
                const active = n.href === "/" ? path === "/" : path.startsWith(n.href);
                return (
                  <Tip key={n.href} show={collapsed} label={n.label}>
                    <Link
                      href={me?.role === "admin" && n.href === "/" ? "/?tab=team" : n.href}
                      onClick={onNavigate}
                      onMouseEnter={() => prefetch(n.href)}
                      onFocus={() => prefetch(n.href)}
                      aria-current={active ? "page" : undefined}
                      aria-label={collapsed ? n.label : undefined}
                      className={cn(
                        row,
                        collapsed ? "justify-center px-0" : "px-2.5",
                        active ? "bg-white font-semibold text-navy dark:bg-tint dark:text-ink" : "font-medium text-navy-ink/90 hover:bg-white/10",
                      )}
                    >
                      <NavIcon d={n.icon} />
                      {!collapsed ? <span className="truncate">{n.label}</span> : null}
                    </Link>
                  </Tip>
                );
              })}
            </div>
          ))}
      </div>
      <div className="flex items-center gap-2 px-2">
        <DemoPill onNavigate={onNavigate} />
        <span className="text-navy-ink [&_button:hover]:bg-white/10">
          <ThemeToggle />
        </span>
      </div>
      <div className="flex flex-col gap-1 border-t border-white/15 pt-3">
        {me?.person ? (
          <Tip show={collapsed} label={`${me.person.full_name} · Profile`}>
            <Link
              href="/profile"
              onClick={onNavigate}
              aria-current={path.startsWith("/profile") ? "page" : undefined}
              aria-label={collapsed ? `${me.person.full_name}, profile` : undefined}
              className={cn("flex min-h-11 items-center gap-2.5 rounded-lg text-navy-ink no-underline hover:bg-white/10", collapsed ? "justify-center" : "px-1.5")}
            >
              <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-white/15 text-[12px] font-semibold">
                {me.person.initials}
              </span>
              {!collapsed ? (
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-semibold">{me.person.full_name}</span>
                  <span className="block truncate text-[12px] text-navy-muted">{roleLine(me)} · Profile</span>
                </span>
              ) : null}
            </Link>
          </Tip>
        ) : null}
        {onToggle ? (
          <Tip show={collapsed} label="Expand sidebar (⌘\)">
            <button
              type="button"
              onClick={onToggle}
              aria-expanded={!collapsed}
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar to icons"}
              className={cn("flex min-h-9 items-center gap-2.5 rounded-lg text-[13px] font-medium text-navy-ink/90 hover:bg-white/10", collapsed ? "justify-center" : "px-2.5")}
            >
              <NavIcon d={collapsed ? "M9 6l6 6-6 6" : "M15 6l-6 6 6 6"} size={18} />
              {!collapsed ? (
                <>
                  <span>Collapse</span>
                  <kbd className="ml-auto font-sans text-[12px] text-navy-muted">⌘\</kbd>
                </>
              ) : null}
            </button>
          </Tip>
        ) : null}
      </div>
    </nav>
  );
}
