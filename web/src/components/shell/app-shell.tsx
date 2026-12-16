"use client";

import { usePathname } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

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

  // ⌘\ (Ctrl+\ elsewhere) collapses or expands navigation labels.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "\\" || !(e.metaKey || e.ctrlKey) || e.defaultPrevented || e.repeat || e.isComposing) return;
      if (e.target instanceof Element && e.target.closest('input,textarea,select,[contenteditable],[role="textbox"]')) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]')) return;
      e.preventDefault();
      setMode(collapsed ? "expanded" : "icons");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [collapsed, setMode]);
  // Sign-in and invite acceptance are full-page, outside the shell.
  if (path === "/sign-in" || path === "/invite") return <>{children}</>;
  return (
    <div className="flex min-h-dvh bg-panel">
      <Sheet open={menu} onOpenChange={setMenu}>
        <SheetContent side="left" className="border-0 p-0 data-[side=left]:w-[260px]">
          <SheetTitle className="sr-only">Menu</SheetTitle>
          <Sidebar onNavigate={() => setMenu(false)} />
        </SheetContent>
      </Sheet>
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar compact={collapsed} onMenu={() => setMenu(true)} onSearch={() => setPalette(true)} />
        <main tabIndex={-1} className="dawn-main mx-auto w-full min-w-0 max-w-[1368px] flex-1">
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
