"use client";

/**
 * The Manage area (Dawn decisions, 14 Dec): a slim side nav grouped by job, and a breadcrumb ("Manage › Team")
 * above each page title. The only status in the side nav is a dot on Connections when something needs attention.
 * On phones the side nav becomes a section list at the top of the page.
 */
import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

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

  const item = (i: ManageItem, phone = false) => {
    const active = here?.item.href === i.href;
    const dot = i.href === "/manage/connections" && attention;
    return (
      <Link
        key={i.href}
        href={i.href}
        aria-current={active ? "page" : undefined}
        onMouseEnter={() => prefetch(i.href)}
        onFocus={() => prefetch(i.href)}
        className={cn(
          "flex items-center gap-2 rounded-md px-2.5 text-[14px] no-underline",
          phone ? "min-h-11" : "min-h-9",
          active ? "bg-panel font-semibold text-action shadow-xs ring-1 ring-line" : "font-medium text-ink/85 hover:bg-subtle",
        )}
      >
        <span className="truncate">{i.label}</span>
        {dot ? (
          <span role="img" aria-label="Needs attention" title="Needs attention" className="ml-auto size-[7px] shrink-0 rounded-full bg-warn-strong" />
        ) : null}
      </Link>
    );
  };

  const list = (phone = false) =>
    groups.map((g, n) => (
      <div key={g.label} className={cn("flex flex-col gap-0.5", n > 0 && "pt-4")}>
        {/* Founder, 14 Dec: group headings are darker and underlined so they don't read as links. */}
        <div className="mx-2.5 mb-1 border-b border-line pb-1.5 text-[11px] font-bold tracking-[0.08em] text-ink uppercase">{g.label}</div>
        {g.items.filter((i) => !i.hidden).map((i) => item(i, phone))}
      </div>
    ));

  return (
    <div className="flex flex-col gap-5 md:grid md:grid-cols-[220px_minmax(0,1fr)] md:items-start md:gap-8">
      <nav aria-label="Manage" data-words-skip className="sticky top-[92px] hidden flex-col md:flex">
        {list()}
      </nav>
      {/* Phone: the side nav as a section list at the top of the page. */}
      <nav aria-label="Manage sections" data-words-skip className="rounded-lg border border-line bg-panel md:hidden">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="flex min-h-12 w-full items-center gap-2 px-4 text-left text-[14px]"
        >
          <span className="text-muted-ink">Manage ›</span>
          <span className="font-semibold">{here?.item.label ?? "Sections"}</span>
          {attention && here?.item.href !== "/manage/connections" ? (
            <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-warn">
              <span aria-hidden className="size-[7px] rounded-full bg-warn-strong" />
              Connections
            </span>
          ) : null}
          <ChevronDown size={18} className={cn("ml-auto transition-transform", open && "rotate-180")} aria-hidden />
        </button>
        {open ? <div className="flex flex-col gap-0.5 border-t border-line px-2 pt-3 pb-2">{list(true)}</div> : null}
      </nav>
      <div className="flex min-w-0 flex-col gap-1">
        {here ? (
          <p data-words-skip className="t-meta hidden md:block">
            <Link href={manageHome(me) ?? "/manage"} className="text-muted-ink no-underline hover:underline">Manage</Link> › {here.group.label}
          </p>
        ) : null}
        <div className="min-w-0">{children}</div>
      </div>
    </div>
  );
}
