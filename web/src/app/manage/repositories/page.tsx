"use client";

import { ReposTab } from "@/components/manage/people-parts";
import { PageHeader } from "@/components/md/bits";
import { can, useMe } from "@/components/shell/providers";

export default function ManageRepositories() {
  const me = useMe();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Repositories" sub="Watch a repository, or take over reviewer picking from the older bot." />
      <ReposTab canAdd={can(me, "repos.edit")} />
    </div>
  );
}
