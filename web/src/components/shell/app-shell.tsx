"use client";

import { usePathname } from "next/navigation";
import { Suspense, useState } from "react";

import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { DemoFab } from "@/components/demo/demo-fab";
import { MrDrawerHost } from "@/components/mr/mr-drawer";
import { CommandPalette } from "./command-palette";
import { Sidebar } from "./sidebar";
import { TopBar } from "./topbar";

export function AppShell({ children }: { children: React.ReactNode }) {
  const [menu, setMenu] = useState(false);
  const [palette, setPalette] = useState(false);
  const path = usePathname();
  if (path === "/sign-in") return <>{children}</>;
  return (
    <div className="flex min-h-dvh">
      <aside className="sticky top-0 hidden h-dvh w-[232px] shrink-0 lg:block">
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
        <main className="mx-auto w-full max-w-[1320px] flex-1 px-4 pt-6 pb-12 sm:px-6 lg:px-8">{children}</main>
      </div>
      <CommandPalette open={palette} setOpen={setPalette} />
      <DemoFab />
      <Suspense>
        <MrDrawerHost />
      </Suspense>
    </div>
  );
}
