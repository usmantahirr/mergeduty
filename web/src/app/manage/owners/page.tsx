"use client";

import { PageHeader } from "@/components/md/bits";
import { OwnersPanel } from "@/components/owners/owners-panel";

export default function ManageOwners() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Owners" sub="Escalations tag the owners listed in CODEOWNERS and any rules you add here." />
      <OwnersPanel />
    </div>
  );
}
