"use client";

/**
 * Animate UI's tabs: a sliding highlight under the active tab and a short cross-fade of the content
 * (MIT + Commons Clause, see THIRD_PARTY.md). Durations come from our motion tokens.
 */
import type { ComponentProps } from "react";

import {
  Tabs,
  TabsContent as AnimatedTabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/animate-ui/components/radix/tabs";
import { EASE_OUT, dur } from "@/lib/motion";

function TabsContent(props: ComponentProps<typeof AnimatedTabsContent>) {
  return <AnimatedTabsContent transition={{ duration: dur.base(), ease: EASE_OUT }} {...props} />;
}

export { Tabs, TabsContent, TabsList, TabsTrigger };
