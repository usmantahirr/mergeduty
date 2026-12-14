"use client";

import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { api, unwrap } from "@/lib/api";
import { usePrefetchRoute } from "@/lib/prefetch";
import { can, useMe } from "./providers";
import { manageGroups, navItems, todayHref } from "./nav";

/** Cmd+K: jump to an MR, a page or a person; run common actions. Also g t / g c / g i shortcuts. */
export function CommandPalette({ open, setOpen }: { open: boolean; setOpen: (o: boolean) => void }) {
  const router = useRouter();
  const prefetch = usePrefetchRoute();
  const me = useMe();
  const [q, setQ] = useState("");
  const mrs = useQuery({
    queryKey: ["search", me?.role, me?.person?.id, q],
    queryFn: () => unwrap(api.GET("/api/mrs/search", { params: { query: { q } } })),
    enabled: open,
  });

  useEffect(() => {
    let g = false;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(!open);
        return;
      }
      if (typing) return;
      if (g) {
        g = false;
        const to = { t: "/", c: "/rotation", i: "/insights", p: "/manage/people", a: "/manage/audit", m: "/my-duty" }[e.key];
        const pages = [...navItems(me).map(n => n.href), ...manageGroups(me).flatMap(g => g.items.map(i => i.href))];
        if (to && pages.includes(to)) router.push(to === "/" ? todayHref(me) : to);
        return;
      }
      if (e.key === "g") g = true;
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, router, setOpen, me]);

  const go = (href: string) => {
    setOpen(false);
    router.push(href);
  };

  return (
    <CommandDialog
      open={open}
      onOpenChange={setOpen}
      title="Jump to"
      description="Search MRs, pages and actions"
      // Research 8 Dec: 560 px wide, centred, a third of the way down; MR titles get the room.
      className="w-[560px] max-w-[calc(100vw-2rem)] sm:max-w-[560px]"
    >
      {/* QA 8 Dec #1: shadcn's CommandDialog no longer adds the cmdk root; without it typing crashed. */}
      {/* Performance pass: highlighting a page starts loading it (code and data). */}
      <Command onValueChange={(v) => v.startsWith("page /") && prefetch(v.split(" ")[1])}>
      <CommandInput placeholder="MR number or title, a page, an action" value={q} onValueChange={setQ} />
      <CommandList>
        <CommandEmpty>Nothing matches. Try an MR number like 919.</CommandEmpty>
        <CommandGroup heading="Merge requests">
          {(mrs.data ?? []).slice(0, 8).map((m) => (
            <CommandItem key={m.id} value={`${m.ref} ${m.title}`} onSelect={() => go(`/?mr=${m.id}`)}>
              <span className="num w-12 shrink-0 font-mono text-[12px] text-muted-ink">{m.ref}</span>
              <span className="min-w-0 flex-1 truncate">{m.title}</span>
              <span className="t-meta w-14 shrink-0 text-right">{m.state === "opened" ? "open" : m.state}</span>
            </CommandItem>
          ))}
        </CommandGroup>
        <CommandGroup heading="Actions">
          {can(me, "rotation.handover") ? (
            <CommandItem onSelect={() => go("/?action=handover")}>Hand over today</CommandItem>
          ) : null}
          {can(me, "rotation.mark_out") ? (
            <CommandItem onSelect={() => go("/rotation?action=mark-out")}>Mark someone out</CommandItem>
          ) : null}
          {can(me, "rotation.reassign") ? (
            <CommandItem onSelect={() => go("/rotation")}>Reassign a day</CommandItem>
          ) : null}
          {can(me, "demo.control") ? <CommandItem onSelect={() => go("/demo")}>Jump the demo clock</CommandItem> : null}
        </CommandGroup>
        <CommandGroup heading="Pages">
          {navItems(me).map((n) => (
            <CommandItem key={n.href} value={`page ${n.href} ${n.label}`} onSelect={() => go(n.href === "/" ? todayHref(me) : n.href)}>
              {n.label}
            </CommandItem>
          ))}
          {can(me, "read.team_overview") ? (
            <CommandItem value="page /insights?tab=team Team overview" onSelect={() => go("/insights?tab=team")}>Insights › Team</CommandItem>
          ) : null}
          {manageGroups(me).flatMap((g) =>
            g.items.map((i) => (
              <CommandItem key={i.href} value={`page ${i.href} Manage ${g.label} ${i.label}`} onSelect={() => go(i.href)}>
                <span className="text-muted-ink">Manage › {g.label} ›</span> {i.label}
              </CommandItem>
            )),
          )}
        </CommandGroup>
      </CommandList>
      </Command>
    </CommandDialog>
  );
}
