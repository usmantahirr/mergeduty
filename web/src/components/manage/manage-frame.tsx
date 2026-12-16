"use client";

/**
 * The Manage area (Dawn decisions, 14 Dec): a slim side nav grouped by job, and a breadcrumb ("Manage › Team")
 * above each page title. The only status in the side nav is a dot on Connections when something needs attention.
 * In a narrow window (and on Templates) a separate Sections button opens the same list.
 */
import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Loading } from "@/components/md/bits";
import { manageGroups, manageHome, manageLocate, type ManageItem } from "@/components/shell/nav";
import { useMe } from "@/components/shell/providers";
import { api, unwrap, useApiQuery } from "@/lib/api";
import { usePrefetchRoute } from "@/lib/prefetch";
import { cn } from "@/lib/utils";

function useConnectionsAttention(enabled: boolean): boolean {
  const q = useApiQuery(["connections"], () => unwrap(api.GET("/api/connections")), { enabled });
  return !!q.data?.banner.length;
}

export function ManageFrame({ children }: { children: React.ReactNode }) {
  const me = useMe();
  const path = usePathname();
  const router = useRouter();
  const prefetch = usePrefetchRoute();
  const groups = manageGroups(me);
  const allowed = groups.some((g) => g.items.some((i) => path === i.href || path.startsWith(i.href + "/")));
  const attention = useConnectionsAttention(groups.some((g) => g.items.some((i) => i.href === "/manage/connections")));
  const here = manageLocate(path);
  const [open, setOpen] = useState(false);
  // Engineers never see Manage; a page this role can't open goes to the first one it can (or Today).
  const away = !!me && !allowed;
  useEffect(() => {
    if (away) router.replace(manageHome(me) ?? "/");
  }, [away, me, router]);
  useEffect(() => setOpen(false), [path]);
  if (!me || away) return <Loading rows={4} />;

  const item = (i: ManageItem, picker = false) => {
    const active = here?.item.href === i.href;
    const dot = i.href === "/manage/connections" && attention;
    return (
      <Link
        key={i.href}
        href={i.href}
        aria-current={active ? "page" : undefined}
        onClick={() => setOpen(false)}
        onMouseEnter={() => prefetch(i.href)}
        onFocus={() => prefetch(i.href)}
        className={cn(
          "flex items-center gap-2 rounded-md px-2.5 text-[14px] no-underline",
          picker ? "min-h-11" : "min-h-9",
          active ? "bg-tint font-semibold text-action" : "font-medium text-ink/85 hover:bg-subtle",
        )}
      >
        <span className="truncate">{i.label}</span>
        {dot ? (
          <span role="img" aria-label="Needs attention" title="Needs attention" className="ml-auto size-[7px] shrink-0 rounded-full bg-warn-strong" />
        ) : null}
      </Link>
    );
  };

  const list = (picker = false) =>
    groups.map((g, n) => (
      <div key={g.label} className={cn("flex flex-col gap-0.5", n > 0 && "pt-4")}>
        {/* Founder, 14 Dec: group headings are darker and underlined so they don't read as links. */}
        <div className="mx-2.5 mb-1 border-b border-line pb-1.5 text-[11px] font-bold tracking-[0.08em] text-ink uppercase">{g.label}</div>
        {g.items.filter((i) => !i.hidden).map((i) => item(i, picker))}
      </div>
    ));

  // DW-6, T-1..4. Small windows and the template editor share one compact section picker.
  const sidebar = here?.item.href !== "/manage/templates";
  return (
    <div className={cn("min-w-0", sidebar && "min-[1120px]:grid min-[1120px]:grid-cols-[200px_minmax(0,1fr)] min-[1120px]:items-start min-[1120px]:gap-7")}>
      {sidebar && <nav aria-label="Manage" data-words-skip className="md-scroll sticky top-[88px] hidden max-h-[calc(100dvh-104px)] flex-col p-1 min-[1120px]:flex">
        {list()}
      </nav>}
      <div className="min-w-0">
        {/* PM review 16 Dec: the breadcrumb is plain text ("Manage › Team"); the section switcher and its attention
            dot are a separate control, shown in narrow windows and on Templates (no side nav there). */}
        <div className="mb-1 flex min-h-8 items-center gap-2 text-[13px] text-muted-ink" data-words-skip>
          <p>
            <Link href={manageHome(me) ?? "/manage"} className="text-muted-ink no-underline hover:underline">Manage</Link>
            {here && <> <span aria-hidden>›</span> {here.group.label}</>}
          </p>
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
              <button type="button" aria-label="Manage sections"
                className={cn("ml-auto inline-flex min-h-8 items-center gap-1.5 rounded-md border border-line px-2.5 font-medium text-ink hover:bg-subtle", sidebar && "min-[1120px]:hidden")}>
                Sections
                {attention && <span role="img" aria-label="Connections need attention" className="size-1.5 rounded-full bg-warn-strong" />}
                <ChevronDown size={14} aria-hidden />
              </button>
            </PopoverTrigger>
            <PopoverContent align="end" className="md-scroll w-[284px] overscroll-contain">
              <nav aria-label="Manage sections">{list(true)}</nav>
            </PopoverContent>
          </Popover>
        </div>
        {children}
      </div>
    </div>
  );
}
