"use client";

import { CircleHelp } from "lucide-react";
import { useState } from "react";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { HELP, type HelpId } from "@/help/registry";

/**
 * The "?" on every widget (PRD H-1). Hover for 0.4 s or focus it: a one-line tooltip (role=tooltip, not
 * interactive). Click or Enter: the full popover with what, why, source and what to do. Esc closes. No tour.
 */
/** `extra`: screen-specific lines (a chart's "Use it", its footnotes) that the text audit moved out of the card. */
export function HelpButton({ id, extra }: { id: HelpId; extra?: React.ReactNode }) {
  const h = HELP[id];
  const [open, setOpen] = useState(false);
  const [tip, setTip] = useState(false);
  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setTip(false);
      }}
    >
      <Tooltip delayDuration={400} open={tip && !open} onOpenChange={setTip}>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label="What is this?"
              data-help-trigger
              className="inline-flex size-6 shrink-0 items-center justify-center rounded-full text-muted-ink hover:bg-subtle hover:text-action focus-visible:outline-2 focus-visible:outline-action"
            >
              <CircleHelp size={16} strokeWidth={1.7} aria-hidden />
            </button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom" align="end" className="max-w-[260px] text-left">
          {h.short}
        </TooltipContent>
      </Tooltip>
      <PopoverContent align="end" className="w-[min(320px,calc(100vw-2rem))] space-y-3 p-4 text-[13px] leading-relaxed">
        <p>
          <strong className="font-semibold">What it shows.</strong> {h.what}
        </p>
        <p>
          <strong className="font-semibold">Why it matters.</strong> {h.why}
        </p>
        <p>
          <strong className="font-semibold">Where the data comes from.</strong> {h.source}
        </p>
        <p>
          <strong className="font-semibold">What to do with it.</strong> {h.use}
        </p>
        {extra ? <div className="space-y-2 border-t border-line-soft pt-2">{extra}</div> : null}
      </PopoverContent>
    </Popover>
  );
}
