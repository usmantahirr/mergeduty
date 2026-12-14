"use client";

import { RulesSection, SettingsPage } from "@/components/manage/settings-parts";

export default function ManageAreas() {
  return (
    <SettingsPage title="Areas and environments" sub="Path patterns that name each change's area and environment.">
      {(d, readOnly) => <RulesSection repos={d.repos} readOnly={readOnly} />}
    </SettingsPage>
  );
}
