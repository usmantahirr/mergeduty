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
import { api, unwrap, useApiQuery } from "@/lib/api";
import { usePrefetchRoute } from "@/lib/prefetch";
import { can, useMe } from "./providers";
import { manageGroups, navItems, todayHref } from "./nav";

/** Cmd+K: jump to an MR, a page or a person; run common actions. Also g t / g c / g i shortcuts. */
export function CommandPalette({ open, setOpen }: { open: boolean; setOpen: (o: boolean) => void }) {
  const router = useRouter();
  const prefetch = usePrefetchRoute();
  const me = useMe();
  const [q, setQ] = useState("");
  const today = useApiQuery(["today"], () => unwrap(api.GET("/api/today")), { enabled: open && can(me, "rotation.handover") });
  const leading = !!me?.person && me.person.id === today.data?.today?.master?.id;
  const mrs = useQuery({
    queryKey: ["search", me?.role, me?.person?.id, q],
    queryFn: () => unwrap(api.GET("/api/mrs/search", { params: { query: { q } } })),
    enabled: open,
  });

  useEffect(() => {
    let prefixUntil = 0;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.repeat) return;
      if (performance.now() >= prefixUntil && !e.metaKey && !e.ctrlKey && e.key !== "g") return;
      const target = e.target instanceof Element ? e.target : null;
      const overlay = document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]');
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k" && (open || !overlay)) {
        e.preventDefault();
        setOpen(!open);
        return;
      }
      if (open || overlay || e.metaKey || e.ctrlKey || e.altKey ||
          target?.closest('input,textarea,select,[contenteditable],[role="combobox"],[role="textbox"]')) {
        prefixUntil = 0;
        return;
      }
      if (performance.now() < prefixUntil) {
        prefixUntil = 0;
        const to = { t: "/", c: "/rotation", i: "/insights", p: "/manage/people", a: "/manage/audit", m: "/my-duty" }[e.key];
        const pages = [...navItems(me).map(n => n.href), ...manageGroups(me).flatMap(g => g.items.map(i => i.href))];
        if (to && pages.includes(to)) router.push(to === "/" ? todayHref(me) : to);
        return;
      }
      if (e.key === "g") prefixUntil = performance.now() + 1200;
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
            <CommandItem key={m.id} value={`${m.ref} ${m.title}`} onSelect={() => {
              const next = new URLSearchParams(window.location.search);
              next.set("mr", m.id);
              next.delete("action");
              setOpen(false);
              router.push("?" + next, { scroll: false });
            }}>
              <span className="num w-12 shrink-0 font-mono text-[12px] text-muted-ink">{m.ref}</span>
              <span className="min-w-0 flex-1 truncate">{m.title}</span>
              <span className="t-meta w-14 shrink-0 text-right">{m.state === "opened" ? "open" : m.state}</span>
            </CommandItem>
          ))}
        </CommandGroup>
        <CommandGroup heading="Actions">
          {leading && can(me, "rotation.handover") ? (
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
