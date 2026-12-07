"use client";

import { LogOut } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { DemoPill } from "@/components/demo/demo-pill";
import { ThemeToggle } from "./topbar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useMe } from "./providers";
import { GROUP_LABELS, NAV } from "./nav";

function roleLine(me: NonNullable<ReturnType<typeof useMe>>): string {
  const isAdmin = (me.personas?.admin ?? []).some((p) => p.id === me.person?.id);
  const isManager = (me.personas?.manager ?? []).some((p) => p.id === me.person?.id);
  if (isManager && isAdmin) return "Manager and admin";
  if (isManager) return "Manager";
  if (isAdmin) return "Admin";
  return "Engineer";
}

export function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const me = useMe();
  const path = usePathname();
  const items = NAV.filter((n) => !!me && n.roles.includes(me.role));
  const groups = (["work", "manage"] as const).map((g) => ({ g, items: items.filter((i) => i.group === g) }));
  return (
    <nav aria-label="Main" className="flex h-full flex-col gap-5 bg-navy px-3 py-4 text-navy-ink">
      <Link href="/" className="flex items-center gap-2.5 px-2 text-navy-ink no-underline" onClick={onNavigate}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/mergeduty-icon.svg" alt="" width={28} height={28} className="rounded-md bg-white/95 p-0.5" />
        <span className="text-[16px] font-bold tracking-[-0.01em]">MergeDuty</span>
      </Link>
      <div className="flex flex-1 flex-col gap-4 overflow-y-auto">
        {groups
          .filter((x) => x.items.length)
          .map(({ g, items }) => (
            <div key={g} className="flex flex-col gap-0.5">
              {GROUP_LABELS[g] ? (
                <div className="px-2.5 pb-1 text-[11px] font-semibold tracking-[0.06em] text-navy-muted uppercase">
                  {GROUP_LABELS[g]}
                </div>
              ) : null}
              {items.map((n) => {
                const active = n.href === "/" ? path === "/" : path.startsWith(n.href);
                return (
                  <Link
                    key={n.href}
                    href={n.href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex min-h-9 items-center rounded-md px-2.5 text-[14px] no-underline",
                      active ? "bg-white font-semibold text-navy" : "font-medium text-navy-ink/90 hover:bg-white/10",
                    )}
                  >
                    {n.label}
                  </Link>
                );
              })}
            </div>
          ))}
      </div>
      <div className="flex items-center gap-2 px-2 lg:hidden">
        <DemoPill onNavigate={onNavigate} />
        <span className="text-navy-ink [&_button:hover]:bg-white/10"><ThemeToggle /></span>
      </div>
      {me?.person ? (
        <div className="flex items-center gap-2.5 border-t border-white/15 px-2 pt-3">
          <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-white/15 text-[12px] font-semibold">
            {me.person.initials}
          </span>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] font-semibold">{me.person.full_name}</div>
            <div className="truncate text-[12px] text-navy-muted">{roleLine(me)}</div>
          </div>
          <Tooltip>
            <TooltipTrigger asChild>
              <Link
                href="/sign-in"
                onClick={onNavigate}
                aria-label="Sign out"
                className="inline-flex size-9 shrink-0 items-center justify-center rounded-md text-navy-muted hover:bg-white/10 hover:text-navy-ink"
              >
                <LogOut className="size-4" />
              </Link>
            </TooltipTrigger>
            <TooltipContent side="top">Sign out (signed in with Okta)</TooltipContent>
          </Tooltip>
        </div>
      ) : null}
    </nav>
  );
}
