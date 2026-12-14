"use client";

import { Layers, Menu, Moon, Search, Sun } from "lucide-react";
import { useTheme } from "next-themes";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Avatar } from "@/components/md/bits";
import { api, unwrap, useApiQuery } from "@/lib/api";
import { usePrefetchRoute } from "@/lib/prefetch";
import { manageHome, navItems, todayHref } from "./nav";
import { DemoPill } from "@/components/demo/demo-pill";
import { Button } from "@/components/ui/button";
import { useLive, useMe } from "./providers";

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  return (
    <Button variant="ghost" size="icon" aria-label="Switch light or dark" onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}>
      {resolvedTheme === "dark" ? <Sun /> : <Moon />}
    </Button>
  );
}

export function TopBar({ onMenu, onSearch, compact }: { onMenu: () => void; onSearch: () => void; compact: boolean }) {
  const me = useMe();
  const live = useLive();
  const path = usePathname();
  const prefetch = usePrefetchRoute();
  const summary = useApiQuery(["today"], () => unwrap(api.GET("/api/today")), { enabled: !!me && path === "/" });
  const items = navItems(me);
  const manage = manageHome(me);
  const home = me?.role === "admin" ? manage ?? "/" : "/";
  const active = (href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(href + "/"));
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-panel/95 backdrop-blur-md">
      <div className="dawn-nav">
        <Button variant="ghost" size="icon" className="lg:hidden" onClick={onMenu} aria-label="Open menu"><Menu /></Button>
        <Link href={home} className="dawn-logo"><span />MergeDuty</Link>
        <Link className="dawn-workspace" href={me?.role === "admin" ? home : "/rotation"}>
          <Layers size={18} /><span className="max-w-32 truncate">{me?.role === "admin" ? "Access" : summary.data?.rotation_name ?? "Workspace"}</span>
        </Link>
        <nav className="hidden items-center gap-1 lg:flex" aria-label="Main">
          {items.map(n => (
            <Link key={n.href} href={n.href === "/" ? todayHref(me) : n.href} aria-label={compact ? n.label : undefined} title={compact ? n.label : undefined}
              aria-current={active(n.href) ? "page" : undefined}
              onMouseEnter={() => prefetch(n.href)} onFocus={() => prefetch(n.href)}>
              {compact ? <svg height="19" width="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><path d={n.icon} /></svg> : n.label}
            </Link>
          ))}
          {manage ? <>
            <span role="separator" aria-orientation="vertical" className="dawn-nav-divider" />
            <Link href={manage} aria-current={path.startsWith("/manage") ? "page" : undefined}
              onMouseEnter={() => prefetch(manage)} onFocus={() => prefetch(manage)}>Manage</Link>
          </> : null}
        </nav>
        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          <button type="button" className="dawn-search" onClick={onSearch} aria-label="Search">
            <Search size={18} /><kbd className="hidden 2xl:inline">⌘ K</kbd>
          </button>
          <div className="hidden sm:flex"><DemoPill /><ThemeToggle /></div>
          {me?.person && <Link href="/profile" aria-label={me.person.full_name + ", profile"} className="inline-flex">
            <Avatar person={me.person} size={34} variant="master" />
          </Link>}
        </div>
      </div>
      {live.staleSince && <p role="status" className="bg-warn-soft p-2 text-center text-sm text-warn-strong">Can’t reach MergeDuty. Showing the last available data.</p>}
    </header>
  );
}
