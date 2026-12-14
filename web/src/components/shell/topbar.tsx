"use client";

import { ChevronDown, Layers, Menu, Moon, Search, Sun } from "lucide-react";
import { useTheme } from "next-themes";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Avatar } from "@/components/md/bits";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuItem } from "@/components/ui/dropdown-menu";
import { api, unwrap, useApiQuery } from "@/lib/api";
import { usePrefetchRoute } from "@/lib/prefetch";
import { NAV } from "./nav";
import { DemoPill } from "@/components/demo/demo-pill";
import { Button } from "@/components/ui/button";
import { can, useLive, useMe } from "./providers";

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
  const router = useRouter();
  const path = usePathname();
  const prefetch = usePrefetchRoute();
  const summary = useApiQuery(["today"], () => unwrap(api.GET("/api/today")), { enabled: !!me && path === "/" });
  const today = me?.role === "admin" ? "/?tab=team" : "/";
  const items = NAV.filter(n => me && (n.roles.includes(me.role) || (n.href === "/managers" && can(me, "managers.edit"))));
  const manage = items.filter(n => n.group === "manage");
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-panel/95 backdrop-blur-md">
      <div className="dawn-nav">
        <Button variant="ghost" size="icon" className="xl:hidden" onClick={onMenu} aria-label="Open menu"><Menu /></Button>
        <Link href={me?.role === "admin" ? "/managers" : "/"} className="dawn-logo"><span />MergeDuty</Link>
        <Link className="dawn-workspace" href={me?.role === "admin" ? "/managers" : "/rotation"}>
          <Layers size={18} /><span className="max-w-32 truncate">{me?.role === "admin" ? "Access" : summary.data?.rotation_name ?? "Workspace"}</span>
        </Link>
        <nav className="hidden items-center gap-1 xl:flex" aria-label="Main">
          {items.filter(n => n.group === "work").map(n => (
            <Link key={n.href} href={n.href === "/" ? today : n.href} aria-label={n.label} title={n.label}
              aria-current={path === n.href ? "page" : undefined}
              onMouseEnter={() => prefetch(n.href)} onFocus={() => prefetch(n.href)}>
              {compact ? <svg height="19" width="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d={n.icon} /></svg>
                : n.href === "/team" ? "Team" : n.label}
            </Link>
          ))}
          {manage.length ? <DropdownMenu>
            <DropdownMenuTrigger aria-current={manage.some(n => n.href === path) ? "page" : undefined}>
              Manage <ChevronDown size={14} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {manage.map(n => <MenuItem key={n.href} label={n.label} onSelect={() => router.push(n.href)} />)}
            </DropdownMenuContent>
          </DropdownMenu> : null}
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
