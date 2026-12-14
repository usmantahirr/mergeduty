"use client";

import { AuthorsTab } from "@/components/manage/people-parts";
import { SettingsPage, TeamGroupsSection } from "@/components/manage/settings-parts";
import { can, useMe } from "@/components/shell/providers";

export default function ManageTeams() {
  const me = useMe();
  return (
    <SettingsPage title="Requesting teams" sub="Which team each author works for, from GitLab groups or set here.">
      {(d, readOnly) => (
        <>
          <TeamGroupsSection rot={d.rotation} readOnly={readOnly} />
          <AuthorsTab canEdit={can(me, "people.edit")} />
        </>
      )}
    </SettingsPage>
  );
}
