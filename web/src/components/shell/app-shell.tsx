"use client";

import { usePathname } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";

import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { useSidebarMode } from "@/lib/sidebar";
import { MrDrawerHost } from "@/components/mr/mr-drawer";
import { CommandPalette } from "./command-palette";
import { Sidebar } from "./sidebar";
import { TopBar } from "./topbar";

export function AppShell({ children }: { children: React.ReactNode }) {
  const [menu, setMenu] = useState(false);
  const [palette, setPalette] = useState(false);
  const path = usePathname();
  const [mode, setMode] = useSidebarMode();
  const collapsed = mode === "icons";
  const toggle = () => setMode(collapsed ? "expanded" : "icons");
  // ⌘\ (Ctrl+\ elsewhere) collapses or expands the sidebar.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "\\") {
        e.preventDefault();
        setMode(collapsed ? "expanded" : "icons");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [collapsed, setMode]);
  // Animated Content: sections rise once on in-app navigation, never on the first load or a reload.
  // Compare with the last path (not a "first run" flag) so React's dev double-run of effects can't trigger it.
  const last = useRef(path);
  const [entered, setEntered] = useState<string | null>(null);
  useEffect(() => {
    if (last.current === path) return;
    last.current = path;
    setEntered(path);
  }, [path]);
  // Sign-in and invite acceptance are full-page, outside the shell.
  if (path === "/sign-in" || path === "/invite") return <>{children}</>;
  return (
    <div className="flex min-h-dvh">
      {/* Research 8 Dec: the navy column runs the full document height (aside stretches); the nav inside stays
          pinned to the viewport, so the sidebar never ends mid-page, even in a full-page capture. */}
      <aside
        className={`hidden shrink-0 self-stretch border-r border-line bg-navy transition-[width] duration-[var(--md-dur-panel)] ease-[var(--md-ease-out)] lg:block dark:border-white/10 ${collapsed ? "w-[72px]" : "w-[248px]"}`}
      >
        <div className="sticky top-0 h-dvh overflow-hidden">
          <Sidebar collapsed={collapsed} onToggle={toggle} />
        </div>
      </aside>
      <Sheet open={menu} onOpenChange={setMenu}>
        <SheetContent side="left" className="border-0 p-0 data-[side=left]:w-[260px]">
          <SheetTitle className="sr-only">Menu</SheetTitle>
          <Sidebar onNavigate={() => setMenu(false)} />
        </SheetContent>
      </Sheet>
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar onMenu={() => setMenu(true)} onSearch={() => setPalette(true)} />
        <main
          key={entered ?? "first-load"}
          // Design round 8 Dec: left-aligned and full width, 28 px side padding (no centred column).
          className={`w-full max-w-[1920px] flex-1 px-4 pt-6 pb-12 sm:px-7 ${entered ? "md-enter" : ""}`}
        >
          {children}
        </main>
      </div>
      <CommandPalette open={palette} setOpen={setPalette} />
      <Suspense>
        <MrDrawerHost />
      </Suspense>
    </div>
  );
}
