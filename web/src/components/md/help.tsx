"use client";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { HELP, type HelpId } from "@/help/registry";

/** The "?" on every widget (PRD H-1): opens on click or Enter, closes on Esc. No auto-open, no tour. */
export function HelpButton({ id }: { id: HelpId }) {
  const h = HELP[id];
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="What is this?"
          className="inline-flex size-6 shrink-0 items-center justify-center rounded-full border border-line text-[12px] font-semibold text-muted-ink hover:border-action hover:text-action focus-visible:outline-2 focus-visible:outline-action"
        >
          ?
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[320px] space-y-2 p-4 text-[13px] leading-snug">
        <p><strong className="font-semibold">What it shows.</strong> {h.what}</p>
        <p><strong className="font-semibold">Why it matters.</strong> {h.why}</p>
        <p><strong className="font-semibold">Where the data comes from.</strong> {h.source}</p>
        <p><strong className="font-semibold">What to do with it.</strong> {h.use}</p>
      </PopoverContent>
    </Popover>
  );
}
