"use client";

import { usePathname } from "next/navigation";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useMe } from "@/components/shell/providers";
import { DemoControls } from "./demo-controls";

/** The small floating demo panel (DASHBOARD "Demo controls"), only in demo mode and for managers or admins. */
export function DemoFab() {
  const me = useMe();
  const path = usePathname();
  if (!me?.demo_mode || !me.permissions.includes("demo.control") || path === "/demo") return null;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="fixed right-5 bottom-5 z-40 rounded-full border border-line bg-panel px-4 py-2 text-[13px] font-semibold text-ink shadow-sm hover:bg-subtle"
        >
          Demo
        </button>
      </PopoverTrigger>
      <PopoverContent side="top" align="end" className="w-[380px] p-4">
        <DemoControls compact />
      </PopoverContent>
    </Popover>
  );
}
