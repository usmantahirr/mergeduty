"use client";

import { RulesSection, SettingsPage } from "@/components/manage/settings-parts";

export default function ManageAreas() {
  return (
    <SettingsPage title="Areas and environments" sub="Match file paths to the area and environment they affect.">
      {(d, readOnly) => <RulesSection repos={d.repos} readOnly={readOnly} />}
    </SettingsPage>
  );
}
