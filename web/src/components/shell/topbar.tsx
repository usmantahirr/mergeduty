"use client";

import { Menu, Moon, Search, Sun } from "lucide-react";
import { useTheme } from "next-themes";

import { DemoPill } from "@/components/demo/demo-pill";
import { Button } from "@/components/ui/button";
import { useLive } from "./providers";

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  return (
    <Button variant="ghost" size="icon" aria-label="Switch light or dark" onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}>
      {resolvedTheme === "dark" ? <Sun /> : <Moon />}
    </Button>
  );
}

/** Search, the demo pill and the theme. Who you are lives in the sidebar footer (audit, repetition). */
export function TopBar({ onMenu, onSearch }: { onMenu: () => void; onSearch: () => void }) {
  const live = useLive();
  return (
    <div className="sticky top-0 z-30 flex items-center gap-2 border-b border-line bg-ground/95 px-4 py-2.5 sm:px-6 lg:px-8">
      <Button variant="ghost" size="icon" className="lg:hidden" onClick={onMenu} aria-label="Open menu">
        <Menu />
      </Button>
      <Button variant="ghost" size="icon" className="sm:hidden" onClick={onSearch} aria-label="Search">
        <Search />
      </Button>
      <button
        type="button"
        onClick={onSearch}
        className="hidden h-9 min-w-0 flex-1 items-center gap-2 rounded-md border border-line bg-panel px-3 text-[13px] text-muted-ink sm:flex sm:max-w-[340px]"
      >
        <Search className="size-4 shrink-0" />
        <span className="truncate">Jump to an MR, a person or an action</span>
        <kbd className="ml-auto rounded border border-line px-1.5 font-mono text-[11px]">⌘K</kbd>
      </button>
      <div className="ml-auto flex items-center gap-2">
        {live.staleSince ? (
          <span className="num hidden text-[12px] font-medium text-warn xl:inline">
            Updated {Math.max(1, Math.round((Date.now() - live.staleSince) / 60000))} min ago. Can&apos;t reach the API.
          </span>
        ) : null}
        <span className="hidden sm:inline-flex"><DemoPill /></span>
        <span className="hidden sm:inline-flex"><ThemeToggle /></span>
      </div>
    </div>
  );
}
