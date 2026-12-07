"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";
import { can, useMe } from "./providers";
import { GROUP_LABELS, NAV } from "./nav";

export function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const me = useMe();
  const path = usePathname();
  const items = NAV.filter((n) => can(me, n.perm) && (n.group !== "demo" || me?.demo_mode));
  const groups = (["work", "team", "admin", "demo"] as const).map((g) => ({ g, items: items.filter((i) => i.group === g) }));
  return (
    <nav aria-label="Main" className="flex h-full flex-col gap-5 bg-navy px-3 py-4 text-navy-ink">
      <Link href="/" className="flex items-center gap-2.5 px-2 text-navy-ink no-underline" onClick={onNavigate}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icon.svg" alt="" width={28} height={28} className="rounded-md bg-white/95 p-0.5" />
        <span className="text-[16px] font-bold tracking-[-0.01em]">MergeDuty</span>
      </Link>
      <div className="px-2">
        <div className="text-[11px] font-semibold tracking-[0.06em] text-navy-muted uppercase">Rotation</div>
        <div className="mt-1 text-[14px] font-semibold">Platform infra</div>
      </div>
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
    </nav>
  );
}
