"use client";

/**
 * One icon button for every header (Research 8 Dec, MR drawer): 32×32, a 16 px icon at stroke 1.75 in text-2 (text-1
 * with the hover tint), a tooltip and an aria-label with the same words, and the standard 2 px focus ring on keyboard
 * focus only.
 */
import type { LucideIcon } from "lucide-react";
import { forwardRef } from "react";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

const CLS =
  "inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-ink outline-none transition-colors hover:bg-hover hover:text-ink focus-visible:ring-2 focus-visible:ring-action";

export const IconButton = forwardRef<HTMLButtonElement, { icon: LucideIcon; label: string; className?: string } & React.ButtonHTMLAttributes<HTMLButtonElement>>(
  function IconButton({ icon: Icon, label, className, ...rest }, ref) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <button ref={ref} type="button" aria-label={label} className={cn(CLS, className)} {...rest}>
            <Icon className="size-4" strokeWidth={1.75} aria-hidden />
          </button>
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
    );
  },
);

/** The same look for a link (e.g. "Open the full page"). */
export function IconLink({ icon: Icon, label, href, className }: { icon: LucideIcon; label: string; href: string; className?: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <a href={href} aria-label={label} className={cn(CLS, className)}>
          <Icon className="size-4" strokeWidth={1.75} aria-hidden />
        </a>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
