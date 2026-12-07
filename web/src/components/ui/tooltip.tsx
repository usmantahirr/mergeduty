"use client";

/**
 * Animate UI's tooltip (MIT + Commons Clause, see THIRD_PARTY.md), recoloured to ink so blue stays for actions.
 * It brings its own provider; ours is a pass-through kept for the existing call sites.
 */
import type { ComponentProps, ReactNode } from "react";

import { Tooltip as AnimatedTooltip, TooltipContent, TooltipTrigger } from "@/components/animate-ui/components/radix/tooltip";

function Tooltip(props: ComponentProps<typeof AnimatedTooltip>) {
  return <AnimatedTooltip delayDuration={250} {...props} />;
}

function TooltipProvider({ children }: { children: ReactNode; delayDuration?: number }) {
  return <>{children}</>;
}

export { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger };
