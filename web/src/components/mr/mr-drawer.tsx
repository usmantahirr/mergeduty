"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { MrDetailView } from "./mr-detail";

/** The MR drawer opens over any screen when the URL has ?mr=<id> (shareable, back button closes it). */
export function MrDrawerHost() {
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const id = params.get("mr");
  const close = () => {
    const next = new URLSearchParams(params.toString());
    next.delete("mr");
    next.delete("action");
    const qs = next.toString();
    router.push(qs ? `${path}?${qs}` : path, { scroll: false });
  };
  return (
    <Sheet open={!!id} onOpenChange={(o) => !o && close()}>
      <SheetContent side="right" showCloseButton={false} className="overflow-y-auto border-line bg-ground p-5 w-full sm:max-w-[780px] sm:p-6">
        <SheetTitle className="sr-only">Merge request</SheetTitle>
        {id ? <MrDetailView id={id} inDrawer /> : null}
      </SheetContent>
    </Sheet>
  );
}
