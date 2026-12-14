"use client";

/** Old routes (before the Manage area, 14 Dec) keep working: the static export can't redirect, so the page does. */
import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { Loading } from "@/components/md/bits";

export function Redirect({ to }: { to: string }) {
  const router = useRouter();
  useEffect(() => {
    router.replace(to);
  }, [router, to]);
  return <Loading rows={3} />;
}
