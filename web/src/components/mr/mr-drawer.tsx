"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { MrDetailView } from "./mr-detail";

/** The MR drawer opens over any screen when the URL has ?mr=<id> (shareable, back button closes it). */
export function MrDrawerHost() {
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const id = params.get("mr");
  const origin = useRef<{ path: string; trigger: HTMLElement | null; y: number } | null>(null);
  const captured = useRef<typeof origin.current>(null);
  useEffect(() => {
    if (id) { captured.current = origin.current; return; }
    const capture = (e?: Event) => {
      const el = e?.target instanceof HTMLElement ? e.target : document.activeElement;
      const trigger = el?.closest<HTMLElement>("button,a,[tabindex]");
      origin.current = { path, trigger: trigger ?? null, y: window.scrollY };
    };
    capture();
    document.addEventListener("click", capture, true);
    document.addEventListener("keydown", capture, true);
    return () => {
      document.removeEventListener("click", capture, true);
      document.removeEventListener("keydown", capture, true);
    };
  }, [path, id]);
  const close = () => {
    if (origin.current?.path === path) {
      router.back();
      return;
    }
    const next = new URLSearchParams(params.toString());
    next.delete("mr");
    next.delete("action");
    const qs = next.toString();
    router.replace(qs ? `${path}?${qs}` : path, { scroll: false });
  };
  return (
    <Sheet open={!!id} onOpenChange={(o) => !o && close()}>
      <SheetContent side="right" onCloseAutoFocus={e => {
        const previous = captured.current;
        if (previous?.path !== path) return;
        e.preventDefault();
        requestAnimationFrame(() => {
          if (document.querySelector('[id^="drill-"]')) return;
          const trigger = previous.trigger;
          // A resize can swap a table row for its list button while the drawer is open.
          if (trigger?.dataset.request && !trigger.getClientRects().length) {
            const candidates = document.querySelectorAll<HTMLElement>(`[data-request="${CSS.escape(trigger.dataset.request)}"]`);
            const visible = Array.from(candidates).find(el => el.getClientRects().length);
            if (visible) {
              visible.focus({ preventScroll: true });
              visible.scrollIntoView({ block: "nearest", inline: "nearest" });
              return;
            }
          }
          const target = trigger?.getClientRects().length ? trigger : document.querySelector<HTMLElement>("main");
          target?.focus({ preventScroll: true });
          window.scrollTo(0, previous.y);
        });
      }} showCloseButton={false} className="overflow-y-auto border-line bg-ground p-3 data-[side=right]:w-full sm:max-w-[780px] sm:p-6">
        <SheetTitle className="sr-only">Merge request</SheetTitle>
        {id ? <MrDetailView id={id} inDrawer /> : null}
      </SheetContent>
    </Sheet>
  );
}
