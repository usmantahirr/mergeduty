"use client";

/**
 * The phone and tablet menu (Dawn decisions, 14 Dec): the top nav's five items, a divider, then Manage for managers
 * and admins. Below the `lg` breakpoint the top nav folds into this sheet. The name card links to Profile.
 */
import Link from "next/link";
import { usePathname } from "next/navigation";

import { DemoPill } from "@/components/demo/demo-pill";
import { usePrefetchRoute } from "@/lib/prefetch";
import { cn } from "@/lib/utils";
import { ThemeToggle } from "./topbar";
import { useMe } from "./providers";
import { MANAGE_ICON, manageHome, navItems, todayHref } from "./nav";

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

export function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const me = useMe();
  const path = usePathname();
  const prefetch = usePrefetchRoute();
  const manage = manageHome(me);
  const row = "flex min-h-11 w-full items-center gap-3 rounded-lg px-2.5 text-[15px] no-underline";
  const link = (href: string, label: string, icon: string, active: boolean) => (
    <Link
      key={href}
      href={href}
      onClick={onNavigate}
      onMouseEnter={() => prefetch(href)}
      onFocus={() => prefetch(href)}
      aria-current={active ? "page" : undefined}
      className={cn(row, active ? "bg-white font-semibold text-navy dark:bg-tint dark:text-ink" : "font-medium text-navy-ink/90 hover:bg-white/10")}
    >
      <NavIcon d={icon} />
      <span className="truncate">{label}</span>
    </Link>
  );
  return (
    <nav aria-label="Main" className="flex h-full flex-col gap-4 bg-navy px-3 py-3.5 text-navy-ink">
      <Link href={me?.role === "admin" ? manage ?? "/" : "/"} onClick={onNavigate} className="flex min-h-10 items-center gap-2.5 px-1.5 text-navy-ink no-underline">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/mergeduty-icon.svg" alt="" width={28} height={28} className="rounded-md bg-white/95 p-0.5" />
        <span className="text-[16px] font-bold tracking-[-0.01em]">MergeDuty</span>
      </Link>
      <div className="flex flex-1 flex-col gap-0.5 overflow-y-auto overflow-x-hidden">
        {navItems(me).map((n) => link(n.href === "/" ? todayHref(me) : n.href, n.label, n.icon, n.href === "/" ? path === "/" : path.startsWith(n.href)))}
        {manage ? (
          <>
            <span role="separator" className="mx-2 my-2.5 block h-px bg-white/15" />
            {link(manage, "Manage", MANAGE_ICON, path.startsWith("/manage"))}
          </>
        ) : null}
      </div>
      <div className="flex items-center gap-2 px-2">
        <DemoPill onNavigate={onNavigate} />
        <span className="text-navy-ink [&_button:hover]:bg-white/10">
          <ThemeToggle />
        </span>
      </div>
      {me?.person ? (
        <div className="border-t border-white/15 pt-3">
          <Link
            href="/profile"
            onClick={onNavigate}
            aria-current={path.startsWith("/profile") ? "page" : undefined}
            className="flex min-h-11 items-center gap-2.5 rounded-lg px-1.5 text-navy-ink no-underline hover:bg-white/10"
          >
            <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-white/15 text-[12px] font-semibold">{me.person.initials}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-semibold">{me.person.full_name}</span>
              <span className="block truncate text-[12px] text-navy-muted">{roleLine(me)} · Profile</span>
            </span>
          </Link>
        </div>
      ) : null}
    </nav>
  );
}
