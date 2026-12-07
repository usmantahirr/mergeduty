"use client";

import { usePathname } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";

import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { MrDrawerHost } from "@/components/mr/mr-drawer";
import { CommandPalette } from "./command-palette";
import { Sidebar } from "./sidebar";
import { TopBar } from "./topbar";

export function AppShell({ children }: { children: React.ReactNode }) {
  const [menu, setMenu] = useState(false);
  const [palette, setPalette] = useState(false);
  const path = usePathname();
  // Animated Content: sections rise once on in-app navigation, never on the first load or a reload.
  // Compare with the last path (not a "first run" flag) so React's dev double-run of effects can't trigger it.
  const last = useRef(path);
  const [entered, setEntered] = useState<string | null>(null);
  useEffect(() => {
    if (last.current === path) return;
    last.current = path;
    setEntered(path);
  }, [path]);
  if (path === "/sign-in") return <>{children}</>;
  return (
    <div className="flex min-h-dvh">
      <aside className="sticky top-0 hidden h-dvh w-[232px] shrink-0 border-r border-line lg:block dark:border-white/10">
        <Sidebar />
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
          className={`mx-auto w-full max-w-[1320px] flex-1 px-4 pt-6 pb-12 sm:px-6 lg:px-8 ${entered ? "md-enter" : ""}`}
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
