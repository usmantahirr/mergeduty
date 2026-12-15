"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";

import { MrDetailView } from "@/components/mr/mr-detail";

function Inner() {
  const params = useSearchParams();
  const id = params.get("id");
  const origin = params.get("back") ?? "";
  const back = /^\/(?:mrs|insights|my-duty|rotation|profile|manage\/[a-z-]+)?(?:\?|$)/.test(origin) ? origin : "/";
  return (
    <div className="flex flex-col gap-4">
      <Link href={back} className="md-hit self-start text-[13px] font-semibold">
        ← {back.startsWith("/mrs") ? "Back to All MRs" : back.startsWith("/insights") ? "Back to Insights" : "Back to queue"}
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
