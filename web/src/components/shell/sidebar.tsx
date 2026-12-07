"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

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
  const items = NAV.filter((n) => !!me && n.roles.includes(me.role) && (n.group !== "demo" || me.demo_mode));
  const groups = (["work", "manage", "demo"] as const).map((g) => ({ g, items: items.filter((i) => i.group === g) }));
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
      {me?.person ? (
        <div className="flex items-center gap-2.5 border-t border-white/15 px-2 pt-3">
          <span className="inline-flex size-8 items-center justify-center rounded-full bg-white/15 text-[12px] font-semibold">{me.person.initials}</span>
          <div className="min-w-0">
            <div className="truncate text-[13px] font-semibold">{me.person.full_name}</div>
            <div className="text-[12px] text-navy-muted">{roleLine(me)} · Okta</div>
          </div>
          <Link href="/sign-in" className="ml-auto text-[12px] font-semibold text-navy-muted no-underline hover:text-navy-ink" onClick={onNavigate}>
            Sign out
          </Link>
        </div>
      ) : null}
    </nav>
  );
}
