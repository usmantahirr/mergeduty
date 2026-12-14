"use client";

import { PageHeader } from "@/components/md/bits";
import { OwnersPanel } from "@/components/owners/owners-panel";

export default function ManageOwners() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Owners" sub="Who owns which paths: read from each repo's CODEOWNERS file, plus rules set here. Used to tag people on escalations." />
      <OwnersPanel />
    </div>
  );
}
