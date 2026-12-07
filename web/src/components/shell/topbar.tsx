"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Menu, Moon, Search, Sun } from "lucide-react";
import Link from "next/link";
import { useTheme } from "next-themes";

import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DEFAULT_PERSON, ROLE_LABELS, type Role, useSession } from "@/lib/session";
import { useLive, useMe } from "./providers";

function hhmm(iso: string | null) {
  if (!iso) return "";
  const m = iso.match(/T(\d\d:\d\d)/);
  return m ? m[1] : "";
}

export function RoleSwitcher() {
  const { role, person, setSession } = useSession();
  const me = useMe();
  const qc = useQueryClient();
  const people = me?.personas?.[role] ?? [];
  const change = (r: Role, p: string | null) => {
    setSession({ role: r, person: p });
    qc.invalidateQueries();
  };
  return (
    <div className="flex items-center gap-1.5" title="Dev sign-in: the API checks this role on every request">
      <Select value={role} onValueChange={(v) => change(v as Role, DEFAULT_PERSON[v as Role])}>
        <SelectTrigger size="sm" className="h-9 w-[132px] bg-panel" aria-label="Role">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            <SelectLabel>Sign in as (dev)</SelectLabel>
            {(Object.keys(ROLE_LABELS) as Role[]).map((r) => (
              <SelectItem key={r} value={r}>
                {ROLE_LABELS[r]}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
      {people.length ? (
        <Select value={person ?? ""} onValueChange={(v) => change(role, v)}>
          <SelectTrigger size="sm" className="h-9 w-[124px] bg-panel" aria-label="Person">
            <SelectValue placeholder="Person" />
          </SelectTrigger>
          <SelectContent>
            {people.map((p) => (
              <SelectItem key={p.id} value={p.id}>
                {p.full_name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
    </div>
  );
}

export function TopBar({ onMenu, onSearch }: { onMenu: () => void; onSearch: () => void }) {
  const live = useLive();
  const me = useMe();
  const { resolvedTheme, setTheme } = useTheme();
  return (
    <div className="sticky top-0 z-30 flex items-center gap-2 border-b border-line bg-ground/95 px-4 py-2.5 backdrop-blur-none sm:px-6 lg:px-8">
      <Button variant="ghost" size="icon" className="lg:hidden" onClick={onMenu} aria-label="Open menu">
        <Menu />
      </Button>
      <button
        type="button"
        onClick={onSearch}
        className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-md border border-line bg-panel px-3 text-[13px] text-muted-ink sm:max-w-[340px]"
      >
        <Search className="size-4 shrink-0" />
        <span className="truncate">Jump to an MR, a person or an action</span>
        <kbd className="ml-auto hidden rounded border border-line px-1.5 font-mono text-[11px] sm:inline">⌘K</kbd>
      </button>
      <div className="ml-auto flex items-center gap-2">
        {me?.demo_mode ? (
          <Link
            href="/demo"
            className="num hidden h-9 items-center rounded-md border border-line bg-panel px-2.5 text-[12px] font-medium text-ink no-underline md:inline-flex"
            title="Simulated clock (demo)"
          >
            Demo clock {hhmm(me.now)}
          </Link>
        ) : null}
        {live.staleSince ? (
          <span className="num hidden text-[12px] font-medium text-warn xl:inline">
            Updated {Math.max(1, Math.round((Date.now() - live.staleSince) / 60000))} min ago. Can&apos;t reach the API.
          </span>
        ) : null}
        <RoleSwitcher />
        <Button
          variant="ghost"
          size="icon"
          aria-label="Switch light or dark"
          onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
        >
          {resolvedTheme === "dark" ? <Sun /> : <Moon />}
        </Button>
      </div>
    </div>
  );
}
