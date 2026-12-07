"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";

import { MrDetailView } from "@/components/mr/mr-detail";

function Inner() {
  const id = useSearchParams().get("id");
  return (
    <div className="flex flex-col gap-4">
      <Link href="/" className="md-hit self-start text-[13px] font-semibold">
        ← Open queue
      </Link>
      {id ? <MrDetailView id={id} /> : <p className="text-muted-ink">No MR chosen. Pick one from the queue.</p>}
    </div>
  );
}

export default function MrPage() {
  return (
    <Suspense>
      <Inner />
    </Suspense>
  );
}
